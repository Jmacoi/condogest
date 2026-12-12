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
from apps.core.notificaciones import enviar_correo_condominio
from apps.usuarios.models import MiembroCondominio, Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import ConfirmacionAsistencia, ReunionCondominio, Sugerencia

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
        enviar_correo_condominio(sugerencia.condominio, [sugerencia.autor.email], asunto, texto, html)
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


class ReunionSerializer(serializers.ModelSerializer):
    creado_por_nombre = serializers.SerializerMethodField()
    total_asistira = serializers.SerializerMethodField()
    total_no_asistira = serializers.SerializerMethodField()
    mi_confirmacion = serializers.SerializerMethodField()

    class Meta:
        model = ReunionCondominio
        fields = [
            "id",
            "titulo",
            "tipo",
            "fecha_hora",
            "lugar_o_enlace",
            "orden_del_dia",
            "estado",
            "creado_por_nombre",
            "notificada_en",
            "total_asistira",
            "total_no_asistira",
            "mi_confirmacion",
            "creado_en",
        ]

    def get_creado_por_nombre(self, obj) -> str:
        return obj.creado_por.nombre_completo or obj.creado_por.email

    def get_total_asistira(self, obj) -> int:
        return sum(1 for c in obj.confirmaciones.all() if c.estado == ConfirmacionAsistencia.Estado.ASISTIRA)

    def get_total_no_asistira(self, obj) -> int:
        return sum(1 for c in obj.confirmaciones.all() if c.estado == ConfirmacionAsistencia.Estado.NO_ASISTIRA)

    def get_mi_confirmacion(self, obj) -> str | None:
        user = self.context.get("user")
        if not user:
            return None
        for c in obj.confirmaciones.all():
            if c.usuario_id == user.id:
                return c.estado
        return None


class ReunionWriteSerializer(serializers.Serializer):
    titulo = serializers.CharField(max_length=160)
    tipo = serializers.ChoiceField(choices=ReunionCondominio.Tipo.choices, default=ReunionCondominio.Tipo.ORDINARIA)
    fecha_hora = serializers.DateTimeField()
    lugar_o_enlace = serializers.CharField(max_length=250)
    orden_del_dia = serializers.CharField(required=False, allow_blank=True, default="")
    estado = serializers.ChoiceField(
        choices=ReunionCondominio.Estado.choices, required=False, default=ReunionCondominio.Estado.PROGRAMADA
    )
    notificar_ahora = serializers.BooleanField(required=False, default=False)


def enviar_convocatoria_reunion(reunion: ReunionCondominio) -> dict:
    miembros = (
        MiembroCondominio.objects.select_related("usuario")
        .filter(condominio=reunion.condominio, activo=True, usuario__is_active=True)
    )
    correos = sorted({m.usuario.email.strip().lower() for m in miembros if m.usuario.email})
    if not correos:
        return {"enviados": 0, "destinatarios": 0}

    condo_nombre = reunion.condominio.nombre
    fecha_local = timezone.localtime(reunion.fecha_hora)
    fecha_str = fecha_local.strftime("%d/%m/%Y %I:%M %p")
    asunto = f"[{condo_nombre}] Convocatoria: {reunion.titulo}"
    texto = (
        f"Convocatoria — {reunion.get_tipo_display()}\n"
        f"Condominio: {condo_nombre}\n"
        f"Título: {reunion.titulo}\n"
        f"Fecha y hora: {fecha_str}\n"
        f"Lugar / Enlace: {reunion.lugar_o_enlace}\n"
    )
    if reunion.orden_del_dia:
        texto += f"\nOrden del día:\n{reunion.orden_del_dia}\n"

    html = (
        "<!DOCTYPE html><html lang='es'><body style='font-family:Arial,sans-serif;background:#e0e5ec;"
        "color:#1e293b;padding:24px;margin:0;'>"
        "<div style='max-width:560px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;'>"
        "<div style='background:#065f46;color:#ffffff;padding:18px 24px;'>"
        f"<p style='margin:0;font-size:12px;opacity:0.9;'>{escape(condo_nombre)} • {escape(reunion.get_tipo_display())}</p>"
        f"<h2 style='margin:4px 0 0;font-size:18px;'>{escape(reunion.titulo)}</h2>"
        "</div><div style='padding:24px;'>"
        f"<p style='margin:0 0 8px;font-size:14px;'><strong>Fecha y hora:</strong> {escape(fecha_str)}</p>"
        f"<p style='margin:0 0 14px;font-size:14px;'><strong>Lugar / Enlace:</strong> {escape(reunion.lugar_o_enlace)}</p>"
        + (
            f"<div style='background:#f1f5f9;border-radius:12px;padding:14px;font-size:13px;white-space:pre-line;'>"
            f"<strong>Orden del día:</strong><br/>{escape(reunion.orden_del_dia)}</div>"
            if reunion.orden_del_dia
            else ""
        )
        + "<p style='margin:16px 0 0;font-size:12px;color:#475569;'>"
        "Puedes confirmar tu asistencia ingresando al Portal Residente de CondoGest.</p>"
        "</div></div></body></html>"
    )

    # B12: Enviar individualmente respetando ConfiguracionCorreo sin exponer emails entre vecinos
    enviados = 0
    for correo in correos:
        try:
            enviados += enviar_correo_condominio(reunion.condominio, [correo], asunto, texto, html)
        except Exception:
            logger.exception("Error enviando convocatoria de reunión %s a %s", reunion.id, correo)
    reunion.notificada_en = timezone.now()
    reunion.save(update_fields=["notificada_en", "actualizado_en"])
    return {"enviados": enviados, "destinatarios": len(correos)}


class ReunionListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = (
            ReunionCondominio.objects.filter(condominio=request.condominio)
            .select_related("creado_por")
            .prefetch_related("confirmaciones")
            .order_by("-fecha_hora")
        )
        estado_f = (request.query_params.get("estado") or "").strip()
        if estado_f:
            qs = qs.filter(estado=estado_f)
        return Response(ReunionSerializer(qs, many=True, context={"user": request.user}).data)

    def post(self, request):
        if request.rol not in ADMIN_ROLES:
            return Response(
                {"detail": "Solo administración o junta pueden crear reuniones."},
                status=status.HTTP_403_FORBIDDEN,
            )
        ser = ReunionWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        reunion = ReunionCondominio.objects.create(
            condominio=request.condominio,
            titulo=v["titulo"].strip(),
            tipo=v["tipo"],
            fecha_hora=v["fecha_hora"],
            lugar_o_enlace=v["lugar_o_enlace"].strip(),
            orden_del_dia=v.get("orden_del_dia", "").strip(),
            estado=v.get("estado", ReunionCondominio.Estado.PROGRAMADA),
            creado_por=request.user,
        )
        notif_info = None
        if v.get("notificar_ahora"):
            try:
                notif_info = enviar_convocatoria_reunion(reunion)
            except Exception:
                logger.exception("Error enviando convocatoria de reunión %s", reunion.id)
                notif_info = {"enviados": 0, "error": True}

        reunion = ReunionCondominio.objects.select_related("creado_por").prefetch_related("confirmaciones").get(pk=reunion.pk)
        data = ReunionSerializer(reunion, context={"user": request.user}).data
        if notif_info is not None:
            data["notificacion"] = notif_info
        return Response(data, status=status.HTTP_201_CREATED)


class ReunionDetailView(APIView):
    permission_classes = [IsAdminOrJunta]

    def patch(self, request, pk):
        reunion = get_object_or_404(
            ReunionCondominio.objects.filter(condominio=request.condominio)
            .select_related("creado_por")
            .prefetch_related("confirmaciones"),
            pk=pk,
        )
        ser = ReunionWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        for field in ("titulo", "tipo", "fecha_hora", "lugar_o_enlace", "orden_del_dia", "estado"):
            if field in v:
                val = v[field].strip() if isinstance(v[field], str) else v[field]
                setattr(reunion, field, val)
        reunion.save()
        return Response(ReunionSerializer(reunion, context={"user": request.user}).data)


class ReunionNotificarView(APIView):
    permission_classes = [IsAdminOrJunta]

    def post(self, request, pk):
        reunion = get_object_or_404(
            ReunionCondominio.objects.select_related("condominio").filter(condominio=request.condominio),
            pk=pk,
        )
        try:
            res = enviar_convocatoria_reunion(reunion)
        except Exception:
            logger.exception("Error enviando convocatoria de reunión %s", reunion.id)
            return Response(
                {"detail": "No se pudo enviar la convocatoria por correo en este momento."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )
        registrar_auditoria(
            request.user,
            reunion,
            "notificar_reunion",
            None,
            res,
            condominio_id=request.condominio.id,
        )
        return Response(res, status=status.HTTP_200_OK)


class ReunionConfirmarView(APIView):
    permission_classes = [IsCondominioMember]

    def post(self, request, pk):
        reunion = get_object_or_404(
            ReunionCondominio.objects.filter(condominio=request.condominio),
            pk=pk,
        )
        estado = (request.data.get("estado") or "").strip()
        if estado not in (
            ConfirmacionAsistencia.Estado.ASISTIRA,
            ConfirmacionAsistencia.Estado.NO_ASISTIRA,
        ):
            return Response(
                {"detail": "Estado inválido. Usa 'asistira' o 'no_asistira'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        ConfirmacionAsistencia.objects.update_or_create(
            reunion=reunion,
            usuario=request.user,
            defaults={"estado": estado},
        )
        reunion = (
            ReunionCondominio.objects.select_related("creado_por")
            .prefetch_related("confirmaciones")
            .get(pk=reunion.pk)
        )
        return Response(ReunionSerializer(reunion, context={"user": request.user}).data, status=status.HTTP_200_OK)


urlpatterns = [
    path("sugerencias/", SugerenciaListCreateView.as_view(), name="sugerencias-list"),
    path("sugerencias/<uuid:pk>/responder/", SugerenciaResponderView.as_view(), name="sugerencias-responder"),
    path("reuniones/", ReunionListCreateView.as_view(), name="reuniones-list"),
    path("reuniones/<uuid:pk>/", ReunionDetailView.as_view(), name="reuniones-detail"),
    path("reuniones/<uuid:pk>/notificar/", ReunionNotificarView.as_view(), name="reuniones-notificar"),
    path("reuniones/<uuid:pk>/confirmar/", ReunionConfirmarView.as_view(), name="reuniones-confirmar"),
]
