import logging
from html import escape

from django.db.models import Q
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.notificaciones import enviar_correo
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import Sugerencia

logger = logging.getLogger(__name__)
ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]


class IsAdminOrJunta(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administración o junta pueden responder sugerencias."


class SugerenciaSerializer(serializers.ModelSerializer):
    autor_nombre = serializers.SerializerMethodField()
    autor_email = serializers.EmailField(source="autor.email", read_only=True)
    inmueble_label = serializers.SerializerMethodField()
    respondido_por_nombre = serializers.SerializerMethodField()

    class Meta:
        model = Sugerencia
        fields = [
            "id",
            "categoria",
            "asunto",
            "descripcion",
            "estado",
            "respuesta_admin",
            "respondido_en",
            "respondido_por_nombre",
            "autor_nombre",
            "autor_email",
            "inmueble",
            "inmueble_label",
            "creado_en",
            "actualizado_en",
        ]

    def get_autor_nombre(self, obj) -> str:
        return obj.autor.nombre_completo or obj.autor.email

    def get_inmueble_label(self, obj) -> str | None:
        return str(obj.inmueble) if obj.inmueble_id else None

    def get_respondido_por_nombre(self, obj) -> str | None:
        if not obj.respondido_por_id:
            return None
        return obj.respondido_por.nombre_completo or obj.respondido_por.email


class SugerenciaCreateSerializer(serializers.Serializer):
    categoria = serializers.ChoiceField(
        choices=Sugerencia.Categoria.choices, default=Sugerencia.Categoria.SUGERENCIA
    )
    asunto = serializers.CharField(max_length=150)
    descripcion = serializers.CharField(min_length=5)
    inmueble = serializers.UUIDField(required=False, allow_null=True)

    def validate_asunto(self, value: str) -> str:
        clean = value.strip()
        if len(clean) < 3:
            raise serializers.ValidationError("Ingresa un asunto descriptivo.")
        return clean

    def validate_descripcion(self, value: str) -> str:
        clean = value.strip()
        if len(clean) < 5:
            raise serializers.ValidationError("Ingresa el detalle de tu mensaje.")
        return clean


class SugerenciaResponderSerializer(serializers.Serializer):
    estado = serializers.ChoiceField(choices=Sugerencia.Estado.choices, required=False)
    respuesta_admin = serializers.CharField(required=False, allow_blank=True)


def _notificar_respuesta_sugerencia(sugerencia: Sugerencia) -> None:
    if not sugerencia.autor.email:
        return
    condo_nombre = sugerencia.condominio.nombre
    asunto = f"[{condo_nombre}] Respuesta a tu {sugerencia.get_categoria_display()}: {sugerencia.asunto}"
    texto = (
        f"Hola {sugerencia.autor.nombre_completo or sugerencia.autor.email},\n\n"
        f"La administración de {condo_nombre} actualizó tu mensaje en el Buzón de Sugerencias.\n"
        f"Asunto: {sugerencia.asunto}\n"
        f"Estado: {sugerencia.get_estado_display()}\n"
    )
    if sugerencia.respuesta_admin:
        texto += f"\nRespuesta:\n{sugerencia.respuesta_admin}\n"

    html = (
        "<!DOCTYPE html><html lang='es'><body style='font-family:Arial,sans-serif;background:#e0e5ec;"
        "color:#1e293b;padding:24px;margin:0;'>"
        "<div style='max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;'>"
        "<div style='background:#065f46;color:#ffffff;padding:18px 24px;'>"
        f"<p style='margin:0;font-size:12px;opacity:0.9;'>{escape(condo_nombre)} • Buzón de Sugerencias</p>"
        f"<h2 style='margin:4px 0 0;font-size:18px;'>{escape(sugerencia.asunto)}</h2>"
        "</div><div style='padding:24px;'>"
        f"<p style='margin:0 0 12px;font-size:14px;'>Estado actual: <strong>{escape(sugerencia.get_estado_display())}</strong></p>"
        + (
            f"<div style='background:#f1f5f9;border-radius:12px;padding:16px;font-size:14px;color:#1e293b;'>"
            f"{escape(sugerencia.respuesta_admin)}</div>"
            if sugerencia.respuesta_admin
            else ""
        )
        + "</div></div></body></html>"
    )
    try:
        enviar_correo([sugerencia.autor.email], asunto, texto, html)
    except Exception:
        logger.exception("No se pudo enviar notificación de respuesta de sugerencia %s", sugerencia.id)


class SugerenciaListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = (
            Sugerencia.objects.filter(condominio=request.condominio)
            .select_related("autor", "inmueble", "respondido_por")
            .order_by("-creado_en")
        )
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(autor=request.user)

        estado_f = (request.query_params.get("estado") or "").strip()
        if estado_f:
            qs = qs.filter(estado=estado_f)
        cat_f = (request.query_params.get("categoria") or "").strip()
        if cat_f:
            qs = qs.filter(categoria=cat_f)

        return Response(SugerenciaSerializer(qs, many=True).data)

    def post(self, request):
        raw = request.data.copy()
        if raw.get("inmueble") == "":
            raw["inmueble"] = None
        ser = SugerenciaCreateSerializer(data=raw)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        inmueble = None
        if v.get("inmueble"):
            qs_inm = Inmueble.objects.filter(condominio=request.condominio, pk=v["inmueble"])
            if request.rol not in ADMIN_ROLES:
                qs_inm = qs_inm.filter(Q(propietario=request.user) | Q(inquilino=request.user))
            inmueble = get_object_or_404(qs_inm)
        else:
            inmueble = (
                Inmueble.objects.filter(condominio=request.condominio)
                .filter(Q(propietario=request.user) | Q(inquilino=request.user))
                .first()
            )

        sug = Sugerencia.objects.create(
            condominio=request.condominio,
            autor=request.user,
            inmueble=inmueble,
            categoria=v["categoria"],
            asunto=v["asunto"],
            descripcion=v["descripcion"],
        )
        return Response(SugerenciaSerializer(sug).data, status=status.HTTP_201_CREATED)


class SugerenciaResponderView(APIView):
    permission_classes = [IsAdminOrJunta]

    def patch(self, request, pk):
        sug = get_object_or_404(
            Sugerencia.objects.select_related("autor", "condominio", "inmueble").filter(condominio=request.condominio),
            pk=pk,
        )
        ser = SugerenciaResponderSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        antes = {"estado": sug.estado, "respuesta_admin": sug.respuesta_admin}
        if "respuesta_admin" in v:
            sug.respuesta_admin = v["respuesta_admin"].strip()
            sug.respondido_por = request.user
            sug.respondido_en = timezone.now()
            if "estado" not in v and sug.respuesta_admin:
                sug.estado = Sugerencia.Estado.RESPONDIDA
        if "estado" in v:
            sug.estado = v["estado"]
            if not sug.respondido_por_id:
                sug.respondido_por = request.user
                sug.respondido_en = timezone.now()

        sug.save()
        registrar_auditoria(
            request.user,
            sug,
            "responder_sugerencia",
            antes,
            {"estado": sug.estado, "respuesta_admin": sug.respuesta_admin},
            condominio_id=request.condominio.id,
        )
        _notificar_respuesta_sugerencia(sug)
        return Response(SugerenciaSerializer(sug).data, status=status.HTTP_200_OK)


urlpatterns = [
    path("sugerencias/", SugerenciaListCreateView.as_view(), name="sugerencias-list"),
    path("sugerencias/<uuid:pk>/responder/", SugerenciaResponderView.as_view(), name="sugerencias-responder"),
]
