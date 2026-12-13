from decimal import Decimal

from django.db.models import Q
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.uploads import refrescar_url_archivo, validar_y_guardar_archivo
from apps.finanzas.models import Proveedor
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import DocumentoCondominio, TicketMantenimiento

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]
MAX_FILE_BYTES = 10 * 1024 * 1024


class IsAdminOrJuntaMantenimiento(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o miembros de la Junta pueden gestionar tickets."


class IsAdminDocumentos(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden publicar o eliminar documentos oficiales."


class TicketMantenimientoSerializer(serializers.ModelSerializer):
    reportado_por_nombre = serializers.SerializerMethodField()
    inmueble_label = serializers.SerializerMethodField()
    proveedor_nombre = serializers.SerializerMethodField()
    foto_url = serializers.SerializerMethodField()

    class Meta:
        model = TicketMantenimiento
        fields = [
            "id",
            "inmueble",
            "inmueble_label",
            "reportado_por",
            "reportado_por_nombre",
            "titulo",
            "descripcion",
            "ubicacion",
            "prioridad",
            "estado",
            "foto_url",
            "costo_estimado_base",
            "proveedor",
            "proveedor_nombre",
            "respuesta_admin",
            "resuelto_en",
            "creado_en",
            "actualizado_en",
        ]

    def get_reportado_por_nombre(self, obj) -> str:
        return obj.reportado_por.nombre_completo or obj.reportado_por.email

    def get_inmueble_label(self, obj) -> str | None:
        return str(obj.inmueble) if obj.inmueble_id else None

    def get_proveedor_nombre(self, obj) -> str | None:
        return obj.proveedor.nombre if obj.proveedor_id else None

    def get_foto_url(self, obj) -> str | None:
        return refrescar_url_archivo(obj.foto_url)


class TicketCreateSerializer(serializers.Serializer):
    inmueble = serializers.UUIDField(required=False, allow_null=True)
    titulo = serializers.CharField(max_length=150)
    descripcion = serializers.CharField(min_length=5)
    ubicacion = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")
    prioridad = serializers.ChoiceField(
        choices=TicketMantenimiento.Prioridad.choices, default=TicketMantenimiento.Prioridad.MEDIA
    )


class TicketUpdateSerializer(serializers.Serializer):
    estado = serializers.ChoiceField(choices=TicketMantenimiento.Estado.choices, required=False)
    prioridad = serializers.ChoiceField(choices=TicketMantenimiento.Prioridad.choices, required=False)
    costo_estimado_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.00"), required=False, allow_null=True
    )
    proveedor = serializers.UUIDField(required=False, allow_null=True)
    respuesta_admin = serializers.CharField(required=False, allow_blank=True)


class TicketListCreateView(APIView):
    permission_classes = [IsCondominioMember]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        qs = (
            TicketMantenimiento.objects.filter(condominio=request.condominio)
            .select_related("inmueble", "reportado_por", "proveedor")
            .order_by("-creado_en")
        )
        if request.rol not in ADMIN_ROLES:
            mis_inmuebles = Inmueble.objects.filter(
                condominio=request.condominio
            ).filter(Q(propietario=request.user) | Q(inquilino=request.user)).values_list("id", flat=True)
            qs = qs.filter(Q(reportado_por=request.user) | Q(inmueble_id__in=mis_inmuebles))

        estado = (request.query_params.get("estado") or "").strip()
        if estado:
            qs = qs.filter(estado=estado)
        return Response(TicketMantenimientoSerializer(qs[:100], many=True).data)

    def post(self, request):
        data = request.data.copy()
        if data.get("inmueble") == "":
            data["inmueble"] = None
        ser = TicketCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        inmueble = None
        if v.get("inmueble"):
            inmueble = get_object_or_404(
                Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"]
            )
            if request.rol not in ADMIN_ROLES and request.user.id not in (
                inmueble.propietario_id,
                inmueble.inquilino_id,
            ):
                raise PermissionDenied("Solo puedes reportar averías sobre tus propios inmuebles o áreas comunes.")

        foto_url = None
        foto = request.FILES.get("foto")
        if foto is not None:
            if foto.size > MAX_FILE_BYTES:
                return Response({"detail": "La foto supera 10 MB."}, status=status.HTTP_400_BAD_REQUEST)
            foto_url = validar_y_guardar_archivo(request, foto, "tickets")

        ticket = TicketMantenimiento.objects.create(
            condominio=request.condominio,
            inmueble=inmueble,
            reportado_por=request.user,
            titulo=v["titulo"].strip(),
            descripcion=v["descripcion"].strip(),
            ubicacion=v.get("ubicacion", "").strip(),
            prioridad=v["prioridad"],
            foto_url=foto_url,
        )
        registrar_auditoria(
            usuario=request.user,
            instancia=ticket,
            accion="crear_ticket",
            despues={"titulo": ticket.titulo, "prioridad": ticket.prioridad},
        )
        return Response(TicketMantenimientoSerializer(ticket).data, status=status.HTTP_201_CREATED)


class TicketDetailView(APIView):
    permission_classes = [IsAdminOrJuntaMantenimiento]

    def patch(self, request, pk):
        ticket = get_object_or_404(
            TicketMantenimiento.objects.filter(condominio=request.condominio), pk=pk
        )
        data = request.data.copy()
        if data.get("proveedor") == "":
            data["proveedor"] = None
        if data.get("costo_estimado_base") == "":
            data["costo_estimado_base"] = None
        ser = TicketUpdateSerializer(data=data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        antes = {"estado": ticket.estado, "costo_estimado_base": ticket.costo_estimado_base}
        if "estado" in v:
            ticket.estado = v["estado"]
            if v["estado"] in (TicketMantenimiento.Estado.RESUELTO, TicketMantenimiento.Estado.CERRADO):
                if ticket.resuelto_en is None:
                    ticket.resuelto_en = timezone.now()
            else:
                ticket.resuelto_en = None
        if "prioridad" in v:
            ticket.prioridad = v["prioridad"]
        if "costo_estimado_base" in v:
            ticket.costo_estimado_base = v["costo_estimado_base"]
        if "proveedor" in v:
            if v["proveedor"]:
                ticket.proveedor = get_object_or_404(
                    Proveedor.objects.filter(condominio=request.condominio), pk=v["proveedor"]
                )
            else:
                ticket.proveedor = None
        if "respuesta_admin" in v:
            ticket.respuesta_admin = v["respuesta_admin"].strip()

        ticket.save()
        registrar_auditoria(
            usuario=request.user,
            instancia=ticket,
            accion="actualizar_ticket",
            antes=antes,
            despues={
                "estado": ticket.estado,
                "costo_estimado_base": ticket.costo_estimado_base,
            },
        )
        return Response(TicketMantenimientoSerializer(ticket).data, status=status.HTTP_200_OK)


class DocumentoCondominioSerializer(serializers.ModelSerializer):
    publicado_por_nombre = serializers.SerializerMethodField()
    categoria_label = serializers.SerializerMethodField()
    archivo_url = serializers.SerializerMethodField()

    class Meta:
        model = DocumentoCondominio
        fields = [
            "id",
            "titulo",
            "categoria",
            "categoria_label",
            "descripcion",
            "archivo_url",
            "publicado_por_nombre",
            "notificar_residentes",
            "creado_en",
        ]

    def get_publicado_por_nombre(self, obj) -> str:
        return obj.publicado_por.nombre_completo or obj.publicado_por.email

    def get_categoria_label(self, obj) -> str:
        return obj.get_categoria_display()

    def get_archivo_url(self, obj) -> str:
        return refrescar_url_archivo(obj.archivo_url) or obj.archivo_url


class DocumentoCreateSerializer(serializers.Serializer):
    titulo = serializers.CharField(max_length=160)
    categoria = serializers.ChoiceField(
        choices=DocumentoCondominio.Categoria.choices, default=DocumentoCondominio.Categoria.COMUNICADO
    )
    descripcion = serializers.CharField(required=False, allow_blank=True, default="")
    archivo_url = serializers.URLField(max_length=1000, required=False, allow_blank=True, allow_null=True)
    notificar_residentes = serializers.BooleanField(required=False, default=False)


class DocumentoListCreateView(APIView):
    permission_classes = [IsCondominioMember]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        qs = (
            DocumentoCondominio.objects.filter(condominio=request.condominio)
            .select_related("publicado_por")
            .order_by("-creado_en")
        )
        categoria = (request.query_params.get("categoria") or "").strip()
        if categoria:
            qs = qs.filter(categoria=categoria)
        return Response(DocumentoCondominioSerializer(qs[:100], many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden publicar documentos oficiales.")
        ser = DocumentoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        archivo_url = v.get("archivo_url") or None
        archivo = request.FILES.get("archivo")
        if archivo is not None:
            if archivo.size > MAX_FILE_BYTES:
                return Response({"detail": "El documento supera 10 MB."}, status=status.HTTP_400_BAD_REQUEST)
            archivo_url = validar_y_guardar_archivo(request, archivo, "documentos")

        if not archivo_url:
            return Response(
                {"detail": "Debes adjuntar un archivo PDF/imagen o indicar un enlace válido."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        doc = DocumentoCondominio.objects.create(
            condominio=request.condominio,
            titulo=v["titulo"].strip(),
            categoria=v["categoria"],
            descripcion=v.get("descripcion", "").strip(),
            archivo_url=archivo_url,
            publicado_por=request.user,
            notificar_residentes=v.get("notificar_residentes", False),
        )
        registrar_auditoria(
            usuario=request.user,
            instancia=doc,
            accion="publicar_documento",
            despues={"titulo": doc.titulo, "categoria": doc.categoria},
        )
        return Response(DocumentoCondominioSerializer(doc).data, status=status.HTTP_201_CREATED)


class DocumentoDetailView(APIView):
    permission_classes = [IsAdminDocumentos]

    def delete(self, request, pk):
        doc = get_object_or_404(
            DocumentoCondominio.objects.filter(condominio=request.condominio), pk=pk
        )
        titulo = doc.titulo
        doc.delete()
        return Response({"detail": f"Documento '{titulo}' eliminado correctamente."}, status=status.HTTP_200_OK)


urlpatterns = [
    path("tickets/", TicketListCreateView.as_view(), name="tickets-list"),
    path("tickets/<uuid:pk>/", TicketDetailView.as_view(), name="tickets-detail"),
    path("documentos/", DocumentoListCreateView.as_view(), name="documentos-list"),
    path("documentos/<uuid:pk>/", DocumentoDetailView.as_view(), name="documentos-detail"),
]
