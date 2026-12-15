import hashlib
import hmac
import logging
import secrets
from html import escape

from django.contrib.auth.password_validation import validate_password
from django.core.cache import cache
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.urls import path
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.condominios.models import Condominio, Inmueble
from apps.core.money import ServicioError
from apps.core.notificaciones import _wrap_html, enviar_correo_condominio

from .demo import crear_entorno_demo
from .models import MiembroCondominio, Rol, SolicitudAccesoResidente, Usuario
from .throttles import LoginRateThrottle, RegisterRateThrottle, UnirseGetRateThrottle
from .verificacion import (
    enviar_codigo_recuperacion,
    enviar_codigo_verificacion,
    segundos_cooldown_restantes,
    verificar_codigo_otp,
    verificar_codigo_recuperacion,
)

logger = logging.getLogger(__name__)


class CondominioResumenSerializer(serializers.ModelSerializer):
    class Meta:
        model = Condominio
        fields = [
            "id",
            "nombre",
            "tipo_propiedad",
            "rif",
            "direccion",
            "moneda_base",
            "metodo_calculo",
            "porcentaje_fondo_reserva",
            "dia_vencimiento",
            "es_demo",
            "codigo_invitacion",
            "registro_residentes_activo",
        ]


class MembresiaSerializer(serializers.ModelSerializer):
    condominio = CondominioResumenSerializer(read_only=True)

    class Meta:
        model = MiembroCondominio
        fields = ["id", "rol", "condominio"]


def _serialize_me(user: Usuario) -> dict:
    membresias = (
        MiembroCondominio.objects.select_related("condominio")
        .filter(usuario=user, activo=True, condominio__activo=True)
        .order_by("condominio__nombre")
    )
    return {
        "id": str(user.id),
        "email": user.email,
        "nombre_completo": user.nombre_completo,
        "telefono": user.telefono,
        "email_verificado": user.email_verificado,
        "membresias": MembresiaSerializer(membresias, many=True).data,
    }


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_serialize_me(request.user))


class RegistroSerializer(serializers.Serializer):
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    nombre_completo = serializers.CharField(max_length=150)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")

    def validate_email(self, value: str) -> str:
        email = value.strip().lower()
        if Usuario.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError("Ya existe una cuenta registrada con este correo electrónico.")
        return email

    def validate_nombre_completo(self, value: str) -> str:
        nombre = value.strip()
        if len(nombre) < 2:
            raise serializers.ValidationError("Ingresa tu nombre completo.")
        return nombre

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages))
        return value


class RegistroView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [RegisterRateThrottle]

    def post(self, request):
        serializer = RegistroSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        with transaction.atomic():
            user = Usuario.objects.create_user(
                email=data["email"],
                password=data["password"],
                nombre_completo=data["nombre_completo"],
                telefono=data.get("telefono", ""),
                email_verificado=False,
            )
            crear_entorno_demo(user)

        try:
            enviar_codigo_verificacion(user, respetar_cooldown=False)
        except Exception:
            logger.exception("No se pudo enviar el código de verificación tras el registro de %s", user.email)

        refresh = RefreshToken.for_user(user)
        return Response(
            {
                "access": str(refresh.access_token),
                "refresh": str(refresh),
                "usuario": _serialize_me(user),
            },
            status=status.HTTP_201_CREATED,
        )


class VerificarCorreoView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        codigo = str(request.data.get("codigo") or "")
        try:
            verificar_codigo_otp(request.user, codigo)
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "detail": "Correo electrónico verificado correctamente.",
                "usuario": _serialize_me(request.user),
            },
            status=status.HTTP_200_OK,
        )


class ReenviarVerificacionView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        if request.user.email_verificado:
            return Response({"detail": "Tu correo electrónico ya está verificado."}, status=status.HTTP_200_OK)

        rem = segundos_cooldown_restantes(request.user)
        if rem > 0:
            return Response(
                {
                    "detail": f"Debes esperar {rem} segundos antes de solicitar un nuevo código.",
                    "retry_after": rem,
                },
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        try:
            _, cooldown = enviar_codigo_verificacion(request.user, respetar_cooldown=True)
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_429_TOO_MANY_REQUESTS)
        except Exception:
            logger.exception("Error reenviando código de verificación a %s", request.user.email)
            return Response(
                {"detail": "No se pudo enviar el correo en este momento. Intenta más tarde."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response(
            {
                "detail": "Código de verificación enviado a tu correo electrónico.",
                "cooldown_seconds": cooldown,
            },
            status=status.HTTP_200_OK,
        )


class UnirseResidenteSerializer(serializers.Serializer):
    inmueble_id = serializers.UUIDField()
    nombre_completo = serializers.CharField(max_length=150)
    email = serializers.EmailField()
    password = serializers.CharField(write_only=True, min_length=8)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    rol_solicitado = serializers.ChoiceField(
        choices=SolicitudAccesoResidente.RolSolicitado.choices,
        default=SolicitudAccesoResidente.RolSolicitado.PROPIETARIO,
    )
    codigo_otp = serializers.CharField(required=False, allow_blank=True, default="", max_length=6)

    def validate_email(self, value: str) -> str:
        return value.strip().lower()

    def validate_nombre_completo(self, value: str) -> str:
        nombre = value.strip()
        if len(nombre) < 2:
            raise serializers.ValidationError("Ingresa tu nombre completo.")
        return nombre

    def validate_password(self, value: str) -> str:
        try:
            validate_password(value)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages))
        return value


def _unirse_otp_key(condo_id, inmueble_id, email: str) -> str:
    return f"unirse_claim_otp:{condo_id}:{inmueble_id}:{email.lower()}"


def _hash_unirse_otp(code: str) -> str:
    return hashlib.sha256(code.encode("utf-8")).hexdigest()


class UnirseCondominioView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def get_throttles(self):
        if self.request.method == "POST":
            return [RegisterRateThrottle()]
        return [UnirseGetRateThrottle()]

    def _buscar_condo(self, codigo: str):
        code = (codigo or "").strip().upper()
        condo = Condominio.objects.filter(codigo_invitacion__iexact=code, activo=True).first()
        if condo is None:
            return None, Response(
                {"detail": "El código o enlace de invitación no es válido o fue regenerado."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if not condo.registro_residentes_activo:
            return None, Response(
                {"detail": "El registro de vecinos mediante enlace está pausado temporalmente por la administración."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return condo, None

    def get(self, request, codigo: str):
        condo, err = self._buscar_condo(codigo)
        if err is not None:
            return err
        inmuebles = (
            Inmueble.objects.filter(condominio=condo)
            .select_related("propietario")
            .order_by("torre_o_zona", "identificador")
        )
        return Response(
            {
                "condominio_id": str(condo.id),
                "condominio_nombre": condo.nombre,
                "tipo_propiedad": condo.tipo_propiedad,
                "codigo_invitacion": condo.codigo_invitacion,
                "inmuebles": [
                    {
                        "id": str(inm.id),
                        "label": str(inm),
                        "torre_o_zona": inm.torre_o_zona,
                        "identificador": inm.identificador,
                        "propietario_activo": bool(
                            inm.propietario_id and inm.propietario.has_usable_password()
                        ),
                    }
                    for inm in inmuebles
                ],
            }
        )

    def post(self, request, codigo: str):
        condo, err = self._buscar_condo(codigo)
        if err is not None:
            return err

        ser = UnirseResidenteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        inmueble = (
            Inmueble.objects.select_related("propietario", "inquilino")
            .filter(condominio=condo, pk=v["inmueble_id"])
            .first()
        )
        if inmueble is None:
            return Response(
                {"detail": "El inmueble seleccionado no pertenece a este condominio."},
                status=status.HTTP_404_NOT_FOUND,
            )

        email = v["email"]
        existing_user = Usuario.objects.filter(email__iexact=email).first()
        coincide_propietario = (
            inmueble.propietario_id is not None and inmueble.propietario.email.lower() == email
        )
        coincide_inquilino = (
            inmueble.inquilino_id is not None and inmueble.inquilino.email.lower() == email
        )

        # B2: Si la cuenta ya existe con contraseña activa, exigir su contraseña actual
        if existing_user is not None and existing_user.has_usable_password():
            if not existing_user.check_password(v["password"]):
                return Response(
                    {
                        "detail": (
                            "Ya existe una cuenta con este correo. Usa tu contraseña actual para "
                            "vincular este inmueble o inicia sesión."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # B2: Si la cuenta existe SIN contraseña (precargada en Excel), nunca permitir fijarle clave sin verificar OTP
        if existing_user is not None and not existing_user.has_usable_password():
            if not (coincide_propietario or coincide_inquilino):
                # Nunca tocar cuentas precargadas que no correspondan a este inmueble/condominio
                return Response(
                    {
                        "detail": (
                            "Este correo ya está prerregistrado en otro inmueble o condominio. "
                            "Selecciona tu unidad asignada o contacta a la administración."
                        )
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

            codigo_otp = (v.get("codigo_otp") or "").strip()
            otp_key = _unirse_otp_key(condo.id, inmueble.id, email)
            if not codigo_otp:
                codigo = f"{secrets.randbelow(1_000_000):06d}"
                cache.set(otp_key, {"hash": _hash_unirse_otp(codigo), "intentos": 0}, timeout=900)
                asunto = f"[{condo.nombre}] Código de verificación para activar tu cuenta"
                texto = (
                    f"Hola {v['nombre_completo']},\n\n"
                    f"Para confirmar que eres el titular de {inmueble} en {condo.nombre}, "
                    f"ingresa el siguiente código de 6 dígitos:\n\n{codigo}\n\n"
                    "Este código vence en 15 minutos.\n"
                )
                cuerpo = (
                    f"<p>Hola <strong>{escape(v['nombre_completo'])}</strong>,</p>"
                    f"<p>Para activar tu cuenta en <strong>{escape(condo.nombre)}</strong> "
                    f"({escape(str(inmueble))}), ingresa este código de verificación:</p>"
                    "<div style='margin:16px 0;padding:16px;text-align:center;background:#ecfdf5;"
                    "border-radius:12px;font-size:28px;font-weight:800;letter-spacing:8px;color:#047857;'>"
                    f"{codigo}</div>"
                    "<p style='font-size:12px;color:#64748b;'>Vence en 15 minutos.</p>"
                )
                try:
                    enviar_correo_condominio(
                        condo,
                        [email],
                        asunto,
                        texto,
                        _wrap_html("Verifica tu Correo", condo.nombre, cuerpo),
                    )
                except Exception:
                    logger.exception("Error enviando OTP de activación en /unirse para %s", email)
                    return Response(
                        {"detail": "No se pudo enviar el código de verificación a tu correo. Intenta más tarde."},
                        status=status.HTTP_503_SERVICE_UNAVAILABLE,
                    )
                return Response(
                    {
                        "estado": "verificacion_requerida",
                        "detail": f"Enviamos un código de 6 dígitos a {email} para confirmar tu identidad y activar tu cuenta.",
                    },
                    status=status.HTTP_200_OK,
                )

            stored = cache.get(otp_key)
            if not stored:
                return Response(
                    {"detail": "El código de verificación ha expirado. Solicita uno nuevo."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if not hmac.compare_digest(stored["hash"], _hash_unirse_otp(codigo_otp)):
                intentos = int(stored.get("intentos", 0)) + 1
                if intentos >= 5:
                    cache.delete(otp_key)
                    return Response(
                        {"detail": "Demasiados intentos fallidos. Vuelve a enviar el formulario para recibir un nuevo código."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                stored["intentos"] = intentos
                cache.set(otp_key, stored, timeout=900)
                return Response({"detail": "Código de verificación incorrecto."}, status=status.HTTP_400_BAD_REQUEST)
            cache.delete(otp_key)

        with transaction.atomic():
            if existing_user is None:
                user = Usuario.objects.create_user(
                    email=email,
                    password=v["password"],
                    nombre_completo=v["nombre_completo"],
                    telefono=v.get("telefono", ""),
                    email_verificado=False,
                )
            else:
                user = existing_user
                changed = []
                if not user.has_usable_password():
                    user.set_password(v["password"])
                    user.email_verificado = True
                    changed.extend(["password", "email_verificado"])
                if not user.nombre_completo or user.nombre_completo == user.email:
                    user.nombre_completo = v["nombre_completo"]
                    changed.append("nombre_completo")
                if v.get("telefono") and not user.telefono:
                    user.telefono = v["telefono"]
                    changed.append("telefono")
                if changed:
                    user.save(update_fields=changed)

            if coincide_propietario or coincide_inquilino:
                rol_auto = Rol.PROPIETARIO if coincide_propietario else Rol.INQUILINO
                membresia = MiembroCondominio.objects.filter(usuario=user, condominio=condo).first()
                if membresia is None:
                    MiembroCondominio.objects.create(
                        usuario=user, condominio=condo, rol=rol_auto, activo=True
                    )
                elif not membresia.activo:
                    membresia.activo = True
                    membresia.save(update_fields=["activo"])

                refresh = RefreshToken.for_user(user)
                return Response(
                    {
                        "estado": "aprobado",
                        "detail": "¡Cuenta activada automáticamente! Ya puedes ingresar a tu portal.",
                        "access": str(refresh.access_token),
                        "refresh": str(refresh),
                        "usuario": _serialize_me(user),
                    },
                    status=status.HTTP_201_CREATED,
                )

            solicitud, _ = SolicitudAccesoResidente.objects.update_or_create(
                condominio=condo,
                usuario=user,
                inmueble=inmueble,
                estado=SolicitudAccesoResidente.Estado.PENDIENTE,
                defaults={"rol_solicitado": v["rol_solicitado"]},
            )
            return Response(
                {
                    "estado": "pendiente",
                    "solicitud_id": str(solicitud.id),
                    "detail": (
                        "Tu solicitud fue enviada a la administración del condominio. "
                        "Te avisaremos por correo en cuanto sea aprobada."
                    ),
                },
                status=status.HTTP_202_ACCEPTED,
            )


class PasswordResetSolicitarView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        email = str(request.data.get("email") or "").strip().lower()
        if not email or "@" not in email:
            return Response(
                {"detail": "Ingresa un correo electrónico válido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = Usuario.objects.filter(email__iexact=email, is_active=True).first()
        if user is not None:
            try:
                enviar_codigo_recuperacion(user)
            except Exception:
                logger.exception("Error enviando código de recuperación a %s", user.email)

        # Respuesta neutra para no revelar si el correo existe
        return Response(
            {
                "detail": (
                    "Si el correo está registrado en CondoGest, recibirás un código de 6 dígitos "
                    "para restablecer tu contraseña."
                )
            },
            status=status.HTTP_200_OK,
        )


class PasswordResetConfirmarSerializer(serializers.Serializer):
    email = serializers.EmailField()
    codigo = serializers.CharField(max_length=10)
    new_password = serializers.CharField(write_only=True, min_length=8)

    def validate_email(self, value: str) -> str:
        return value.strip().lower()


class PasswordResetConfirmarView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []
    throttle_classes = [LoginRateThrottle]

    def post(self, request):
        ser = PasswordResetConfirmarSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        user = Usuario.objects.filter(email__iexact=v["email"], is_active=True).first()
        if user is None:
            return Response(
                {"detail": "El código ha expirado o es inválido. Solicita uno nuevo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            validate_password(v["new_password"], user=user)
        except DjangoValidationError as exc:
            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        try:
            verificar_codigo_recuperacion(user, v["codigo"])
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(v["new_password"])
        update_fields = ["password"]
        if not user.email_verificado:
            user.email_verificado = True
            update_fields.append("email_verificado")
        user.save(update_fields=update_fields)

        return Response(
            {"detail": "Contraseña actualizada correctamente. Ya puedes iniciar sesión."},
            status=status.HTTP_200_OK,
        )


class PerfilUsuarioSerializer(serializers.Serializer):
    nombre_completo = serializers.CharField(max_length=150, required=False)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True)

    def validate_nombre_completo(self, value: str) -> str:
        nombre = value.strip()
        if len(nombre) < 2:
            raise serializers.ValidationError("Ingresa tu nombre completo (mínimo 2 caracteres).")
        return nombre

    def validate_telefono(self, value: str) -> str:
        return value.strip()


class PerfilUsuarioView(APIView):
    permission_classes = [IsAuthenticated]

    def patch(self, request):
        ser = PerfilUsuarioSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        user = request.user
        update_fields = []
        if "nombre_completo" in v:
            user.nombre_completo = v["nombre_completo"]
            update_fields.append("nombre_completo")
        if "telefono" in v:
            user.telefono = v["telefono"]
            update_fields.append("telefono")
        if update_fields:
            user.save(update_fields=update_fields)
        return Response(
            {
                "detail": "Perfil actualizado correctamente.",
                "usuario": _serialize_me(user),
            },
            status=status.HTTP_200_OK,
        )


class CambiarPasswordSerializer(serializers.Serializer):
    password_actual = serializers.CharField(write_only=True)
    password_nueva = serializers.CharField(write_only=True, min_length=8)


class CambiarPasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        ser = CambiarPasswordSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        user = request.user

        if not user.check_password(v["password_actual"]):
            return Response(
                {"detail": "La contraseña actual es incorrecta."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if v["password_actual"] == v["password_nueva"]:
            return Response(
                {"detail": "La nueva contraseña debe ser diferente a la actual."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            validate_password(v["password_nueva"], user=user)
        except DjangoValidationError as exc:
            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)

        user.set_password(v["password_nueva"])
        user.save(update_fields=["password"])
        # Revocar todos los refresh tokens activos al cambiar contraseña
        try:
            from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken

            for tok in OutstandingToken.objects.filter(user=user):
                BlacklistedToken.objects.get_or_create(token=tok)
        except Exception:
            pass
        return Response(
            {"detail": "Contraseña actualizada correctamente."},
            status=status.HTTP_200_OK,
        )


class LogoutView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        raw_refresh = (request.data.get("refresh") or "").strip()
        if raw_refresh:
            try:
                RefreshToken(raw_refresh).blacklist()
            except Exception:
                # Si el token ya expiró o estaba revocado, el cierre de sesión sigue siendo exitoso
                pass
        return Response({"detail": "Sesión cerrada correctamente."}, status=status.HTTP_200_OK)


urlpatterns = [
    path("me/", MeView.as_view(), name="auth-me"),
    path("logout/", LogoutView.as_view(), name="auth-logout"),
    path("registro/", RegistroView.as_view(), name="auth-registro"),
    path("verificar-correo/", VerificarCorreoView.as_view(), name="auth-verificar-correo"),
    path("reenviar-verificacion/", ReenviarVerificacionView.as_view(), name="auth-reenviar-verificacion"),
    path("password-reset/solicitar/", PasswordResetSolicitarView.as_view(), name="auth-password-reset-solicitar"),
    path("password-reset/confirmar/", PasswordResetConfirmarView.as_view(), name="auth-password-reset-confirmar"),
    path("perfil/", PerfilUsuarioView.as_view(), name="auth-perfil"),
    path("cambiar-password/", CambiarPasswordView.as_view(), name="auth-cambiar-password"),
    path("unirse/<str:codigo>/", UnirseCondominioView.as_view(), name="auth-unirse"),
]

