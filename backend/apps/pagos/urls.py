from decimal import Decimal
import json
import logging
import math
import time
import uuid

from django.conf import settings
from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.urls import path
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import Inmueble
from apps.core.money import ServicioError
from apps.core.pagination import paginar_queryset
from apps.core.uploads import refrescar_url_archivo, validar_y_guardar_archivo
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .extracto import preconciliar_extracto_bancario
from .models import Pago
from .services import (
    aprobar_pago,
    rechazar_pago,
    registrar_pago_directo,
    reportar_pago,
    reportar_pagos_lote,
    reversar_pago,
)

logger = logging.getLogger(__name__)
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
    comprobante_img_url = serializers.SerializerMethodField()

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
            "motivo_anulacion",
            "idempotency_key",
            "lote_id",
            "creado_en",
        ]

    def get_validado_por_email(self, obj) -> str | None:
        return obj.validado_por.email if obj.validado_por_id else None

    def get_comprobante_img_url(self, obj) -> str | None:
        return refrescar_url_archivo(obj.comprobante_img_url)


class PagoCreateSerializer(serializers.Serializer):
    inmueble = serializers.UUIDField()
    fecha_pago = serializers.DateField()
    metodo = serializers.ChoiceField(choices=Pago.Metodo.choices)
    referencia = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    moneda_original = serializers.ChoiceField(choices=Pago.MonedaOriginal.choices)
    monto_original = serializers.DecimalField(max_digits=14, decimal_places=2, min_value=Decimal("0.01"))
    comprobante_img_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)
    idempotency_key = serializers.UUIDField(required=False, allow_null=True)


def _guardar_comprobante(request, archivo):
    return validar_y_guardar_archivo(request, archivo, "comprobantes")


def _leer_idempotency_key(request, validated_key):
    raw_header = (request.headers.get("Idempotency-Key") or "").strip()
    if raw_header:
        try:
            return uuid.UUID(raw_header)
        except ValueError:
            raise ServicioError("El header 'Idempotency-Key' debe ser un UUID válido.")
    return validated_key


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
        return paginar_queryset(request, qs, PagoSerializer)

    def post(self, request):
        ser = PagoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        try:
            idem_key = _leer_idempotency_key(request, v.get("idempotency_key"))
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)

        # 1. Idempotencia: si llega la misma clave, devolver el pago ya creado sin duplicar
        if idem_key is not None:
            existente = Pago.objects.filter(
                condominio=request.condominio,
                idempotency_key=idem_key,
                usuario_reporta=request.user,
            ).first()
            if existente is not None:
                return Response(PagoSerializer(existente).data, status=status.HTTP_200_OK)

        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"])
        if request.rol not in ADMIN_ROLES and request.user.id not in (inmueble.propietario_id, inmueble.inquilino_id):
            raise PermissionDenied("Solo puede reportar pagos de sus propios inmuebles.")

        # 2. Cooldown anti-duplicados por inmueble/usuario
        cooldown_secs = int(getattr(settings, "PAGO_COOLDOWN_SECONDS", 60))
        cooldown_key = f"pago_cooldown:{request.condominio.id}:{inmueble.id}:{request.user.id}"
        if cooldown_secs > 0:
            expira_en = cache.get(cooldown_key)
            ahora = time.time()
            if expira_en and expira_en > ahora:
                restante = max(1, math.ceil(expira_en - ahora))
                return Response(
                    {
                        "detail": f"Ya reportaste un pago recientemente. Espera {restante} segundos para evitar duplicados.",
                        "retry_after": restante,
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                    headers={"Retry-After": str(restante)},
                )

        comprobante_url = v.get("comprobante_img_url") or None
        archivo = request.FILES.get("comprobante")
        if archivo is not None:
            if archivo.size > MAX_IMG_BYTES:
                return Response({"detail": "El comprobante supera 10 MB."}, status=400)
            try:
                comprobante_url = _guardar_comprobante(request, archivo)
            except ValidationError:
                raise
            except Exception:
                logger.exception("Error subiendo comprobante de pago al almacenamiento")
                return Response(
                    {
                        "detail": (
                            "No se pudo guardar la imagen del comprobante en el almacenamiento. "
                            "Intenta de nuevo o repórtalo sin adjunto."
                        )
                    },
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        try:
            with transaction.atomic():
                pago = reportar_pago(
                    inmueble=inmueble,
                    usuario=request.user,
                    fecha_pago=v["fecha_pago"],
                    metodo=v["metodo"],
                    moneda_original=v["moneda_original"],
                    monto_original=v["monto_original"],
                    referencia=v["referencia"].strip(),
                    comprobante_img_url=comprobante_url,
                    idempotency_key=idem_key,
                )
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except IntegrityError:
            # B10: Si la colisión fue por Idempotency-Key concurrente, responder 200 idempotente
            if idem_key is not None:
                existente = Pago.objects.filter(
                    condominio=request.condominio,
                    idempotency_key=idem_key,
                    usuario_reporta=request.user,
                ).first()
                if existente is not None:
                    return Response(PagoSerializer(existente).data, status=status.HTTP_200_OK)
            return Response(
                {"detail": "Ya existe un pago activo o aprobado con esa misma referencia y método de pago."},
                status=status.HTTP_409_CONFLICT,
            )

        if cooldown_secs > 0:
            cache.set(cooldown_key, time.time() + cooldown_secs, timeout=cooldown_secs)

        resp = Response(PagoSerializer(pago).data, status=status.HTTP_201_CREATED)
        if cooldown_secs > 0:
            resp["X-Pago-Cooldown"] = str(cooldown_secs)
        return resp


class AprobarPagoView(APIView):
    permission_classes = [IsValidador]

    def post(self, request, pk):
        pago = get_object_or_404(Pago.objects.filter(condominio=request.condominio), pk=pk)
        cuenta_id = (request.data.get("cuenta_id") or "").strip() or None
        try:
            pago = aprobar_pago(pago.id, request.user, cuenta_id=cuenta_id)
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


class ReversarPagoView(APIView):
    permission_classes = [IsValidador]

    def post(self, request, pk):
        pago = get_object_or_404(Pago.objects.filter(condominio=request.condominio), pk=pk)
        motivo = (request.data.get("motivo") or "").strip()
        try:
            pago = reversar_pago(pago.id, request.user, motivo=motivo)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(PagoSerializer(pago).data)


class PagoLoteCreateView(APIView):
    """Permite reportar 2 o más pagos en una sola operación (multi-inmueble con 1 comprobante o varios pagos)."""

    permission_classes = [IsCondominioMember]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def post(self, request):
        raw_pagos = request.data.get("pagos")
        if isinstance(raw_pagos, str):
            try:
                raw_pagos = json.loads(raw_pagos)
            except json.JSONDecodeError:
                return Response(
                    {"detail": "El campo 'pagos' debe ser un JSON válido."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if not isinstance(raw_pagos, list) or len(raw_pagos) == 0:
            return Response(
                {"detail": "Debes enviar una lista de al menos un pago en 'pagos'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_compartir = request.data.get("compartir_referencia", False)
        if isinstance(raw_compartir, str):
            compartir_referencia = raw_compartir.strip().lower() in ("true", "1", "yes", "si")
        else:
            compartir_referencia = bool(raw_compartir)

        # Validar cada ítem con PagoCreateSerializer
        validados = []
        inmuebles_map: dict[str, Inmueble] = {}
        for idx, entry in enumerate(raw_pagos, start=1):
            ser = PagoCreateSerializer(data=entry)
            if not ser.is_valid():
                return Response(
                    {"detail": f"Error en el pago #{idx}: {ser.errors}"},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            v = ser.validated_data
            inm_key = str(v["inmueble"])
            if inm_key not in inmuebles_map:
                inm = get_object_or_404(
                    Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"]
                )
                if request.rol not in ADMIN_ROLES and request.user.id not in (
                    inm.propietario_id,
                    inm.inquilino_id,
                ):
                    raise PermissionDenied("Solo puede reportar pagos de sus propios inmuebles.")
                inmuebles_map[inm_key] = inm
            validados.append({**v, "inmueble": inmuebles_map[inm_key]})

        # Cooldown único por lote para residentes (admins no se bloquean)
        cooldown_secs = int(getattr(settings, "PAGO_COOLDOWN_SECONDS", 60))
        cooldown_key = f"pago_lote_cooldown:{request.condominio.id}:{request.user.id}"
        if cooldown_secs > 0 and request.rol not in ADMIN_ROLES:
            expira_en = cache.get(cooldown_key)
            ahora = time.time()
            if expira_en and expira_en > ahora:
                restante = max(1, math.ceil(expira_en - ahora))
                return Response(
                    {
                        "detail": f"Ya reportaste pagos recientemente. Espera {restante} segundos para evitar duplicados.",
                        "retry_after": restante,
                    },
                    status=status.HTTP_429_TOO_MANY_REQUESTS,
                    headers={"Retry-After": str(restante)},
                )

        # Comprobante compartido opcional
        comprobante_url = None
        archivo = request.FILES.get("comprobante")
        if archivo is not None:
            if archivo.size > MAX_IMG_BYTES:
                return Response({"detail": "El comprobante supera 10 MB."}, status=status.HTTP_400_BAD_REQUEST)
            try:
                comprobante_url = _guardar_comprobante(request, archivo)
            except ValidationError:
                raise
            except Exception:
                logger.exception("Error subiendo comprobante de lote de pagos")
                return Response(
                    {"detail": "No se pudo guardar la imagen del comprobante. Intenta de nuevo."},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        try:
            pagos = reportar_pagos_lote(
                condominio=request.condominio,
                usuario=request.user,
                items=validados,
                compartir_referencia=compartir_referencia,
                comprobante_img_url=comprobante_url,
            )
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except IntegrityError:
            return Response(
                {"detail": "Ya existe un pago activo o aprobado con alguna de las referencias indicadas."},
                status=status.HTTP_409_CONFLICT,
            )

        if cooldown_secs > 0 and request.rol not in ADMIN_ROLES:
            cache.set(cooldown_key, time.time() + cooldown_secs, timeout=cooldown_secs)

        lote_id = str(pagos[0].lote_id) if pagos and pagos[0].lote_id else None
        resp = Response(
            {
                "creados": len(pagos),
                "lote_id": lote_id,
                "pagos": PagoSerializer(pagos, many=True).data,
            },
            status=status.HTTP_201_CREATED,
        )
        if cooldown_secs > 0 and request.rol not in ADMIN_ROLES:
            resp["X-Pago-Cooldown"] = str(cooldown_secs)
        return resp


class PagoDirectoCreateView(APIView):
    """Registra y aprueba un pago en un solo paso por administración (sin cooldown)."""

    permission_classes = [IsValidador]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def post(self, request):
        ser = PagoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"])
        cuenta_id = (request.data.get("cuenta_id") or "").strip() or None

        comprobante_url = v.get("comprobante_img_url") or None
        archivo = request.FILES.get("comprobante")
        if archivo is not None:
            if archivo.size > MAX_IMG_BYTES:
                return Response({"detail": "El comprobante supera 10 MB."}, status=status.HTTP_400_BAD_REQUEST)
            comprobante_url = _guardar_comprobante(request, archivo)

        try:
            pago = registrar_pago_directo(
                inmueble=inmueble,
                usuario_admin=request.user,
                fecha_pago=v["fecha_pago"],
                metodo=v["metodo"],
                moneda_original=v["moneda_original"],
                monto_original=v["monto_original"],
                referencia=v["referencia"].strip(),
                comprobante_img_url=comprobante_url,
                cuenta_id=cuenta_id,
            )
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        except IntegrityError:
            return Response(
                {"detail": "Ya existe un pago activo o aprobado con esa misma referencia y método de pago."},
                status=status.HTTP_409_CONFLICT,
            )
        return Response(PagoSerializer(pago).data, status=status.HTTP_201_CREATED)


class PreconciliarExtractoView(APIView):
    """Carga un extracto bancario CSV o Excel (.xlsx) y pre-concilia contra pagos pendientes."""

    permission_classes = [IsValidador]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request):
        archivo = request.FILES.get("archivo")
        if archivo is None:
            return Response(
                {"detail": "Adjunta un archivo de extracto bancario (.csv o .xlsx) en el campo 'archivo'."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            resultado = preconciliar_extracto_bancario(condominio=request.condominio, archivo=archivo)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(resultado)


class AprobarPagosLoteView(APIView):
    """Aprueba múltiples pagos pendientes seleccionados (por ejemplo, tras pre-conciliar un extracto)."""

    permission_classes = [IsValidador]

    def post(self, request):
        pago_ids = request.data.get("pago_ids")
        if not isinstance(pago_ids, list) or not pago_ids:
            return Response(
                {"detail": "Indica una lista 'pago_ids' con al menos un pago a aprobar."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if len(pago_ids) > 200:
            return Response(
                {"detail": "Máximo 200 pagos por lote de aprobación."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        cuenta_id = (request.data.get("cuenta_id") or "").strip() or None
        aprobados = []
        errores = []
        for pid in pago_ids:
            pago = Pago.objects.filter(condominio=request.condominio, pk=pid).first()
            if not pago:
                errores.append({"pago_id": str(pid), "detail": "Pago no encontrado en este condominio."})
                continue
            try:
                res = aprobar_pago(pago.id, request.user, cuenta_id=cuenta_id)
                aprobados.append(str(res.id))
            except ServicioError as e:
                errores.append({"pago_id": str(pid), "detail": str(e)})
        return Response(
            {
                "aprobados": len(aprobados),
                "aprobados_ids": aprobados,
                "errores": errores,
            }
        )


urlpatterns = [
    path("pagos/", PagoListCreateView.as_view(), name="pagos-list"),
    path("pagos/lote/", PagoLoteCreateView.as_view(), name="pagos-lote"),
    path("pagos/directo/", PagoDirectoCreateView.as_view(), name="pagos-directo"),
    path("pagos/<uuid:pk>/aprobar/", AprobarPagoView.as_view(), name="pagos-aprobar"),
    path("pagos/<uuid:pk>/rechazar/", RechazarPagoView.as_view(), name="pagos-rechazar"),
    path("pagos/<uuid:pk>/reversar/", ReversarPagoView.as_view(), name="pagos-reversar"),
    path("conciliacion/extracto/", PreconciliarExtractoView.as_view(), name="conciliacion-extracto"),
    path("conciliacion/aprobar-lote/", AprobarPagosLoteView.as_view(), name="conciliacion-aprobar-lote"),
]
