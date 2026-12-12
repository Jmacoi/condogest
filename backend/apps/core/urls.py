from datetime import date
import math

from django.db.models import Q
from django.urls import path
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.models import AuditLog
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember


class IsAdminOrJuntaAuditoria(IsCondominioMember):
    roles = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
    message = "Solo administradores o miembros de la Junta pueden consultar la auditoría."


class AuditLogSerializer(serializers.ModelSerializer):
    usuario_email = serializers.SerializerMethodField()
    usuario_nombre = serializers.SerializerMethodField()

    class Meta:
        model = AuditLog
        fields = [
            "id",
            "fecha_hora",
            "usuario_email",
            "usuario_nombre",
            "tabla_afectada",
            "registro_id",
            "accion",
            "datos_anteriores",
            "datos_nuevos",
        ]

    def get_usuario_email(self, obj) -> str:
        return obj.usuario.email if obj.usuario_id else ""

    def get_usuario_nombre(self, obj) -> str:
        return obj.usuario.nombre_completo if obj.usuario_id else ""


class AuditoriaListView(APIView):
    permission_classes = [IsAdminOrJuntaAuditoria]

    def get(self, request):
        base_qs = AuditLog.objects.filter(condominio=request.condominio).select_related("usuario")

        acciones_disponibles = list(
            base_qs.values_list("accion", flat=True).distinct().order_by("accion")[:50]
        )

        qs = base_qs.order_by("-fecha_hora")

        accion = (request.query_params.get("accion") or "").strip()
        if accion:
            qs = qs.filter(accion__icontains=accion)

        tabla = (request.query_params.get("tabla") or "").strip()
        if tabla:
            qs = qs.filter(tabla_afectada__icontains=tabla)

        usuario_q = (request.query_params.get("usuario") or "").strip()
        if usuario_q:
            qs = qs.filter(
                Q(usuario__email__icontains=usuario_q)
                | Q(usuario__nombre_completo__icontains=usuario_q)
            )

        desde_str = (request.query_params.get("desde") or "").strip()
        if desde_str:
            try:
                desde = date.fromisoformat(desde_str)
                qs = qs.filter(fecha_hora__date__gte=desde)
            except ValueError:
                pass

        hasta_str = (request.query_params.get("hasta") or "").strip()
        if hasta_str:
            try:
                hasta = date.fromisoformat(hasta_str)
                qs = qs.filter(fecha_hora__date__lte=hasta)
            except ValueError:
                pass

        try:
            page = max(1, int(request.query_params.get("page") or 1))
        except ValueError:
            page = 1
        try:
            page_size = min(100, max(1, int(request.query_params.get("page_size") or 25)))
        except ValueError:
            page_size = 25

        total = qs.count()
        total_pages = max(1, math.ceil(total / page_size))
        if page > total_pages:
            page = total_pages
        offset = (page - 1) * page_size
        items = qs[offset : offset + page_size]

        return Response(
            {
                "count": total,
                "page": page,
                "page_size": page_size,
                "total_pages": total_pages,
                "acciones_disponibles": acciones_disponibles,
                "results": AuditLogSerializer(items, many=True).data,
            }
        )


urlpatterns = [
    path("auditoria/", AuditoriaListView.as_view(), name="auditoria-list"),
]
