from datetime import date
from datetime import timedelta
from decimal import Decimal
import uuid

from django.core.files.storage import default_storage
from django.db import IntegrityError, transaction
from django.db.models import Count, DecimalField, IntegerField, OuterRef, Q, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from django.urls import path
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.condominios.models import CuentaBancariaCondominio, GrupoInmueble, Inmueble
from apps.core.models import ConfiguracionCorreo, HistorialNotificacion, PoliticaCobranza
from apps.core.money import ServicioError, q2
from apps.core.pagination import paginar_queryset
from apps.core.uploads import refrescar_url_archivo, validar_y_guardar_archivo
from apps.core.notificaciones import (
    ejecutar_cobranza_condominio,
    enviar_correo_prueba,
    obtener_configuracion_correo,
    obtener_politica_cobranza,
)
from apps.pagos.models import Pago
from apps.usuarios.models import Rol
from apps.usuarios.permissions import IsCondominioMember

from .bcv import BCVCooldownError, sincronizar_tasas_bcv
from .convenios_presupuesto import (
    cambiar_estado_convenio,
    crear_convenio_pago,
    guardar_presupuesto_linea,
    obtener_comparativo_presupuesto,
    registrar_abono_convenio,
)
from .estadisticas import CATALOGO_WIDGETS, calcular_widgets, guardar_layout_usuario, obtener_layout_usuario
from .models import AvisoCobro, ConvenioPago, CuotaConvenio, DetalleAvisoCobro, Gasto, Periodo, PresupuestoAnual, TasaCambio
from .services import (
    anular_gasto,
    aplicar_recargo_mora_condominio,
    cerrar_periodo,
    clonar_gastos_periodo,
    convertir_moneda,
    generar_avisos_periodo,
    obtener_tasa_ves,
)

ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA]
WRITE_ADMIN_ROLES = [Rol.SUPERADMIN, Rol.ADMINISTRADOR]
MAX_FILE_BYTES = 10 * 1024 * 1024


class IsAdminOrJunta(IsCondominioMember):
    roles = ADMIN_ROLES
    message = "Se requiere rol de administración o junta."


class IsAdminWrite(IsCondominioMember):
    roles = WRITE_ADMIN_ROLES
    message = "Solo administradores pueden ejecutar esta acción."


def _tasas_snapshot(fecha=None):
    fecha = fecha or timezone.localdate()
    usd = TasaCambio.objects.filter(moneda="USD", fuente="BCV", fecha__lte=fecha).order_by("-fecha").first()
    eur = TasaCambio.objects.filter(moneda="EUR", fuente="BCV", fecha__lte=fecha).order_by("-fecha").first()
    eur_usd = None
    if usd and eur and usd.tasa_ves > 0:
        eur_usd = f"{(eur.tasa_ves / usd.tasa_ves).quantize(Decimal('0.000001'))}"
    fechas_act = [x.actualizado_en for x in (usd, eur) if x is not None]
    ultima_actualizacion = max(fechas_act).isoformat() if fechas_act else None
    return {
        "fecha_usd": str(usd.fecha) if usd else None,
        "usd_ves": f"{usd.tasa_ves:.4f}" if usd else None,
        "fecha_eur": str(eur.fecha) if eur else None,
        "eur_ves": f"{eur.tasa_ves:.4f}" if eur else None,
        "eur_usd": eur_usd,
        "ultima_actualizacion": ultima_actualizacion,
    }


def _guardar_archivo(request, archivo, carpeta):
    return validar_y_guardar_archivo(request, archivo, carpeta)


# -------------------------------------------------------------- Tasas ------
class TasasHoyView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        return Response(_tasas_snapshot())


class SincronizarTasasView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        try:
            res = sincronizar_tasas_bcv(respetar_cooldown=True)
        except BCVCooldownError as exc:
            return Response(
                {"detail": str(exc), "retry_after": exc.retry_after},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        return Response(res, status=status.HTTP_200_OK)


# ------------------------------------------------------------ Periodos -----
class PeriodoSerializer(serializers.ModelSerializer):
    total_gastos_base = serializers.SerializerMethodField()
    cantidad_gastos = serializers.SerializerMethodField()
    cantidad_avisos = serializers.SerializerMethodField()

    class Meta:
        model = Periodo
        fields = [
            "id",
            "anio",
            "mes",
            "tipo_cuota",
            "titulo",
            "estado",
            "fecha_emision",
            "total_gastos_base",
            "cantidad_gastos",
            "cantidad_avisos",
        ]

    def get_total_gastos_base(self, obj):
        if hasattr(obj, "total_gastos_calc"):
            total = obj.total_gastos_calc or Decimal("0.00")
        else:
            total = obj.gastos.filter(anulado=False).aggregate(s=Sum("monto_base"))["s"] or Decimal("0.00")
        return f"{q2(total):.2f}"

    def get_cantidad_gastos(self, obj):
        if hasattr(obj, "cantidad_gastos_calc"):
            return int(obj.cantidad_gastos_calc or 0)
        return obj.gastos.filter(anulado=False).count()

    def get_cantidad_avisos(self, obj):
        if hasattr(obj, "cantidad_avisos_calc"):
            return int(obj.cantidad_avisos_calc or 0)
        return obj.avisos.exclude(estado=AvisoCobro.Estado.ANULADO).count()


class PeriodoCreateSerializer(serializers.Serializer):
    anio = serializers.IntegerField(min_value=2020, max_value=2100)
    mes = serializers.IntegerField(min_value=1, max_value=12)
    tipo_cuota = serializers.ChoiceField(choices=Periodo.TipoCuota.choices, default=Periodo.TipoCuota.ORDINARIA)
    titulo = serializers.CharField(max_length=120, required=False, allow_blank=True, default="")


class PeriodoListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        total_gastos_sq = (
            Gasto.objects.filter(periodo_id=OuterRef("pk"), anulado=False)
            .values("periodo_id")
            .annotate(s=Sum("monto_base"))
            .values("s")[:1]
        )
        cant_gastos_sq = (
            Gasto.objects.filter(periodo_id=OuterRef("pk"), anulado=False)
            .values("periodo_id")
            .annotate(c=Count("id"))
            .values("c")[:1]
        )
        cant_avisos_sq = (
            AvisoCobro.objects.filter(periodo_id=OuterRef("pk"))
            .exclude(estado=AvisoCobro.Estado.ANULADO)
            .values("periodo_id")
            .annotate(c=Count("id"))
            .values("c")[:1]
        )
        periodos = (
            Periodo.objects.filter(condominio=request.condominio)
            .annotate(
                total_gastos_calc=Coalesce(
                    Subquery(total_gastos_sq, output_field=DecimalField(max_digits=14, decimal_places=2)),
                    Value(Decimal("0.00")),
                    output_field=DecimalField(max_digits=14, decimal_places=2),
                ),
                cantidad_gastos_calc=Coalesce(Subquery(cant_gastos_sq, output_field=IntegerField()), Value(0)),
                cantidad_avisos_calc=Coalesce(Subquery(cant_avisos_sq, output_field=IntegerField()), Value(0)),
            )
            .order_by("-anio", "-mes")
        )
        return Response(PeriodoSerializer(periodos, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden crear periodos.")
        ser = PeriodoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            with transaction.atomic():
                periodo = Periodo.objects.create(
                    condominio=request.condominio,
                    anio=ser.validated_data["anio"],
                    mes=ser.validated_data["mes"],
                    tipo_cuota=ser.validated_data["tipo_cuota"],
                    titulo=(ser.validated_data.get("titulo") or "").strip(),
                )
        except IntegrityError:
            return Response(
                {"detail": "Ya existe un periodo ordinario para ese año y mes en este condominio."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response(PeriodoSerializer(periodo).data, status=status.HTTP_201_CREATED)


class EmitirPeriodoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        periodo = get_object_or_404(Periodo.objects.filter(condominio=request.condominio), pk=pk)
        try:
            avisos = generar_avisos_periodo(periodo.id, request.user)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        periodo.refresh_from_db()
        return Response(
            {
                "periodo": PeriodoSerializer(periodo).data,
                "avisos_creados": len(avisos),
                "total_emitido_base": f"{q2(sum((a.monto_total_base for a in avisos), Decimal('0'))):.2f}",
            },
            status=status.HTTP_200_OK,
        )


class CerrarPeriodoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        periodo = get_object_or_404(Periodo.objects.filter(condominio=request.condominio), pk=pk)
        try:
            res = cerrar_periodo(periodo.id, request.user)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(
            {
                "periodo": PeriodoSerializer(res["periodo"]).data,
                "facturado_base": res["facturado_base"],
                "recaudado_base": res["recaudado_base"],
                "pendiente_base": res["pendiente_base"],
                "avisos_pagados": res["avisos_pagados"],
                "avisos_pendientes": res["avisos_pendientes"],
            },
            status=status.HTTP_200_OK,
        )


class ClonarGastosPeriodoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        periodo = get_object_or_404(Periodo.objects.filter(condominio=request.condominio), pk=pk)
        origen_id = (request.data.get("periodo_origen_id") or "").strip() or None
        try:
            res = clonar_gastos_periodo(periodo.id, request.user, periodo_origen_id=origen_id)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(res, status=status.HTTP_201_CREATED)


# -------------------------------------------------------------- Gastos -----
class GastoSerializer(serializers.ModelSerializer):
    inmueble_label = serializers.SerializerMethodField()
    grupo_objetivo_label = serializers.SerializerMethodField()
    archivo_factura_url = serializers.SerializerMethodField()

    class Meta:
        model = Gasto
        fields = [
            "id",
            "periodo",
            "categoria",
            "descripcion",
            "proveedor",
            "monto_base",
            "tipo_reparto",
            "inmueble",
            "inmueble_label",
            "grupo_objetivo",
            "grupo_objetivo_label",
            "archivo_factura_url",
            "anulado",
            "creado_en",
        ]

    def get_inmueble_label(self, obj) -> str | None:
        return str(obj.inmueble) if obj.inmueble_id else None

    def get_grupo_objetivo_label(self, obj) -> str | None:
        return obj.grupo_objetivo.ruta_completa if obj.grupo_objetivo_id else None

    def get_archivo_factura_url(self, obj) -> str | None:
        return refrescar_url_archivo(obj.archivo_factura_url)


class GastoCreateSerializer(serializers.Serializer):
    periodo = serializers.UUIDField()
    categoria = serializers.CharField(max_length=80)
    descripcion = serializers.CharField(required=False, allow_blank=True, default="")
    proveedor = serializers.CharField(max_length=150, required=False, allow_blank=True, default="")
    monto_base = serializers.DecimalField(max_digits=12, decimal_places=2, min_value=Decimal("0.01"))
    tipo_reparto = serializers.ChoiceField(choices=Gasto.Reparto.choices)
    inmueble = serializers.UUIDField(required=False, allow_null=True)
    grupo_objetivo = serializers.UUIDField(required=False, allow_null=True)
    cuenta_id = serializers.UUIDField(required=False, allow_null=True)
    archivo_factura_url = serializers.URLField(required=False, allow_blank=True, allow_null=True)


class GastoListCreateView(APIView):
    permission_classes = [IsAdminOrJunta]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        qs = (
            Gasto.objects.filter(condominio=request.condominio)
            .select_related("inmueble", "grupo_objetivo__padre", "periodo")
            .order_by("-creado_en")
        )
        periodo_id = request.query_params.get("periodo")
        if periodo_id:
            qs = qs.filter(periodo_id=periodo_id)
        return Response(GastoSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden registrar gastos.")
        data = request.data.copy()
        if data.get("inmueble") == "":
            data["inmueble"] = None
        if data.get("grupo_objetivo") == "":
            data["grupo_objetivo"] = None
        if data.get("cuenta_id") == "":
            data["cuenta_id"] = None
        ser = GastoCreateSerializer(data=data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data

        periodo = get_object_or_404(Periodo.objects.filter(condominio=request.condominio), pk=v["periodo"])
        if periodo.estado != Periodo.Estado.BORRADOR:
            return Response(
                {"detail": "Solo se pueden agregar gastos a un periodo en borrador."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        inmueble = None
        grupo_objetivo = None
        if v["tipo_reparto"] == Gasto.Reparto.INDIVIDUAL:
            if not v.get("inmueble"):
                return Response({"detail": "Un gasto individual requiere seleccionar un inmueble."}, status=400)
            inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"])
        elif v.get("grupo_objetivo"):
            grupo_objetivo = get_object_or_404(
                GrupoInmueble.objects.filter(condominio=request.condominio), pk=v["grupo_objetivo"]
            )

        factura_url = v.get("archivo_factura_url") or None
        archivo = request.FILES.get("archivo_factura")
        if archivo is not None:
            if archivo.size > MAX_FILE_BYTES:
                return Response({"detail": "El archivo de factura supera 10 MB."}, status=400)
            factura_url = _guardar_archivo(request, archivo, "facturas")

        cuenta_obj = None
        if v.get("cuenta_id"):
            from apps.condominios.models import CuentaBancariaCondominio

            cuenta_obj = get_object_or_404(
                CuentaBancariaCondominio.objects.filter(condominio=request.condominio),
                pk=v["cuenta_id"],
            )

        with transaction.atomic():
            gasto = Gasto.objects.create(
                condominio=request.condominio,
                periodo=periodo,
                categoria=v["categoria"].strip(),
                descripcion=v["descripcion"].strip(),
                proveedor=v["proveedor"].strip(),
                monto_base=v["monto_base"],
                tipo_reparto=v["tipo_reparto"],
                inmueble=inmueble,
                grupo_objetivo=grupo_objetivo,
                archivo_factura_url=factura_url,
            )
            if cuenta_obj is not None:
                from apps.finanzas.models import MovimientoCuenta

                MovimientoCuenta.objects.create(
                    condominio=request.condominio,
                    cuenta=cuenta_obj,
                    tipo=MovimientoCuenta.Tipo.EGRESO,
                    moneda_original=request.condominio.moneda_base,
                    monto_original=gasto.monto_base,
                    tasa_aplicada=Decimal("1.000000"),
                    monto_equivalente_base=gasto.monto_base,
                    fecha=timezone.localdate(),
                    concepto=f"Gasto: {gasto.categoria}" + (f" ({gasto.proveedor})" if gasto.proveedor else ""),
                    gasto=gasto,
                    registrado_por=request.user,
                )
        return Response(GastoSerializer(gasto).data, status=status.HTTP_201_CREATED)


class AnularGastoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        gasto = get_object_or_404(Gasto.objects.filter(condominio=request.condominio), pk=pk)
        motivo = (request.data.get("motivo") or "").strip()
        try:
            gasto = anular_gasto(gasto.id, request.user, motivo=motivo)
        except ServicioError as e:
            return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(GastoSerializer(gasto).data)


# -------------------------------------------------------------- Avisos -----
class DetalleAvisoSerializer(serializers.ModelSerializer):
    class Meta:
        model = DetalleAvisoCobro
        fields = ["id", "concepto", "monto_correspondiente_base"]


class AvisoCobroSerializer(serializers.ModelSerializer):
    inmueble_label = serializers.CharField(source="inmueble.__str__", read_only=True)
    periodo_label = serializers.SerializerMethodField()
    saldo_pendiente_base = serializers.SerializerMethodField()
    detalles = DetalleAvisoSerializer(many=True, read_only=True)

    class Meta:
        model = AvisoCobro
        fields = [
            "id",
            "inmueble",
            "inmueble_label",
            "periodo",
            "periodo_label",
            "numero_recibo",
            "monto_total_base",
            "monto_pagado_base",
            "saldo_pendiente_base",
            "estado",
            "fecha_vencimiento",
            "detalles",
        ]

    def get_periodo_label(self, obj):
        return f"{obj.periodo.mes:02d}/{obj.periodo.anio}"

    def get_saldo_pendiente_base(self, obj):
        if obj.estado == AvisoCobro.Estado.ANULADO:
            return "0.00"
        return f"{q2(obj.monto_total_base - obj.monto_pagado_base):.2f}"


class AvisoListView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = (
            AvisoCobro.objects.filter(condominio=request.condominio)
            .select_related("inmueble", "periodo")
            .prefetch_related("detalles")
            .order_by("-periodo__anio", "-periodo__mes", "inmueble__torre_o_zona", "inmueble__identificador")
        )
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(Q(inmueble__propietario=request.user) | Q(inmueble__inquilino=request.user))
        periodo_id = request.query_params.get("periodo")
        if periodo_id:
            qs = qs.filter(periodo_id=periodo_id)
        inmueble_id = request.query_params.get("inmueble")
        if inmueble_id:
            qs = qs.filter(inmueble_id=inmueble_id)
        return paginar_queryset(request, qs, AvisoCobroSerializer)


# ----------------------------------------------------------- Dashboard -----
class DashboardAdminView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        condo = request.condominio
        hoy = timezone.localdate()

        avisos_activos = AvisoCobro.objects.filter(condominio=condo).exclude(estado=AvisoCobro.Estado.ANULADO)
        totales = avisos_activos.aggregate(
            facturado=Sum("monto_total_base"),
            pagado=Sum("monto_pagado_base"),
        )
        facturado_total = q2(totales["facturado"] or Decimal("0"))
        pagado_total = q2(totales["pagado"] or Decimal("0"))
        deuda_inicial_total = q2(
            Inmueble.objects.filter(condominio=condo).aggregate(s=Sum("deuda_inicial_base"))["s"] or Decimal("0")
        )
        deuda_total = q2((facturado_total - pagado_total) + deuda_inicial_total)
        base_denominador = q2(facturado_total + deuda_inicial_total)
        morosidad_pct = (
            q2((deuda_total / base_denominador) * Decimal("100")) if base_denominador > 0 else Decimal("0.00")
        )

        recaudacion_mes = q2(
            Pago.objects.filter(
                condominio=condo,
                estado=Pago.Estado.APROBADO,
                fecha_pago__year=hoy.year,
                fecha_pago__month=hoy.month,
            ).aggregate(s=Sum("monto_equivalente_base"))["s"]
            or Decimal("0")
        )
        pagos_por_validar = Pago.objects.filter(condominio=condo, estado=Pago.Estado.POR_VALIDAR).count()

        total_inmuebles = Inmueble.objects.filter(condominio=condo).count()
        con_deuda_ids = set(
            avisos_activos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL]).values_list(
                "inmueble_id", flat=True
            )
        )
        manuales_ids = set(
            Inmueble.objects.filter(condominio=condo, deuda_inicial_base__gt=0).values_list("id", flat=True)
        )
        morosos_ids = con_deuda_ids | manuales_ids
        inmuebles_morosos = len(morosos_ids)
        inmuebles_solventes = max(total_inmuebles - inmuebles_morosos, 0)

        # Correos y notificaciones pendientes de atención para el Dashboard
        from apps.comunidad.models import Sugerencia
        from apps.usuarios.models import SolicitudAccesoResidente

        politica_cob = obtener_politica_cobranza(condo)
        ventana_dias = max(int(politica_cob.frecuencia_recordatorio_dias or 7), 1)
        notificados_recientes = set(
            HistorialNotificacion.objects.filter(
                condominio=condo,
                inmueble_id__in=morosos_ids,
                tipo=HistorialNotificacion.Tipo.MOROSIDAD,
                estado=HistorialNotificacion.Estado.ENVIADO,
                creado_en__gte=timezone.now() - timedelta(days=ventana_dias),
            ).values_list("inmueble_id", flat=True)
        )
        morosos_sin_notificar = len(morosos_ids - notificados_recientes)
        correos_fallidos = HistorialNotificacion.objects.filter(
            condominio=condo,
            estado=HistorialNotificacion.Estado.FALLIDO,
            creado_en__gte=timezone.now() - timedelta(days=30),
        ).count()
        sugerencias_abiertas = Sugerencia.objects.filter(
            condominio=condo, estado=Sugerencia.Estado.ABIERTA
        ).count()
        solicitudes_residentes = SolicitudAccesoResidente.objects.filter(
            condominio=condo, estado=SolicitudAccesoResidente.Estado.PENDIENTE
        ).count()
        correos_pendientes = {
            "morosos_sin_notificar": morosos_sin_notificar,
            "correos_fallidos": correos_fallidos,
            "sugerencias_abiertas": sugerencias_abiertas,
            "solicitudes_residentes": solicitudes_residentes,
            "total": morosos_sin_notificar + correos_fallidos + sugerencias_abiertas + solicitudes_residentes,
        }

        # Serie mensual de últimos 6 periodos emitidos/cerrados en 1 sola consulta SQL
        periodos = list(
            Periodo.objects.filter(condominio=condo)
            .exclude(estado=Periodo.Estado.BORRADOR)
            .order_by("-anio", "-mes")[:6]
        )
        periodos.reverse()
        periodo_ids = [p.id for p in periodos]
        aggs_por_periodo = {
            row["periodo_id"]: row
            for row in AvisoCobro.objects.filter(periodo_id__in=periodo_ids)
            .exclude(estado=AvisoCobro.Estado.ANULADO)
            .values("periodo_id")
            .annotate(facturado=Sum("monto_total_base"), recaudado=Sum("monto_pagado_base"))
        }
        serie_mensual = []
        for p in periodos:
            agg = aggs_por_periodo.get(p.id, {})
            f = q2(agg.get("facturado") or Decimal("0"))
            r = q2(agg.get("recaudado") or Decimal("0"))
            serie_mensual.append(
                {
                    "periodo": f"{p.mes:02d}/{p.anio}",
                    "facturado_base": f"{f:.2f}",
                    "recaudado_base": f"{r:.2f}",
                    "pendiente_base": f"{q2(f - r):.2f}",
                }
            )

        return Response(
            {
                "moneda_base": condo.moneda_base,
                "tasas": _tasas_snapshot(hoy),
                "recaudacion_mes_base": f"{recaudacion_mes:.2f}",
                "facturado_total_base": f"{facturado_total:.2f}",
                "deuda_total_base": f"{deuda_total:.2f}",
                "porcentaje_morosidad": f"{morosidad_pct:.2f}",
                "pagos_por_validar": pagos_por_validar,
                "total_inmuebles": total_inmuebles,
                "inmuebles_solventes": inmuebles_solventes,
                "inmuebles_morosos": inmuebles_morosos,
                "correos_pendientes": correos_pendientes,
                "serie_mensual": serie_mensual,
            }
        )


# --------------------------------------------------- Portal Residente ------
class ResidenteResumenView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        condo = request.condominio
        hoy = timezone.localdate()
        inmuebles = list(
            Inmueble.objects.filter(condominio=condo)
            .filter(Q(propietario=request.user) | Q(inquilino=request.user))
            .order_by("torre_o_zona", "identificador")
        )
        inmueble_ids = [i.id for i in inmuebles]

        avisos = list(
            AvisoCobro.objects.filter(condominio=condo, inmueble_id__in=inmueble_ids)
            .exclude(estado=AvisoCobro.Estado.ANULADO)
            .select_related("inmueble", "periodo")
            .prefetch_related("detalles")
            .order_by("-periodo__anio", "-periodo__mes")
        )

        deuda_por_inmueble = {i.id: q2(i.deuda_inicial_base or Decimal("0.00")) for i in inmuebles}
        for a in avisos:
            if a.estado in (AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL):
                deuda_por_inmueble[a.inmueble_id] = q2(
                    deuda_por_inmueble[a.inmueble_id] + (a.monto_total_base - a.monto_pagado_base)
                )

        deuda_total = q2(sum(deuda_por_inmueble.values(), Decimal("0.00")))
        saldo_a_favor_total = q2(sum((i.saldo_a_favor_base for i in inmuebles), Decimal("0.00")))

        cuentas_activas = CuentaBancariaCondominio.objects.filter(condominio=condo, activa=True).order_by(
            "banco_o_plataforma"
        )

        base = condo.moneda_base
        otra = "EUR" if base == "USD" else "USD"
        equivalentes = None
        try:
            equivalentes = {
                "ves": f"{convertir_moneda(deuda_total, base, 'VES', hoy):.2f}",
                "otra": f"{convertir_moneda(deuda_total, base, otra, hoy):.2f}",
                "otra_moneda": otra,
                "tasa_base_ves": f"{obtener_tasa_ves(base, hoy):.4f}",
                "tasa_otra_ves": f"{obtener_tasa_ves(otra, hoy):.4f}",
            }
        except ServicioError:
            equivalentes = None

        pagos = list(
            Pago.objects.filter(condominio=condo, inmueble_id__in=inmueble_ids)
            .select_related("inmueble")
            .order_by("-fecha_pago", "-creado_en")
        )

        politica_cob = obtener_politica_cobranza(condo)

        return Response(
            {
                "moneda_base": base,
                "deuda_total_base": f"{deuda_total:.2f}",
                "saldo_a_favor_total_base": f"{saldo_a_favor_total:.2f}",
                "equivalentes": equivalentes,
                "tasas": _tasas_snapshot(hoy),
                "politica_pronto_pago": {
                    "descuento_pronto_pago_pct": f"{politica_cob.descuento_pronto_pago_pct:.2f}",
                    "dias_pronto_pago": politica_cob.dias_pronto_pago,
                    "tasa_mora_mensual_pct": f"{politica_cob.tasa_mora_mensual_pct:.2f}",
                },
                "inmuebles": [
                    {
                        "id": str(i.id),
                        "torre_o_zona": i.torre_o_zona,
                        "identificador": i.identificador,
                        "label": str(i),
                        "alicuota": f"{i.alicuota}",
                        "saldo_a_favor_base": f"{q2(i.saldo_a_favor_base):.2f}",
                        "deuda_base": f"{q2(deuda_por_inmueble[i.id]):.2f}",
                        "solvente": deuda_por_inmueble[i.id] <= 0,
                    }
                    for i in inmuebles
                ],
                "cuentas_bancarias": [
                    {
                        "id": str(c.id),
                        "banco_o_plataforma": c.banco_o_plataforma,
                        "tipo": c.tipo,
                        "titular": c.titular,
                        "titular_documento": c.titular_documento,
                        "numero_o_dato": c.numero_o_dato,
                    }
                    for c in cuentas_activas
                ],
                "avisos": AvisoCobroSerializer(avisos, many=True).data,
                "pagos": [
                    {
                        "id": str(p.id),
                        "inmueble": str(p.inmueble_id),
                        "inmueble_label": str(p.inmueble),
                        "fecha_pago": str(p.fecha_pago),
                        "metodo": p.metodo,
                        "referencia": p.referencia,
                        "moneda_original": p.moneda_original,
                        "monto_original": f"{p.monto_original:.2f}",
                        "tasa_aplicada": f"{p.tasa_aplicada}",
                        "monto_equivalente_base": f"{p.monto_equivalente_base:.2f}",
                        "comprobante_img_url": p.comprobante_img_url,
                        "estado": p.estado,
                        "motivo_rechazo": p.motivo_rechazo,
                    }
                    for p in pagos
                ],
            }
        )


# -------------------------------------------------- Estadísticas Modulares --
class EstadisticasWidgetsView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        layout = obtener_layout_usuario(request.user, request.condominio)
        raw_ids = (request.query_params.get("widgets") or "").strip()
        if raw_ids:
            solicitados = {w.strip() for w in raw_ids.split(",") if w.strip()}
        else:
            solicitados = {item["id"] for item in layout if item.get("visible", True)}
        return Response(
            {
                "moneda_base": request.condominio.moneda_base,
                "catalogo": CATALOGO_WIDGETS,
                "layout": layout,
                "widgets": calcular_widgets(request.condominio, solicitados),
            }
        )


class PreferenciasDashboardView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        return Response({"layout": obtener_layout_usuario(request.user, request.condominio)})

    def put(self, request):
        layout = request.data.get("layout")
        if not isinstance(layout, list):
            return Response({"detail": "Se esperaba una lista en el campo 'layout'."}, status=400)
        guardado = guardar_layout_usuario(request.user, request.condominio, layout)
        return Response({"layout": guardado})


# ---------------------------------------------- Cobranza a Morosos + PDF ----
class PoliticaCobranzaSerializer(serializers.ModelSerializer):
    class Meta:
        model = PoliticaCobranza
        fields = [
            "activo",
            "dias_previos_recordatorio",
            "dias_gracia_morosidad",
            "frecuencia_recordatorio_dias",
            "adjuntar_pdf_aviso",
            "mensaje_personalizado",
            "tasa_mora_mensual_pct",
            "descuento_pronto_pago_pct",
            "dias_pronto_pago",
        ]


class HistorialNotificacionSerializer(serializers.ModelSerializer):
    inmueble_label = serializers.SerializerMethodField()

    class Meta:
        model = HistorialNotificacion
        fields = [
            "id",
            "inmueble",
            "inmueble_label",
            "tipo",
            "destinatario_email",
            "adjunto_pdf",
            "estado",
            "detalle_error",
            "creado_en",
        ]

    def get_inmueble_label(self, obj) -> str | None:
        return str(obj.inmueble) if obj.inmueble_id else None


class PoliticaCobranzaView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        politica = obtener_politica_cobranza(request.condominio)
        return Response(PoliticaCobranzaSerializer(politica).data)

    def put(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden modificar la política de cobranza.")
        politica = obtener_politica_cobranza(request.condominio)
        ser = PoliticaCobranzaSerializer(politica, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class HistorialNotificacionView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        qs = (
            HistorialNotificacion.objects.filter(condominio=request.condominio)
            .select_related("inmueble")
            .order_by("-creado_en")[:60]
        )
        return Response(HistorialNotificacionSerializer(qs, many=True).data)


class NotificarMorososView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        inmueble_id = request.data.get("inmueble_id")
        inmueble_ids = [str(inmueble_id)] if inmueble_id else None
        forzar = bool(request.data.get("forzar", True))
        resumen = ejecutar_cobranza_condominio(
            request.condominio,
            inmueble_ids=inmueble_ids,
            forzar=forzar,
        )
        return Response(resumen, status=status.HTTP_200_OK)


class ReintentarCorreosFallidosView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        from apps.core.notificaciones import notificar_aviso_emitido

        desde = timezone.now() - timedelta(days=30)
        fallidos = list(
            HistorialNotificacion.objects.filter(
                condominio=request.condominio,
                estado=HistorialNotificacion.Estado.FALLIDO,
                creado_en__gte=desde,
            )
            .select_related("inmueble", "aviso_cobro__condominio", "aviso_cobro__periodo", "aviso_cobro__inmueble__propietario", "aviso_cobro__inmueble__inquilino")
            .order_by("-creado_en")[:100]
        )
        if not fallidos:
            return Response({"reintentados": 0, "enviados": 0, "errores": 0})

        morosos_ids: set[str] = set()
        avisos_reintentados: set[str] = set()
        enviados = 0
        errores = 0
        reintentados = 0

        for h in fallidos:
            if h.tipo == HistorialNotificacion.Tipo.MOROSIDAD and h.inmueble_id:
                morosos_ids.add(str(h.inmueble_id))
            elif h.tipo == HistorialNotificacion.Tipo.AVISO_EMITIDO and h.aviso_cobro_id:
                aid = str(h.aviso_cobro_id)
                if aid in avisos_reintentados:
                    continue
                avisos_reintentados.add(aid)
                reintentados += 1
                try:
                    enviados += notificar_aviso_emitido(h.aviso_cobro, forzar=True)
                except Exception:
                    errores += 1

        if morosos_ids:
            res_m = ejecutar_cobranza_condominio(
                request.condominio,
                inmueble_ids=list(morosos_ids),
                forzar=True,
            )
            reintentados += len(morosos_ids)
            enviados += int(res_m.get("enviados", 0))
            errores += int(res_m.get("errores", 0))

        return Response(
            {"reintentados": reintentados, "enviados": enviados, "errores": errores},
            status=status.HTTP_200_OK,
        )


class AplicarMoraView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        res = aplicar_recargo_mora_condominio(request.condominio, request.user)
        return Response(res, status=status.HTTP_200_OK)


class ConfiguracionCorreoSerializer(serializers.ModelSerializer):
    tiene_api_key = serializers.SerializerMethodField()
    tiene_smtp_password = serializers.SerializerMethodField()

    class Meta:
        model = ConfiguracionCorreo
        fields = [
            "id",
            "proveedor",
            "nombre_remitente",
            "correo_respuesta",
            "remitente_personalizado",
            "smtp_host",
            "smtp_port",
            "smtp_user",
            "smtp_use_tls",
            "enviar_aviso_al_emitir",
            "enviar_recibo_al_aprobar",
            "notificar_pago_rechazado",
            "adjuntar_pdf",
            "tiene_api_key",
            "tiene_smtp_password",
        ]

    def get_tiene_api_key(self, obj) -> bool:
        return bool((obj.api_key_cifrada or "").strip())

    def get_tiene_smtp_password(self, obj) -> bool:
        return bool((obj.smtp_password_cifrada or "").strip())


class ConfiguracionCorreoView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        cfg = obtener_configuracion_correo(request.condominio)
        return Response(ConfiguracionCorreoSerializer(cfg).data)

    def put(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            return Response(
                {"detail": "Solo administradores pueden modificar la configuración de correo."},
                status=status.HTTP_403_FORBIDDEN,
            )
        cfg = obtener_configuracion_correo(request.condominio)
        ser = ConfiguracionCorreoSerializer(cfg, data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()

        # Credenciales sensibles: solo actualizar si el admin envió un valor nuevo no vacío
        updated_secrets = []
        if "api_key" in request.data and str(request.data.get("api_key") or "").strip():
            cfg.api_key_cifrada = str(request.data["api_key"]).strip()
            updated_secrets.append("api_key_cifrada")
        if "smtp_password" in request.data and str(request.data.get("smtp_password") or "").strip():
            cfg.smtp_password_cifrada = str(request.data["smtp_password"]).strip()
            updated_secrets.append("smtp_password_cifrada")
        if updated_secrets:
            cfg.save(update_fields=[*updated_secrets, "actualizado_en"])

        return Response(ConfiguracionCorreoSerializer(cfg).data)


class ProbarCorreoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request):
        destino = (request.data.get("email_destino") or request.user.email or "").strip()
        if not destino:
            return Response({"detail": "Indica un correo electrónico de destino."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            enviados = enviar_correo_prueba(request.condominio, destino)
        except ValueError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        except Exception:
            return Response(
                {"detail": "No se pudo entregar el correo de prueba. Verifica credenciales, puerto y remitente."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return Response({"detail": f"Correo de prueba enviado a {destino}.", "enviados": enviados})


class CuotaConvenioSerializer(serializers.ModelSerializer):
    class Meta:
        model = CuotaConvenio
        fields = [
            "id",
            "numero",
            "fecha_vencimiento",
            "monto_base",
            "monto_pagado_base",
            "estado",
            "fecha_pago",
        ]


class ConvenioPagoSerializer(serializers.ModelSerializer):
    inmueble_label = serializers.CharField(source="inmueble.__str__", read_only=True)
    creado_por_email = serializers.EmailField(source="creado_por.email", read_only=True)
    cuotas = CuotaConvenioSerializer(many=True, read_only=True)
    total_pagado_cuotas_base = serializers.SerializerMethodField()

    class Meta:
        model = ConvenioPago
        fields = [
            "id",
            "inmueble",
            "inmueble_label",
            "deuda_acordada_base",
            "monto_inicial_base",
            "num_cuotas",
            "frecuencia_dias",
            "fecha_inicio",
            "estado",
            "observaciones",
            "creado_por_email",
            "total_pagado_cuotas_base",
            "cuotas",
            "creado_en",
        ]

    def get_total_pagado_cuotas_base(self, obj) -> str:
        total = sum((c.monto_pagado_base for c in obj.cuotas.all()), Decimal("0.00"))
        return f"{q2(total):.2f}"


class ConvenioPagoCreateSerializer(serializers.Serializer):
    inmueble = serializers.UUIDField()
    num_cuotas = serializers.IntegerField(min_value=1, max_value=60)
    frecuencia_dias = serializers.IntegerField(min_value=7, max_value=90, default=30)
    fecha_inicio = serializers.DateField(required=False, allow_null=True)
    deuda_acordada_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, allow_null=True
    )
    monto_inicial_base = serializers.DecimalField(
        max_digits=12, decimal_places=2, required=False, default=Decimal("0.00")
    )
    observaciones = serializers.CharField(required=False, allow_blank=True, default="")


class ConvenioPagoListCreateView(APIView):
    permission_classes = [IsCondominioMember]

    def get(self, request):
        qs = (
            ConvenioPago.objects.filter(condominio=request.condominio)
            .select_related("inmueble", "creado_por")
            .prefetch_related("cuotas")
            .order_by("-creado_en")
        )
        if request.rol not in ADMIN_ROLES:
            qs = qs.filter(Q(inmueble__propietario=request.user) | Q(inmueble__inquilino=request.user))
        estado = (request.query_params.get("estado") or "").strip()
        if estado:
            qs = qs.filter(estado=estado)
        inmueble_id = (request.query_params.get("inmueble") or "").strip()
        if inmueble_id:
            qs = qs.filter(inmueble_id=inmueble_id)
        return Response(ConvenioPagoSerializer(qs, many=True).data)

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden crear convenios de pago.")
        ser = ConvenioPagoCreateSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        v = ser.validated_data
        inmueble = get_object_or_404(Inmueble.objects.filter(condominio=request.condominio), pk=v["inmueble"])
        try:
            convenio = crear_convenio_pago(
                inmueble=inmueble,
                usuario=request.user,
                num_cuotas=v["num_cuotas"],
                fecha_inicio=v.get("fecha_inicio"),
                deuda_acordada_base=v.get("deuda_acordada_base"),
                monto_inicial_base=v.get("monto_inicial_base", Decimal("0.00")),
                frecuencia_dias=v["frecuencia_dias"],
                observaciones=v.get("observaciones", ""),
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        convenio = (
            ConvenioPago.objects.select_related("inmueble", "creado_por")
            .prefetch_related("cuotas")
            .get(pk=convenio.pk)
        )
        return Response(ConvenioPagoSerializer(convenio).data, status=status.HTTP_201_CREATED)


class ConvenioPagoAbonarView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        convenio = get_object_or_404(ConvenioPago.objects.filter(condominio=request.condominio), pk=pk)
        try:
            monto = Decimal(str(request.data.get("monto_base", "0")))
        except Exception:
            return Response({"detail": "Monto inválido."}, status=status.HTTP_400_BAD_REQUEST)
        fecha_raw = request.data.get("fecha_pago")
        fecha = date.fromisoformat(fecha_raw) if fecha_raw else None
        metodo = (request.data.get("metodo") or "").strip() or None
        referencia = (request.data.get("referencia") or "").strip()
        cuenta_id = (request.data.get("cuenta_id") or "").strip() or None
        registrar_pago_contable = bool(request.data.get("registrar_pago_contable", bool(metodo)))
        try:
            res = registrar_abono_convenio(
                convenio=convenio,
                usuario=request.user,
                monto_base=monto,
                fecha_pago=fecha,
                metodo=metodo,
                referencia=referencia,
                cuenta_id=cuenta_id,
                registrar_pago_contable=registrar_pago_contable,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        conv_refreshed = (
            ConvenioPago.objects.select_related("inmueble", "creado_por")
            .prefetch_related("cuotas")
            .get(pk=convenio.pk)
        )
        return Response(
            {
                "convenio": ConvenioPagoSerializer(conv_refreshed).data,
                "cuotas_afectadas": res["cuotas_afectadas"],
                "pago_id": res["pago_id"],
                "excedente_no_aplicado_base": res["excedente_no_aplicado_base"],
            }
        )


class ConvenioPagoEstadoView(APIView):
    permission_classes = [IsAdminWrite]

    def post(self, request, pk):
        convenio = get_object_or_404(ConvenioPago.objects.filter(condominio=request.condominio), pk=pk)
        nuevo_estado = (request.data.get("estado") or "").strip()
        motivo = (request.data.get("motivo") or "").strip()
        try:
            cambiar_estado_convenio(convenio=convenio, nuevo_estado=nuevo_estado, usuario=request.user, motivo=motivo)
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        conv_refreshed = (
            ConvenioPago.objects.select_related("inmueble", "creado_por")
            .prefetch_related("cuotas")
            .get(pk=convenio.pk)
        )
        return Response(ConvenioPagoSerializer(conv_refreshed).data)


class PresupuestoAnualView(APIView):
    permission_classes = [IsAdminOrJunta]

    def get(self, request):
        try:
            anio = int(request.query_params.get("anio") or timezone.localdate().year)
        except ValueError:
            return Response({"detail": "Año inválido."}, status=status.HTTP_400_BAD_REQUEST)
        return Response(obtener_comparativo_presupuesto(request.condominio, anio))

    def post(self, request):
        if request.rol not in WRITE_ADMIN_ROLES:
            raise PermissionDenied("Solo administradores pueden configurar el presupuesto anual.")
        try:
            anio = int(request.data.get("anio") or timezone.localdate().year)
            monto = Decimal(str(request.data.get("monto_presupuestado_base", "0")))
        except Exception:
            return Response({"detail": "Año o monto presupuestado inválido."}, status=status.HTTP_400_BAD_REQUEST)
        categoria = (request.data.get("categoria") or "").strip()
        notas = (request.data.get("notas") or "").strip()
        try:
            guardar_presupuesto_linea(
                condominio=request.condominio,
                usuario=request.user,
                anio=anio,
                categoria=categoria,
                monto_presupuestado_base=monto,
                notas=notas,
            )
        except ServicioError as exc:
            return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(obtener_comparativo_presupuesto(request.condominio, anio), status=status.HTTP_201_CREATED)


urlpatterns = [
    path("tasas/hoy/", TasasHoyView.as_view(), name="tasas-hoy"),
    path("tasas/sincronizar/", SincronizarTasasView.as_view(), name="tasas-sincronizar"),
    path("correo/configuracion/", ConfiguracionCorreoView.as_view(), name="correo-configuracion"),
    path("correo/probar/", ProbarCorreoView.as_view(), name="correo-probar"),
    path("periodos/", PeriodoListCreateView.as_view(), name="periodos-list"),
    path("periodos/<uuid:pk>/emitir/", EmitirPeriodoView.as_view(), name="periodos-emitir"),
    path("periodos/<uuid:pk>/cerrar/", CerrarPeriodoView.as_view(), name="periodos-cerrar"),
    path("periodos/<uuid:pk>/clonar-gastos/", ClonarGastosPeriodoView.as_view(), name="periodos-clonar-gastos"),
    path("gastos/", GastoListCreateView.as_view(), name="gastos-list"),
    path("gastos/<uuid:pk>/anular/", AnularGastoView.as_view(), name="gastos-anular"),
    path("avisos/", AvisoListView.as_view(), name="avisos-list"),
    path("convenios/", ConvenioPagoListCreateView.as_view(), name="convenios-list"),
    path("convenios/<uuid:pk>/abonar/", ConvenioPagoAbonarView.as_view(), name="convenios-abonar"),
    path("convenios/<uuid:pk>/estado/", ConvenioPagoEstadoView.as_view(), name="convenios-estado"),
    path("presupuesto/", PresupuestoAnualView.as_view(), name="presupuesto-anual"),
    path("dashboard/", DashboardAdminView.as_view(), name="dashboard-admin"),
    path("estadisticas/widgets/", EstadisticasWidgetsView.as_view(), name="estadisticas-widgets"),
    path("estadisticas/preferencias/", PreferenciasDashboardView.as_view(), name="estadisticas-preferencias"),
    path("morosidad/politica/", PoliticaCobranzaView.as_view(), name="morosidad-politica"),
    path("morosidad/historial/", HistorialNotificacionView.as_view(), name="morosidad-historial"),
    path("morosidad/notificar/", NotificarMorososView.as_view(), name="morosidad-notificar"),
    path("morosidad/reintentar-fallidos/", ReintentarCorreosFallidosView.as_view(), name="morosidad-reintentar-fallidos"),
    path("morosidad/aplicar-mora/", AplicarMoraView.as_view(), name="morosidad-aplicar-mora"),
    path("residente/resumen/", ResidenteResumenView.as_view(), name="residente-resumen"),
]

