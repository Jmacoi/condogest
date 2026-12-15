from datetime import date
from decimal import Decimal

from django.urls import path
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import CuentaBancariaCondominio
from apps.core.money import ServicioError
from apps.core.pagination import paginar_queryset
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import MovimientoCuenta, MovimientoFondoReserva
from .tesoreria import (
    anular_movimiento_cuenta,
    anular_movimiento_fondo_reserva,
    obtener_resumen_tesoreria,
    registrar_movimiento_cuenta,
    registrar_movimiento_fondo_reserva,
)

WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsTesoreriaReader(IsCondominioMember):
    roles = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
    message = "Solo administradores o miembros de la Junta pueden acceder a Tesorería."


class IsTesoreriaWriter(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden registrar o anular movimientos de Tesorería."


class MovimientoCuentaSerializer(serializers.ModelSerializer):
    cuenta_label = serializers.SerializerMethodField()
    tipo_label = serializers.SerializerMethodField()
    registrado_por_nombre = serializers.SerializerMethodField()

    class Meta:
        model = MovimientoCuenta
        fields = [
            "id",
            "cuenta",
            "cuenta_label",
            "tipo",
            "tipo_label",
            "moneda_original",
            "monto_original",
            "tasa_aplicada",
            "monto_equivalente_base",
            "fecha",
            "concepto",
            "referencia",
            "estado",
            "motivo_anulacion",
            "pago",
            "gasto",
            "pago_nomina",
            "movimiento_par",
            "registrado_por_nombre",
            "creado_en",
        ]

    def get_cuenta_label(self, obj) -> str:
        return str(obj.cuenta) if obj.cuenta_id else ""

    def get_tipo_label(self, obj) -> str:
        return obj.get_tipo_display()

    def get_registrado_por_nombre(self, obj) -> str:
        if not obj.registrado_por_id:
            return ""
        return obj.registrado_por.nombre_completo or obj.registrado_por.email


class MovimientoCuentaCreateSerializer(serializers.Serializer):
    cuenta = serializers.UUIDField()
    cuenta_destino = serializers.UUIDField(required=False, allow_null=True)
    tipo = serializers.ChoiceField(
        choices=[
            ("ingreso", "Ingreso"),
            ("egreso", "Egreso"),
            ("transferencia", "Transferencia entre cuentas"),
            ("ajuste", "Ajuste"),
        ]
    )
    moneda_original = serializers.ChoiceField(choices=MovimientoCuenta.MonedaOriginal.choices)
    monto_original = serializers.DecimalField(max_digits=14, decimal_places=2)
    tasa_manual = serializers.DecimalField(max_digits=12, decimal_places=6, required=False, allow_null=True)
    fecha = serializers.DateField(default=date.today)
    concepto = serializers.CharField(max_length=255)
    referencia = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")


class MovimientoFondoReservaSerializer(serializers.ModelSerializer):
    cuenta_label = serializers.SerializerMethodField()
    registrado_por_nombre = serializers.SerializerMethodField()

    class Meta:
        model = MovimientoFondoReserva
        fields = [
            "id",
            "tipo",
            "monto_base",
            "fecha",
            "concepto",
            "comprobante_url",
            "estado",
            "motivo_anulacion",
            "cuenta",
            "cuenta_label",
            "registrado_por_nombre",
            "creado_en",
        ]

    def get_cuenta_label(self, obj) -> str | None:
        return str(obj.cuenta) if obj.cuenta_id else None

    def get_registrado_por_nombre(self, obj) -> str:
        if not obj.registrado_por_id:
            return ""
        return obj.registrado_por.nombre_completo or obj.registrado_por.email


class MovimientoFondoCreateSerializer(serializers.Serializer):
    tipo = serializers.ChoiceField(choices=MovimientoFondoReserva.Tipo.choices)
    monto_base = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    fecha = serializers.DateField(default=date.today)
    concepto = serializers.CharField(max_length=255)
    cuenta = serializers.UUIDField(required=False, allow_null=True)
    comprobante_url = serializers.URLField(max_length=1000, required=False, allow_blank=True, allow_null=True)


class TesoreriaResumenView(APIView):
    permission_classes = [IsTesoreriaReader]

    def get(self, request):
        return Response(obtener_resumen_tesoreria(request.condominio))


class TesoreriaMovimientosView(APIView):
    permission_classes = [IsTesoreriaReader]

    def get(self, request):
        qs = (
            MovimientoCuenta.objects.filter(condominio=request.condominio)
            .select_related("cuenta", "registrado_por")
            .order_by("-fecha", "-creado_en")
        )
        cuenta_id = (request.query_params.get("cuenta") or "").strip()
        if cuenta_id:
            qs = qs.filter(cuenta_id=cuenta_id)
        tipo = (request.query_params.get("tipo") or "").strip()
        if tipo:
            qs = qs.filter(tipo=tipo)
        estado = (request.query_params.get("estado") or "").strip()
        if estado:
            qs = qs.filter(estado=estado)
        desde = (request.query_params.get("desde") or "").strip()
        if desde:
            try:
                qs = qs.filter(fecha__gte=date.fromisoformat(desde))
            except ValueError:
                pass
        hasta = (request.query_params.get("hasta") or "").strip()
        if hasta:
            try:
                qs = qs.filter(fecha__lte=date.fromisoformat(hasta))
            except ValueError:
                pass
        return paginar_queryset(request, qs, MovimientoCuentaSerializer, default_limit=150)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden registrar movimientos de Tesorería.")
        data = request.data.copy()
        if data.get("cuenta_destino") == "":
            data["cuenta_destino"] = None
        if data.get("tasa_manual") == "":
            data["tasa_manual"] = None
        ser = MovimientoCuentaCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        cuenta = get_object_or_404(
            CuentaBancariaCondominio.objects.filter(condominio=request.condominio),
            pk=v["cuenta"],
        )
        cuenta_destino = None
        if v.get("cuenta_destino"):
            cuenta_destino = get_object_or_404(
                CuentaBancariaCondominio.objects.filter(condominio=request.condominio),
                pk=v["cuenta_destino"],
            )

        try:
            mov = registrar_movimiento_cuenta(
                condominio=request.condominio,
                cuenta=cuenta,
                cuenta_destino=cuenta_destino,
                tipo=v["tipo"],
                moneda_original=v["moneda_original"],
                monto_original=v["monto_original"],
                tasa_manual=v.get("tasa_manual"),
                fecha_mov=v["fecha"],
                concepto=v["concepto"],
                referencia=v.get("referencia", ""),
                usuario=request.user,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(MovimientoCuentaSerializer(mov).data, status=status.HTTP_201_CREATED)


class AnularMovimientoCuentaView(APIView):
    permission_classes = [IsTesoreriaWriter]

    def post(self, request, pk):
        motivo = (request.data.get("motivo") or "").strip()
        try:
            mov = anular_movimiento_cuenta(
                movimiento_id=pk,
                condominio=request.condominio,
                usuario=request.user,
                motivo=motivo,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MovimientoCuentaSerializer(mov).data)


class FondoReservaView(APIView):
    permission_classes = [IsTesoreriaReader]

    def get(self, request):
        qs = (
            MovimientoFondoReserva.objects.filter(condominio=request.condominio)
            .select_related("cuenta", "registrado_por")
            .order_by("-fecha", "-creado_en")
        )
        return paginar_queryset(request, qs, MovimientoFondoReservaSerializer, default_limit=100)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden registrar movimientos del Fondo de Reserva.")
        data = request.data.copy()
        if data.get("cuenta") == "":
            data["cuenta"] = None
        ser = MovimientoFondoCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        cuenta = None
        if v.get("cuenta"):
            cuenta = get_object_or_404(
                CuentaBancariaCondominio.objects.filter(condominio=request.condominio),
                pk=v["cuenta"],
            )

        try:
            mov = registrar_movimiento_fondo_reserva(
                condominio=request.condominio,
                tipo=v["tipo"],
                monto_base=v["monto_base"],
                fecha_mov=v["fecha"],
                concepto=v["concepto"],
                cuenta=cuenta,
                comprobante_url=v.get("comprobante_url") or None,
                usuario=request.user,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(MovimientoFondoReservaSerializer(mov).data, status=status.HTTP_201_CREATED)


class AnularFondoReservaView(APIView):
    permission_classes = [IsTesoreriaWriter]

    def post(self, request, pk):
        motivo = (request.data.get("motivo") or "").strip()
        try:
            mov = anular_movimiento_fondo_reserva(
                movimiento_id=pk,
                condominio=request.condominio,
                usuario=request.user,
                motivo=motivo,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(MovimientoFondoReservaSerializer(mov).data)


urlpatterns = [
    path("tesoreria/resumen/", TesoreriaResumenView.as_view(), name="tesoreria-resumen"),
    path("tesoreria/movimientos/", TesoreriaMovimientosView.as_view(), name="tesoreria-movimientos"),
    path("tesoreria/movimientos/<uuid:pk>/anular/", AnularMovimientoCuentaView.as_view(), name="tesoreria-movimientos-anular"),
    path("tesoreria/fondo-reserva/", FondoReservaView.as_view(), name="tesoreria-fondo-reserva"),
    path("tesoreria/fondo-reserva/<uuid:pk>/anular/", AnularFondoReservaView.as_view(), name="tesoreria-fondo-anular"),
]
