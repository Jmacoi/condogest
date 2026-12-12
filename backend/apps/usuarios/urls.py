import logging

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.urls import path
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from apps.condominios.models import Condominio
from apps.core.money import ServicioError

from .demo import crear_entorno_demo
from .models import MiembroCondominio, Usuario
from .throttles import RegisterRateThrottle
from .verificacion import (
    enviar_codigo_verificacion,
    segundos_cooldown_restantes,
    verificar_codigo_otp,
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


urlpatterns = [
    path("me/", MeView.as_view(), name="auth-me"),
    path("registro/", RegistroView.as_view(), name="auth-registro"),
    path("verificar-correo/", VerificarCorreoView.as_view(), name="auth-verificar-correo"),
    path("reenviar-verificacion/", ReenviarVerificacionView.as_view(), name="auth-reenviar-verificacion"),
]

