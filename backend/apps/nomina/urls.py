from decimal import Decimal

from django.http import HttpResponse
from django.urls import path
from rest_framework import serializers, status
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.money import ServicioError
from apps.pagos.models import Pago
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import Empleado, PagoNomina
from .services import anular_pago_nomina, generar_recibo_nomina_pdf, registrar_pago_nomina

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]


class IsAdminOrJunta(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Se requiere rol de administración o junta para consultar la nómina."


class IsAdminWrite(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden gestionar empleados y pagos de nómina."


class EmpleadoSerializer(serializers.ModelSerializer):
    cargo_label = serializers.CharField(source="get_cargo_display", read_only=True)
    frecuencia_label = serializers.CharField(source="get_frecuencia_pago_display", read_only=True)

    class Meta:
        model = Empleado
        fields = [
            "id",
            "nombre_completo",
            "documento_identidad",
            "cargo",
            "cargo_label",
            "telefono",
            "datos_pago",
            "salario_mensual_base",
            "frecuencia_pago",
            "frecuencia_label",
            "fecha_ingreso",
            "activo",
            "creado_en",
        ]


class EmpleadoWriteSerializer(serializers.Serializer):
    nombre_completo = serializers.CharField(max_length=150)
    documento_identidad = serializers.CharField(max_length=50, required=False, allow_blank=True, default="")
    cargo = serializers.ChoiceField(choices=Empleado.Cargo.choices, default=Empleado.Cargo.CONSERJE)
    telefono = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    datos_pago = serializers.CharField(required=False, allow_blank=True, default="")
    salario_mensual_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, min_value=Decimal("0.01")
    )
    frecuencia_pago = serializers.ChoiceField(
        choices=Empleado.FrecuenciaPago.choices, default=Empleado.FrecuenciaPago.QUINCENAL
    )
    fecha_ingreso = serializers.DateField(required=False)
    activo = serializers.BooleanField(required=False, default=True)


class PagoNominaSerializer(serializers.ModelSerializer):
    empleado_nombre = serializers.CharField(source="empleado.nombre_completo", read_only=True)
    empleado_cargo = serializers.CharField(source="empleado.get_cargo_display", read_only=True)
    registrado_por_nombre = serializers.SerializerMethodField()

    class Meta:
        model = PagoNomina
        fields = [
            "id",
            "empleado",
            "empleado_nombre",
            "empleado_cargo",
            "fecha_pago",
            "concepto",
            "metodo",
            "moneda_original",
            "monto_original",
            "tasa_aplicada",
            "monto_equivalente_base",
            "referencia",
            "estado",
            "motivo_anulacion",
            "registrado_por_nombre",
            "gasto_asociado",
            "creado_en",
        ]

    def get_registrado_por_nombre(self, obj) -> str:
        return obj.registrado_por.nombre_completo or obj.registrado_por.email


class PagoNominaCreateSerializer(serializers.Serializer):
    empleado = serializers.UUIDField()
    fecha_pago = serializers.DateField()
    concepto = serializers.CharField(max_length=180)
    metodo = serializers.ChoiceField(choices=Pago.Metodo.choices)
    moneda_original = serializers.ChoiceField(choices=Pago.MonedaOriginal.choices)
    monto_original = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    referencia = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    periodo_id = serializers.UUIDField(required=False, allow_null=True)
    cuenta_id = serializers.UUIDField(required=False, allow_null=True)


class EmpleadoListCreateView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        qs = Empleado.objects.filter(condominio=request.condominio).order_by("-activo", "nombre_completo")
        return Response(EmpleadoSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden registrar empleados."}, status=403)
        ser = EmpleadoWriteSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        emp = Empleado.objects.create(condominio=request.condominio, **v)
        return Response(EmpleadoSerializer(emp).data, status=status.HTTP_201_CREATED)


class EmpleadoDetailView(APIView):
    permission_classes = [IsAdminWrite]

    def patch(self, request, pk):
        emp = get_object_or_404(Empleado.objects.filter(condominio=request.condominio), pk=pk)
        ser = EmpleadoWriteSerializer(data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        for field, val in ser.validated_data.items():
            setattr(emp, field, val.strip() if isinstance(val, str) else val)
        emp.save()
        return Response(EmpleadoSerializer(emp).data)


class PagoNominaListCreateView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        qs = (
            PagoNomina.objects.filter(condominio=request.condominio)
            .select_related("empleado", "registrado_por")
            .order_by("-fecha_pago", "-creado_en")
        )
        empleado_id = (request.query_params.get("empleado") or "").strip()
        if empleado_id:
            qs = qs.filter(empleado_id=empleado_id)
        return Response(PagoNominaSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response({"detail": "Solo administradores pueden registrar pagos de nómina."}, status=403)
        raw = request.data.copy()
        if raw.get("periodo_id") == "":
            raw["periodo_id"] = None
        if raw.get("cuenta_id") == "":
            raw["cuenta_id"] = None
        ser = PagoNominaCreateSerializer(data=raw)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        empleado = get_object_or_404(
            Empleado.objects.filter(condominio=request.condominio), pk=v["empleado"]
        )
        try:
            pago = registrar_pago_nomina(
                condominio=request.condominio,
                empleado=empleado,
                usuario=request.user,
                fecha_pago=v["fecha_pago"],
                concepto=v["concepto"],
                metodo=v["metodo"],
                moneda_original=v["moneda_original"],
                monto_original=v["monto_original"],
                referencia=v.get("referencia", ""),
                periodo_id=v.get("periodo_id"),
                cuenta_id=v.get("cuenta_id"),
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PagoNominaSerializer(pago).data, status=status.HTTP_201_CREATED)


class AnularPagoNominaView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        motivo = str(request.data.get("motivo") or "")
        try:
            pago = anular_pago_nomina(pk, request.condominio, request.user, motivo=motivo)
        except PagoNomina.DoesNotExist:
            return Response({"detail": "Pago de nómina no encontrado."}, status=status.HTTP_404_NOT_FOUND)
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PagoNominaSerializer(pago).data)


class ReciboNominaPdfView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request, pk):
        pago = get_object_or_404(
            PagoNomina.objects.select_related("condominio", "empleado").filter(condominio=request.condominio),
            pk=pk,
        )
        pdf_bytes = generar_recibo_nomina_pdf(pago)
        resp = HttpResponse(pdf_bytes, content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="recibo-nomina-{pago.id}.pdf"'
        return resp


urlpatterns = [
    path("nomina/empleados/", EmpleadoListCreateView.as_view(), name="nomina-empleados-list"),
    path("nomina/empleados/<uuid:pk>/", EmpleadoDetailView.as_view(), name="nomina-empleados-detail"),
    path("nomina/pagos/", PagoNominaListCreateView.as_view(), name="nomina-pagos-list"),
    path("nomina/pagos/<uuid:pk>/anular/", AnularPagoNominaView.as_view(), name="nomina-pagos-anular"),
    path("nomina/pagos/<uuid:pk>/recibo/", ReciboNominaPdfView.as_view(), name="nomina-pagos-recibo"),
]
