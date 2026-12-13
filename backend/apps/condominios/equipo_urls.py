import logging
import secrets
from html import escape

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import transaction
from django.db.models import Q
from django.urls import path
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.audit import registrar_auditoria
from apps.core.notificaciones import _portal_url, _wrap_html, enviar_correo_condominio
from apps.usuarios.models import MiembroCondominio, Rol, Usuario
from apps.usuarios.permissions import IsCondominioMember

from .models import Inmueble

logger = logging.getLogger(__name__)
ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]
ROLES_DESIGNABLES = [Rol.ADMINISTRADOR, Rol.JUNTA]


class IsEquipoReader(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o miembros de la Junta pueden ver el equipo administrativo."


class IsEquipoWriter(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden designar o revocar miembros del equipo administrativo."


def _serialize_miembro(m: MiembroCondominio, current_user_id) -> dict:
    return {
        "id": str(m.id),
        "usuario_id": str(m.usuario_id),
        "email": m.usuario.email,
        "nombre_completo": m.usuario.nombre_completo or m.usuario.email,
        "telefono": m.usuario.telefono,
        "rol": m.rol,
        "creado_en": m.creado_en.isoformat(),
        "es_usuario_actual": m.usuario_id == current_user_id,
    }


def _contar_otros_admins_activos(condominio, excluir_membresia_id) -> int:
    return (
        MiembroCondominio.objects.filter(
            condominio=condominio,
            activo=True,
            rol__in=WRITE_ADMIN_ROLES,
        )
        .exclude(pk=excluir_membresia_id)
        .count()
    )


class DesignarMiembroSerializer(serializers.Serializer):
    email = serializers.EmailField()
    nombre_completo = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    rol = serializers.ChoiceField(choices=[(Rol.ADMINISTRADOR, "Administrador"), (Rol.JUNTA, "Junta de Condominio")])
    password = serializers.CharField(write_only=True, required=False, allow_blank=True, default="")

    def validate_email(self, value: str) -> str:
        return value.strip().lower()


class EquipoAdminListCreateView(APIView):
    permission_classes = [IsEquipoReader]

    def get(self, request):
        qs = (
            MiembroCondominio.objects.filter(
                condominio=request.condominio,
                activo=True,
                rol__in=ADMIN_ROLES,
            )
            .select_related("usuario")
            .order_by("rol", "usuario__nombre_completo", "usuario__email")
        )
        return Response([_serialize_miembro(m, request.user.id) for m in qs])

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden designar nuevos administradores o miembros de la Junta.")
        ser = DesignarMiembroSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        email = v["email"]
        nombre = v.get("nombre_completo", "").strip()
        telefono = v.get("telefono", "").strip()
        rol_nuevo = v["rol"]
        raw_pass = (v.get("password") or "").strip()

        password_temporal = None
        usuario_nuevo = False

        with transaction.atomic():
            user = Usuario.objects.filter(email__iexact=email).first()
            if user is None:
                usuario_nuevo = True
                if not raw_pass:
                    password_temporal = f"Cg{secrets.token_urlsafe(7)}9!"
                else:
                    try:
                        validate_password(raw_pass)
                    except DjangoValidationError as exc:
                        return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
                    password_temporal = raw_pass

                user = Usuario.objects.create_user(
                    email=email,
                    password=password_temporal,
                    nombre_completo=nombre or email,
                    telefono=telefono,
                    email_verificado=True,
                )
            else:
                # Seguridad cross-tenant: nunca sobrescribir la clave de un usuario existente con contraseña
                update_fields = []
                if nombre and not user.nombre_completo:
                    user.nombre_completo = nombre
                    update_fields.append("nombre_completo")
                if telefono and not user.telefono:
                    user.telefono = telefono
                    update_fields.append("telefono")
                if not user.has_usable_password():
                    if not raw_pass:
                        password_temporal = f"Cg{secrets.token_urlsafe(7)}9!"
                    else:
                        try:
                            validate_password(raw_pass, user=user)
                        except DjangoValidationError as exc:
                            return Response({"detail": " ".join(exc.messages)}, status=status.HTTP_400_BAD_REQUEST)
                        password_temporal = raw_pass
                    user.set_password(password_temporal)
                    user.email_verificado = True
                    update_fields.extend(["password", "email_verificado"])
                if update_fields:
                    user.save(update_fields=update_fields)

            membresia, created = MiembroCondominio.objects.get_or_create(
                usuario=user,
                condominio=request.condominio,
                defaults={"rol": rol_nuevo, "activo": True},
            )
            rol_anterior = None if created else membresia.rol
            if not created:
                if membresia.rol == Rol.SUPERADMIN:
                    return Response(
                        {"detail": "No se puede modificar el rol de un Superadmin."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                membresia.rol = rol_nuevo
                membresia.activo = True
                membresia.save(update_fields=["rol", "activo", "actualizado_en"])

            registrar_auditoria(
                usuario=request.user,
                instancia=membresia,
                accion="designar_administrador",
                antes={"rol": rol_anterior} if rol_anterior else None,
                despues={"usuario": user.email, "rol": rol_nuevo, "activo": True},
                condominio_id=request.condominio.id,
            )

        # Enviar correo de bienvenida (best-effort)
        try:
            portal_base = _portal_url().rstrip("/")
            origin = portal_base[: -len("/portal")] if portal_base.endswith("/portal") else portal_base
            login_url = f"{origin}/login"
            rol_label = "Administrador" if rol_nuevo == Rol.ADMINISTRADOR else "Junta de Condominio"
            asunto = f"[{request.condominio.nombre}] Has sido designado como {rol_label}"
            extra_clave = (
                f"\nTu contraseña temporal de acceso es: {password_temporal}\n"
                "Te recomendamos cambiarla al ingresar desde 'Mi Perfil y Seguridad'.\n"
                if password_temporal
                else "\nIngresa con tu contraseña habitual de CondoGest.\n"
            )
            texto = (
                f"Hola {user.nombre_completo or user.email},\n\n"
                f"Has sido designado como {rol_label} en {request.condominio.nombre}.\n"
                f"{extra_clave}\nAccede en: {login_url}\n"
            )
            html = _wrap_html(
                request.condominio.nombre,
                f"Designación como {rol_label}",
                f"<p>Hola <strong>{escape(user.nombre_completo or user.email)}</strong>,</p>"
                f"<p>Has sido designado como <strong>{escape(rol_label)}</strong> en <strong>{escape(request.condominio.nombre)}</strong>.</p>"
                + (
                    f"<p>Contraseña temporal: <code style='font-weight:bold;'>{escape(password_temporal)}</code></p>"
                    if password_temporal
                    else "<p>Puedes iniciar sesión con tu cuenta habitual de CondoGest.</p>"
                )
                + f"<p style='margin-top:16px;'><a href='{escape(login_url)}' style='display:inline-block;"
                "background:#065f46;color:#ffffff;padding:10px 18px;border-radius:10px;text-decoration:none;font-weight:bold;'>"
                "Ingresar al Panel Administrativo</a></p>",
            )
            enviar_correo_condominio(request.condominio, [user.email], asunto, texto, html)
        except Exception:
            logger.exception("No se pudo enviar correo de bienvenida administrativa a %s", user.email)

        return Response(
            {
                "miembro": _serialize_miembro(membresia, request.user.id),
                "password_temporal": password_temporal,
                "usuario_nuevo": usuario_nuevo,
                "detail": (
                    f"{user.nombre_completo or user.email} designado como "
                    f"{'Administrador' if rol_nuevo == Rol.ADMINISTRADOR else 'Junta de Condominio'}."
                ),
            },
            status=status.HTTP_201_CREATED,
        )


class EquipoAdminDetailView(APIView):
    permission_classes = [IsEquipoWriter]

    def patch(self, request, pk):
        membresia = get_object_or_404(
            MiembroCondominio.objects.filter(condominio=request.condominio, activo=True).select_related("usuario"),
            pk=pk,
        )
        nuevo_rol = (request.data.get("rol") or "").strip()
        if nuevo_rol not in ROLES_DESIGNABLES:
            return Response(
                {"detail": "Rol inválido. Solo se permite 'administrador' o 'junta'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if membresia.rol == Rol.SUPERADMIN:
            return Response({"detail": "No se puede modificar el rol de un Superadmin."}, status=status.HTTP_400_BAD_REQUEST)

        if membresia.rol == Rol.ADMINISTRADOR and nuevo_rol != Rol.ADMINISTRADOR:
            if _contar_otros_admins_activos(request.condominio, membresia.id) == 0:
                return Response(
                    {"detail": "El condominio debe mantener al menos un Administrador activo."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        rol_antes = membresia.rol
        membresia.rol = nuevo_rol
        membresia.save(update_fields=["rol", "actualizado_en"])
        registrar_auditoria(
            usuario=request.user,
            instancia=membresia,
            accion="cambiar_rol_equipo",
            antes={"usuario": membresia.usuario.email, "rol": rol_antes},
            despues={"usuario": membresia.usuario.email, "rol": nuevo_rol},
            condominio_id=request.condominio.id,
        )
        return Response(_serialize_miembro(membresia, request.user.id), status=status.HTTP_200_OK)

    def delete(self, request, pk):
        membresia = get_object_or_404(
            MiembroCondominio.objects.filter(condominio=request.condominio, activo=True).select_related("usuario"),
            pk=pk,
        )
        if membresia.usuario_id == request.user.id:
            return Response(
                {"detail": "No puedes revocar tu propio acceso administrativo."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if membresia.rol == Rol.SUPERADMIN:
            return Response({"detail": "No se puede revocar un Superadmin."}, status=status.HTTP_400_BAD_REQUEST)
        if membresia.rol == Rol.ADMINISTRADOR and _contar_otros_admins_activos(request.condominio, membresia.id) == 0:
            return Response(
                {"detail": "El condominio debe mantener al menos un Administrador activo."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        rol_antes = membresia.rol
        tiene_unidad = (
            Inmueble.objects.filter(condominio=request.condominio)
            .filter(Q(propietario=membresia.usuario) | Q(inquilino=membresia.usuario))
            .exists()
        )
        if tiene_unidad:
            membresia.rol = Rol.PROPIETARIO
            membresia.save(update_fields=["rol", "actualizado_en"])
            detail = f"Se retiró el rol administrativo a {membresia.usuario.email}; conserva acceso como Propietario por su vivienda."
        else:
            membresia.activo = False
            membresia.save(update_fields=["activo", "actualizado_en"])
            detail = f"Se revocó el acceso administrativo de {membresia.usuario.email}."

        registrar_auditoria(
            usuario=request.user,
            instancia=membresia,
            accion="revocar_rol_equipo",
            antes={"usuario": membresia.usuario.email, "rol": rol_antes, "activo": True},
            despues={"usuario": membresia.usuario.email, "rol": membresia.rol, "activo": membresia.activo},
            condominio_id=request.condominio.id,
        )
        return Response({"detail": detail}, status=status.HTTP_200_OK)


urlpatterns = [
    path("equipo-admin/", EquipoAdminListCreateView.as_view(), name="equipo-admin-list"),
    path("equipo-admin/<uuid:pk>/", EquipoAdminDetailView.as_view(), name="equipo-admin-detail"),
]
