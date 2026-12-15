from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Count, DecimalField, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import CuentaBancariaCondominio
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2
from apps.core.pagination import paginar_queryset
from apps.core.uploads import refrescar_url_archivo, validar_y_guardar_archivo
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import FacturaProveedor, Gasto, MovimientoCuenta, Periodo, Proveedor
from .tesoreria import _resolver_tasa_y_equivalente

WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]
MAX_FILE_BYTES = 10 * 1024 * 1024


class IsProveedorReader(IsCondominioMember):
    roles = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
    message = "Solo administradores o miembros de la Junta pueden consultar proveedores y cuentas por pagar."


class IsProveedorWriter(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden gestionar proveedores y pagos de facturas."


class ProveedorSerializer(serializers.ModelSerializer):
    facturas_pendientes = serializers.SerializerMethodField()
    saldo_pendiente_base = serializers.SerializerMethodField()

    class Meta:
        model = Proveedor
        fields = [
            "id",
            "nombre",
            "rif_o_documento",
            "categoria",
            "telefono",
            "email",
            "datos_pago",
            "activo",
            "facturas_pendientes",
            "saldo_pendiente_base",
            "creado_en",
        ]

    def get_facturas_pendientes(self, obj) -> int:
        if hasattr(obj, "pend_count"):
            return int(obj.pend_count or 0)
        return obj.facturas.filter(estado=FacturaProveedor.Estado.PENDIENTE).count()

    def get_saldo_pendiente_base(self, obj) -> str:
        if hasattr(obj, "pend_sum"):
            val = obj.pend_sum or Decimal("0.00")
        else:
            val = (
                obj.facturas.filter(estado=FacturaProveedor.Estado.PENDIENTE).aggregate(
                    s=Sum("monto_equivalente_base")
                )["s"]
                or Decimal("0.00")
            )
        return f"{q2(val):.2f}"


class ProveedorWriteSerializer(serializers.Serializer):
    nombre = serializers.CharField(max_length=150)
    rif_o_documento = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    categoria = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    email = serializers.EmailField(required=False, allow_blank=True, default="")
    datos_pago = serializers.CharField(max_length=1000, required=False, allow_blank=True, default="")
    activo = serializers.BooleanField(required=False, default=True)


class ProveedorListCreateView(APIView):
    permission_classes = [IsProveedorReader]

    def get(self, request):
        pend_count_sq = (
            FacturaProveedor.objects.filter(
                proveedor_id=OuterRef("pk"), estado=FacturaProveedor.Estado.PENDIENTE
            )
            .values("proveedor_id")
            .annotate(c=Count("id"))
            .values("c")[:1]
        )
        pend_sum_sq = (
            FacturaProveedor.objects.filter(
                proveedor_id=OuterRef("pk"), estado=FacturaProveedor.Estado.PENDIENTE
            )
            .values("proveedor_id")
            .annotate(s=Sum("monto_equivalente_base"))
            .values("s")[:1]
        )
        qs = (
            Proveedor.objects.filter(condominio=request.condominio)
            .annotate(
                pend_count=Coalesce(Subquery(pend_count_sq), Value(0)),
                pend_sum=Coalesce(
                    Subquery(pend_sum_sq, output_field=DecimalField(max_digits=12, decimal_places=2)),
                    Value(Decimal("0.00")),
                ),
            )
            .order_by("-activo", "nombre")
        )
        return Response(ProveedorSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden crear proveedores.")
        ser = ProveedorWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        prov = Proveedor.objects.create(
            condominio=request.condominio,
            nombre=v["nombre"].strip(),
            rif_o_documento=v["rif_o_documento"].strip(),
            categoria=v["categoria"].strip(),
            telefono=v["telefono"].strip(),
            email=v["email"].strip().lower(),
            datos_pago=v["datos_pago"].strip(),
            activo=v.get("activo", True),
        )
        registrar_auditoria(
            usuario=request.user,
            instancia=prov,
            accion="crear_proveedor",
            despues={"nombre": prov.nombre, "categoria": prov.categoria},
        )
        return Response(ProveedorSerializer(prov).data, status=status.HTTP_201_CREATED)


class ProveedorDetailView(APIView):
    permission_classes = [IsProveedorWriter]

    def patch(self, request, pk):
        prov = get_object_or_404(Proveedor.objects.filter(condominio=request.condominio), pk=pk)
        ser = ProveedorWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        for field in ("nombre", "rif_o_documento", "categoria", "telefono", "datos_pago"):
            if field in v:
                setattr(prov, field, v[field].strip())
        if "email" in v:
            prov.email = v["email"].strip().lower()
        if "activo" in v:
            prov.activo = bool(v["activo"])
        prov.save()
        return Response(ProveedorSerializer(prov).data)

    def delete(self, request, pk):
        prov = get_object_or_404(Proveedor.objects.filter(condominio=request.condominio), pk=pk)
        if prov.facturas.exists():
            prov.activo = False
            prov.save(update_fields=["activo", "actualizado_en"])
            return Response(
                {"detail": "El proveedor tiene facturas asociadas y fue marcado como inactivo."},
                status=status.HTTP_200_OK,
            )
        prov.delete()
        return Response({"detail": "Proveedor eliminado correctamente."}, status=status.HTTP_200_OK)


class FacturaProveedorSerializer(serializers.ModelSerializer):
    proveedor_nombre = serializers.SerializerMethodField()
    proveedor_categoria = serializers.SerializerMethodField()
    dias_para_vencer = serializers.SerializerMethodField()
    registrado_por_nombre = serializers.SerializerMethodField()
    archivo_factura_url = serializers.SerializerMethodField()

    class Meta:
        model = FacturaProveedor
        fields = [
            "id",
            "proveedor",
            "proveedor_nombre",
            "proveedor_categoria",
            "numero_factura",
            "fecha_emision",
            "fecha_vencimiento",
            "dias_para_vencer",
            "concepto",
            "moneda_original",
            "monto_original",
            "tasa_aplicada",
            "monto_equivalente_base",
            "estado",
            "fecha_pago",
            "referencia_pago",
            "motivo_anulacion",
            "archivo_factura_url",
            "gasto",
            "movimiento_cuenta",
            "registrado_por_nombre",
            "creado_en",
        ]

    def get_proveedor_nombre(self, obj) -> str:
        return obj.proveedor.nombre if obj.proveedor_id else ""

    def get_proveedor_categoria(self, obj) -> str:
        return obj.proveedor.categoria if obj.proveedor_id else ""

    def get_dias_para_vencer(self, obj) -> int | None:
        if obj.estado != FacturaProveedor.Estado.PENDIENTE:
            return None
        return (obj.fecha_vencimiento - timezone.localdate()).days

    def get_registrado_por_nombre(self, obj) -> str:
        if not obj.registrado_por_id:
            return ""
        return obj.registrado_por.nombre_completo or obj.registrado_por.email

    def get_archivo_factura_url(self, obj) -> str | None:
        return refrescar_url_archivo(obj.archivo_factura_url)


class FacturaProveedorCreateSerializer(serializers.Serializer):
    proveedor = serializers.UUIDField()
    numero_factura = serializers.CharField(max_length=60)
    fecha_emision = serializers.DateField(default=date.today)
    fecha_vencimiento = serializers.DateField()
    concepto = serializers.CharField(max_length=255)
    moneda_original = serializers.ChoiceField(choices=MovimientoCuenta.MonedaOriginal.choices, default="USD")
    monto_original = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    tasa_manual = serializers.DecimalField(max_digits=12, decimal_places=6, required=False, allow_null=True)
    archivo_factura_url = serializers.URLField(max_length=1000, required=False, allow_blank=True, allow_null=True)


class FacturaProveedorListCreateView(APIView):
    permission_classes = [IsProveedorReader]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        qs = (
            FacturaProveedor.objects.filter(condominio=request.condominio)
            .select_related("proveedor", "registrado_por")
            .order_by("estado", "fecha_vencimiento", "-creado_en")
        )
        estado = (request.query_params.get("estado") or "").strip()
        if estado:
            qs = qs.filter(estado=estado)
        proveedor_id = (request.query_params.get("proveedor") or "").strip()
        if proveedor_id:
            qs = qs.filter(proveedor_id=proveedor_id)
        return paginar_queryset(request, qs, FacturaProveedorSerializer, default_limit=150)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden registrar facturas de proveedores.")
        data = request.data.copy()
        if data.get("tasa_manual") == "":
            data["tasa_manual"] = None
        ser = FacturaProveedorCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        prov = get_object_or_404(Proveedor.objects.filter(condominio=request.condominio), pk=v["proveedor"])
        if v["fecha_vencimiento"] < v["fecha_emision"]:
            return Response(
                {"detail": "La fecha de vencimiento no puede ser anterior a la fecha de emisión."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        archivo_url = v.get("archivo_factura_url") or None
        archivo = request.FILES.get("archivo_factura")
        if archivo is not None:
            if archivo.size > MAX_FILE_BYTES:
                return Response({"detail": "El archivo de factura supera 10 MB."}, status=status.HTTP_400_BAD_REQUEST)
            archivo_url = validar_y_guardar_archivo(request, archivo, "facturas_proveedores")

        try:
            tasa, monto_base = _resolver_tasa_y_equivalente(
                monto_original=v["monto_original"],
                moneda_original=v["moneda_original"],
                moneda_base=request.condominio.moneda_base,
                fecha_mov=v["fecha_emision"],
                tasa_manual=v.get("tasa_manual"),
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        factura = FacturaProveedor.objects.create(
            condominio=request.condominio,
            proveedor=prov,
            numero_factura=v["numero_factura"].strip(),
            fecha_emision=v["fecha_emision"],
            fecha_vencimiento=v["fecha_vencimiento"],
            concepto=v["concepto"].strip(),
            moneda_original=v["moneda_original"],
            monto_original=q2(v["monto_original"]),
            tasa_aplicada=tasa,
            monto_equivalente_base=monto_base,
            archivo_factura_url=archivo_url,
            registrado_por=request.user,
        )
        registrar_auditoria(
            usuario=request.user,
            instancia=factura,
            accion="crear_factura_proveedor",
            despues={
                "proveedor": prov.nombre,
                "numero": factura.numero_factura,
                "monto_base": monto_base,
            },
        )
        return Response(FacturaProveedorSerializer(factura).data, status=status.HTTP_201_CREATED)


class PagarFacturaProveedorView(APIView):
    permission_classes = [IsProveedorWriter]

    def post(self, request, pk):
        cuenta_id = (request.data.get("cuenta_id") or "").strip() or None
        periodo_id = (request.data.get("periodo_id") or "").strip() or None
        referencia = (request.data.get("referencia_pago") or "").strip()[:80]
        fecha_pago_raw = (request.data.get("fecha_pago") or "").strip()
        try:
            fecha_pago = date.fromisoformat(fecha_pago_raw) if fecha_pago_raw else timezone.localdate()
        except ValueError:
            return Response({"detail": "Fecha de pago inválida (use YYYY-MM-DD)."}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            factura = (
                FacturaProveedor.objects.select_for_update(of=("self",))
                .select_related("proveedor")
                .filter(condominio=request.condominio, pk=pk)
                .first()
            )
            if factura is None:
                return Response({"detail": "Factura no encontrada en este condominio."}, status=status.HTTP_404_NOT_FOUND)
            if factura.estado != FacturaProveedor.Estado.PENDIENTE:
                return Response(
                    {"detail": f"La factura ya está en estado '{factura.estado}' y no puede pagarse nuevamente."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

            gasto_obj = None
            if periodo_id:
                periodo = Periodo.objects.filter(condominio=request.condominio, pk=periodo_id).first()
                if periodo is None:
                    return Response({"detail": "Periodo no encontrado en este condominio."}, status=status.HTTP_400_BAD_REQUEST)
                if periodo.estado != Periodo.Estado.BORRADOR:
                    return Response(
                        {"detail": "Solo se puede cargar el gasto en un periodo en borrador."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                gasto_obj = Gasto.objects.create(
                    condominio=request.condominio,
                    periodo=periodo,
                    categoria=factura.proveedor.categoria or "Servicios / Proveedores",
                    descripcion=f"Factura #{factura.numero_factura} - {factura.concepto}",
                    proveedor=factura.proveedor.nombre,
                    monto_base=factura.monto_equivalente_base,
                    tipo_reparto=Gasto.Reparto.ALICUOTA,
                    archivo_factura_url=factura.archivo_factura_url,
                )

            mov_obj = None
            if cuenta_id:
                cuenta = (
                    CuentaBancariaCondominio.objects.select_for_update()
                    .filter(condominio=request.condominio, pk=cuenta_id)
                    .first()
                )
                if cuenta is None:
                    return Response(
                        {"detail": "La cuenta bancaria seleccionada no pertenece a este condominio."},
                        status=status.HTTP_400_BAD_REQUEST,
                    )
                mov_obj = MovimientoCuenta.objects.create(
                    condominio=request.condominio,
                    cuenta=cuenta,
                    tipo=MovimientoCuenta.Tipo.EGRESO,
                    moneda_original=factura.moneda_original,
                    monto_original=factura.monto_original,
                    tasa_aplicada=factura.tasa_aplicada,
                    monto_equivalente_base=factura.monto_equivalente_base,
                    fecha=fecha_pago,
                    concepto=f"Pago Factura #{factura.numero_factura} ({factura.proveedor.nombre})",
                    referencia=referencia,
                    gasto=gasto_obj,
                    registrado_por=request.user,
                )

            factura.estado = FacturaProveedor.Estado.PAGADA
            factura.fecha_pago = fecha_pago
            factura.referencia_pago = referencia
            factura.gasto = gasto_obj
            factura.movimiento_cuenta = mov_obj
            factura.save(
                update_fields=[
                    "estado",
                    "fecha_pago",
                    "referencia_pago",
                    "gasto",
                    "movimiento_cuenta",
                    "actualizado_en",
                ]
            )
            registrar_auditoria(
                usuario=request.user,
                instancia=factura,
                accion="pagar_factura_proveedor",
                antes={"estado": "pendiente"},
                despues={
                    "estado": "pagada",
                    "referencia": referencia,
                    "gasto_id": str(gasto_obj.id) if gasto_obj else None,
                    "movimiento_cuenta_id": str(mov_obj.id) if mov_obj else None,
                },
            )

        return Response(FacturaProveedorSerializer(factura).data, status=status.HTTP_200_OK)


class AnularFacturaProveedorView(APIView):
    permission_classes = [IsProveedorWriter]

    def post(self, request, pk):
        motivo = (request.data.get("motivo") or "").strip()
        if not motivo:
            return Response({"detail": "El motivo de anulación es obligatorio."}, status=status.HTTP_400_BAD_REQUEST)

        with transaction.atomic():
            factura = (
                FacturaProveedor.objects.select_for_update()
                .filter(condominio=request.condominio, pk=pk)
                .first()
            )
            if factura is None:
                return Response({"detail": "Factura no encontrada en este condominio."}, status=status.HTTP_404_NOT_FOUND)
            if factura.estado != FacturaProveedor.Estado.PENDIENTE:
                return Response(
                    {"detail": f"Solo se pueden anular facturas pendientes (estado actual: {factura.estado})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            factura.estado = FacturaProveedor.Estado.ANULADA
            factura.motivo_anulacion = motivo[:255]
            factura.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])
            registrar_auditoria(
                usuario=request.user,
                instancia=factura,
                accion="anular_factura_proveedor",
                antes={"estado": "pendiente"},
                despues={"estado": "anulada", "motivo": factura.motivo_anulacion},
            )
        return Response(FacturaProveedorSerializer(factura).data, status=status.HTTP_200_OK)


urlpatterns = [
    path("proveedores/", ProveedorListCreateView.as_view(), name="proveedores-list"),
    path("proveedores/<uuid:pk>/", ProveedorDetailView.as_view(), name="proveedores-detail"),
    path("facturas-proveedores/", FacturaProveedorListCreateView.as_view(), name="facturas-proveedores-list"),
    path("facturas-proveedores/<uuid:pk>/pagar/", PagarFacturaProveedorView.as_view(), name="facturas-proveedores-pagar"),
    path("facturas-proveedores/<uuid:pk>/anular/", AnularFacturaProveedorView.as_view(), name="facturas-proveedores-anular"),
]
