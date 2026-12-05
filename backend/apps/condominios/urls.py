from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.http import HttpResponse
from django.urls import path
from rest_framework import serializers, status, viewsets
from rest_framework.parsers import MultiPartParser
from rest_framework.response import Response
from rest_framework.routers import DefaultRouter
from rest_framework.views import APIView

from apps.core.money import q2
from apps.finanzas.models import AvisoCobro
from apps.usuarios.models import MiembroCondominio, Rol, Usuario
from apps.usuarios.permissions import IsCondominioMember

from .importador import ImportacionError, importar_inmuebles
from .models import Inmueble
from .plantilla import XLSX_CONTENT_TYPE, generar_plantilla_inmuebles_xlsx

MAX_BYTES = 5 * 1024 * 1024
ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminCondominio(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden gestionar inmuebles."


class InmuebleSerializer(serializers.ModelSerializer):
    propietario_email = serializers.EmailField(source="propietario.email", read_only=True)
    propietario_nombre = serializers.CharField(source="propietario.nombre_completo", read_only=True)
    inquilino_email = serializers.SerializerMethodField()
    deuda_base = serializers.SerializerMethodField()

    class Meta:
        model = Inmueble
        fields = [
            "id",
            "torre_o_zona",
            "identificador",
            "alicuota",
            "saldo_a_favor_base",
            "propietario_email",
            "propietario_nombre",
            "inquilino_email",
            "deuda_base",
        ]

    def get_inquilino_email(self, obj):
        return obj.inquilino.email if obj.inquilino_id else None

    def get_deuda_base(self, obj):
        avisos = obj.avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
        total = q2(sum((a.monto_total_base - a.monto_pagado_base for a in avisos), Decimal("0")))
        return f"{total:.2f}"


class InmuebleCreateSerializer(serializers.Serializer):
    torre_o_zona = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    identificador = serializers.CharField(max_length=50)
    alicuota = serializers.DecimalField(max_digits=8, decimal_places=5, min_value=Decimal("0.00001"), max_value=Decimal("100"))
    propietario_email = serializers.EmailField()
    propietario_nombre = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    saldo_a_favor_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, default=Decimal("0.00"), min_value=Decimal("0.00")
    )


class InmuebleViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = InmuebleSerializer
    permission_classes = [IsCondominioMember]

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Inmueble.objects.none()
        qs = (
            Inmueble.objects.filter(condominio=self.request.condominio)
            .select_related("propietario", "inquilino")
            .prefetch_related("avisos")
            .order_by("torre_o_zona", "identificador")
        )
        if self.request.rol not in ADMIN_ROLES:
            qs = qs.filter(Q(propietario=self.request.user) | Q(inquilino=self.request.user))
        q = (self.request.query_params.get("q") or "").strip()
        if q:
            qs = qs.filter(
                Q(identificador__icontains=q)
                | Q(torre_o_zona__icontains=q)
                | Q(propietario__nombre_completo__icontains=q)
                | Q(propietario__email__icontains=q)
            )
        return qs

    def create(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden crear inmuebles."}, status=status.HTTP_403_FORBIDDEN)
        ser = InmuebleCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        data = ser.validated_data
        email = data["propietario_email"].strip().lower()
        nombre = data["propietario_nombre"].strip()
        try:
            with transaction.atomic():
                prop, created = Usuario.objects.get_or_create(
                    email=email, defaults={"nombre_completo": nombre or email}
                )
                if created:
                    prop.set_unusable_password()
                    prop.save(update_fields=["password"])
                MiembroCondominio.objects.get_or_create(
                    usuario=prop, condominio=request.condominio, defaults={"rol": Rol.PROPIETARIO}
                )
                inmueble = Inmueble.objects.create(
                    condominio=request.condominio,
                    torre_o_zona=data["torre_o_zona"].strip(),
                    identificador=data["identificador"].strip(),
                    alicuota=data["alicuota"],
                    propietario=prop,
                    saldo_a_favor_base=data["saldo_a_favor_base"],
                )
        except IntegrityError:
            return Response(
                {"detail": "Ya existe un inmueble con esa torre/zona e identificador en este condominio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(InmuebleSerializer(inmueble).data, status=status.HTTP_201_CREATED)


class ImportarInmueblesView(APIView):
    """POST multipart con el campo `archivo` (.xlsx). Todo o nada."""

    permission_classes = [IsAdminCondominio]
    parser_classes = [MultiPartParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if archivo is None:
            return Response({"errores": ["Falta el campo 'archivo'."]}, status=400)
        if archivo.size > MAX_BYTES:
            return Response({"errores": ["El archivo supera 5 MB."]}, status=400)
        try:
            n = importar_inmuebles(request.condominio, archivo, request.user)
        except ImportacionError as e:
            return Response({"errores": e.errores}, status=400)
        return Response({"creados": n}, status=201)


class PlantillaInmueblesView(APIView):
    """GET que descarga la plantilla corporativa .xlsx lista para importar inmuebles."""

    permission_classes = [IsAdminCondominio]

    def get(self, request):
        contenido = generar_plantilla_inmuebles_xlsx(request.condominio)
        resp = HttpResponse(contenido, content_type=XLSX_CONTENT_TYPE)
        resp["Content-Disposition"] = 'attachment; filename="plantilla-inmuebles.xlsx"'
        return resp


router = DefaultRouter()
router.register("inmuebles", InmuebleViewSet, basename="inmueble")
urlpatterns = [
    path("inmuebles/plantilla.xlsx", PlantillaInmueblesView.as_view(), name="inmuebles-plantilla"),
    path("inmuebles/importar/", ImportarInmueblesView.as_view(), name="inmuebles-importar"),
] + router.urls
