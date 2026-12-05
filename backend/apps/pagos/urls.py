from decimal import Decimal
import uuid

from django.core.files.storage import default_storage
from django.db.models import Q
from django.urls import path
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.money import ServicioError
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .models import Pago
from .services import aprobar_pago, rechazar_pago, reportar_pago

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
MAX_IMG_BYTES = 10 * 1024 * 1024


class IsValidador(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Solo administradores o junta pueden validar pagos."


class PagoSerializer(serializers.ModelSerializer):
    inmueble_label = serializers.CharField(source="inmueble.__str__", read_only=True)
    usuario_reporta_nombre = serializers.CharField(source="usuario_reporta.nombre_completo", read_only=True)
    usuario_reporta_email = serializers.EmailField(source="usuario_reporta.email", read_only=True)
    validado_por_email = serializers.SerializerMethodField()

    class Meta:
        model = Pago
        fields = [
            "id",
            "inmueble",
            "inmueble_label",
            "usuario_reporta_nombre",
            "usuario_reporta_email",
            "fecha_pago",
            "metodo",
            "referencia",
            "moneda_original",
            "monto_original",
            "tasa_aplicada",
            "monto_equivalente_base",
            "comprobante_img_url",
            "estado",
            "validado_por_email",
            "motivo_rechazo",
            "creado_en",
        ]

    def get_validado_por_email(self, obj):
        return obj.validado_por.email if obj.validado_por_id else None


class PagoCreateSerializer(serializers.Serializer):
    inmueble = serializers.UUIDField()
    fecha_pago = serializers.DateField()
    metodo = serializers.ChoiceField(choices=Pago.Metodo.choices)
    referencia = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    moneda_original = serializers.ChoiceField(choices=Pago.MonedaOriginal.choices)
    monto_original = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    comprobante_img_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)


def _guardar_comprobante(request, archivo):
    ext = ""
    if "." in archivo.name:
        ext = "." + archivo.name.rsplit(".", 1)[1].lower()[:10]
    nombre = f"comprobantes/{uuid.uuid4().hex}{ext}"
    ruta = default_storage.save(nombre, archivo)
    return request.build_absolute_uri(default_storage.url(ruta))


class PagoListCreateView(APIView):
    permission_classes = [IsCondominioMember]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        qs = (
            Pago.objects.filter(condominio=request.condominio)
            .select_related("inmueble", "usuario_reporta", "validado_por")
            .order_by("-creado_en")
        )
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(Q(inmueble__propietario=request.user) | Q(inmueble__inquilino=request.user))
        estado = request.query_params.get("estado")
        if estado:
            qs = qs.filter(estado=estado)
        return Response(PagoSerializer(qs, many=True).data)

    def post(self, request):
        ser = PagoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"])
        if request.rol not in ADMIN_ROLES and request.user.id not in (inmueble.propietario_id, inmueble.inquilino_id):
            raise PermissionDenied("Solo puede reportar pagos de sus propios inmuebles.")

        comprobante_url = v.get("comprobante_img_url") or None
        archivo = request.FILES.get("comprobante")
        if archivo is not None:
            if archivo.size > MAX_IMG_BYTES:
                return Response({"detail": "El comprobante supera 10 MB."}, status=400)
            comprobante_url = _guardar_comprobante(request, archivo)

        try:
            pago = reportar_pago(
                inmueble=inmueble,
                usuario=request.user,
                fecha_pago=v["fecha_pago"],
                metodo=v["metodo"],
                moneda_original=v["moneda_original"],
                monto_original=v["monto_original"],
                referencia=v["referencia"].strip(),
                comprobante_img_url=comprobante_url,
            )
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        return Response(PagoSerializer(pago).data, status=status.HTTP_201_CREATED)


class AprobarPagoView(APIView):
    permission_classes = [IsValidador]

    def post(self, request, pk):
        pago = get_object_or_404(Pago.objects.filter(condominio=request.condominio), pk=pk)
        try:
            pago = aprobar_pago(pago.id, request.user)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PagoSerializer(pago).data)


class RechazarPagoView(APIView):
    permission_classes = [IsValidador]

    def post(self, request, pk):
        pago = get_object_or_404(Pago.objects.filter(condominio=request.condominio), pk=pk)
        motivo = (request.data.get("motivo") or "").strip()
        try:
            pago = rechazar_pago(pago.id, request.user, motivo=motivo)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PagoSerializer(pago).data)


urlpatterns = [
    path("pagos/", PagoListCreateView.as_view(), name="pagos-list"),
    path("pagos/<uuid:pk>/aprobar/", AprobarPagoView.as_view(), name="pagos-aprobar"),
    path("pagos/<uuid:pk>/rechazar/", RechazarPagoView.as_view(), name="pagos-rechazar"),
]

