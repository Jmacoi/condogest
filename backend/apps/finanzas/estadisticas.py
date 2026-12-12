from decimal import Decimal

from django.db.models import Count, Q, Sum
from django.utils import timezone

from apps.condominios.models import Inmueble
from apps.core.money import q2
from apps.pagos.models import Pago

from .models import AvisoCobro, DetalleAvisoCobro, Periodo, PreferenciaDashboard, TasaCambio

CATALOGO_WIDGETS = [
    {
        "id": "kpi_tasas_bcv",
        "titulo": "Tasas BCV del Día",
        "descripcion": "Cotización oficial USD/VES, EUR/VES y cruce EUR/USD.",
        "default_size": "sm",
        "default_visible": True,
    },
    {
        "id": "kpi_recaudacion_mes",
        "titulo": "Recaudación del Mes",
        "descripcion": "Ingresos aprobados del mes en curso y pagos por validar.",
        "default_size": "sm",
        "default_visible": True,
    },
    {
        "id": "kpi_morosidad",
        "titulo": "Morosidad Global",
        "descripcion": "Porcentaje de deuda vencida/pendiente y unidades solventes.",
        "default_size": "sm",
        "default_visible": True,
    },
    {
        "id": "kpi_fondo_reserva",
        "titulo": "Fondo de Reserva",
        "descripcion": "Acumulado facturado por concepto de fondo de reserva.",
        "default_size": "sm",
        "default_visible": True,
    },
    {
        "id": "chart_facturado_vs_recaudado",
        "titulo": "Facturado vs. Recaudado",
        "descripcion": "Evolución histórica de los últimos 12 periodos emitidos.",
        "default_size": "lg",
        "default_visible": True,
    },
    {
        "id": "chart_morosidad_por_categoria",
        "titulo": "Morosidad por Categoría y Tipo",
        "descripcion": "Deuda y facturado agrupados por edificio/piso/zona y tipo de unidad.",
        "default_size": "md",
        "default_visible": True,
    },
    {
        "id": "chart_metodos_pago",
        "titulo": "Distribución por Método de Pago",
        "descripcion": "Participación de cada canal (Pago Móvil, Zelle, USDT, EUR, etc.).",
        "default_size": "md",
        "default_visible": True,
    },
    {
        "id": "table_antiguedad_saldos",
        "titulo": "Antigüedad de Saldos (Aging Report)",
        "descripcion": "Clasificación de cuentas por cobrar (Al día, 1–30, 31–60, 61–90 y +90 días) y top morosos.",
        "default_size": "lg",
        "default_visible": True,
    },
]

WIDGET_IDS = {w["id"] for w in CATALOGO_WIDGETS}
VALID_SIZES = {"sm", "md", "lg"}


def default_layout() -> list[dict]:
    return [
        {"id": w["id"], "visible": w["default_visible"], "size": w["default_size"]}
        for w in CATALOGO_WIDGETS
    ]


def normalizar_layout(raw_layout) -> list[dict]:
    """Garantiza que todos los widgets del catálogo existan en el layout sin duplicados."""
    if not isinstance(raw_layout, list):
        return default_layout()
    por_id = {w["id"]: w for w in CATALOGO_WIDGETS}
    resultado = []
    vistos = set()
    for item in raw_layout:
        if not isinstance(item, dict):
            continue
        wid = item.get("id")
        if wid not in por_id or wid in vistos:
            continue
        size = item.get("size") if item.get("size") in VALID_SIZES else por_id[wid]["default_size"]
        visible = bool(item.get("visible", True))
        resultado.append({"id": wid, "visible": visible, "size": size})
        vistos.add(wid)
    for w in CATALOGO_WIDGETS:
        if w["id"] not in vistos:
            resultado.append({"id": w["id"], "visible": w["default_visible"], "size": w["default_size"]})
    return resultado


def obtener_layout_usuario(usuario, condominio) -> list[dict]:
    pref = PreferenciaDashboard.objects.filter(usuario=usuario, condominio=condominio).first()
    if pref is None:
        return default_layout()
    return normalizar_layout(pref.layout_json)


def guardar_layout_usuario(usuario, condominio, raw_layout) -> list[dict]:
    limpio = normalizar_layout(raw_layout)
    PreferenciaDashboard.objects.update_or_create(
        usuario=usuario, condominio=condominio, defaults={"layout_json": limpio}
    )
    return limpio


def _tasas_widget(hoy) -> dict:
    usd = TasaCambio.objects.filter(moneda="USD", fuente="BCV", fecha__lte=hoy).order_by("-fecha").first()
    eur = TasaCambio.objects.filter(moneda="EUR", fuente="BCV", fecha__lte=hoy).order_by("-fecha").first()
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


def _recaudacion_mes_widget(condominio, hoy) -> dict:
    recaudacion = q2(
        Pago.objects.filter(
            condominio=condominio,
            estado=Pago.Estado.APROBADO,
            fecha_pago__year=hoy.year,
            fecha_pago__month=hoy.month,
        ).aggregate(s=Sum("monto_equivalente_base"))["s"]
        or Decimal("0")
    )
    por_validar = Pago.objects.filter(condominio=condominio, estado=Pago.Estado.POR_VALIDAR).count()
    return {
        "recaudacion_mes_base": f"{recaudacion:.2f}",
        "pagos_por_validar": por_validar,
    }


def _morosidad_widget(condominio) -> dict:
    avisos = AvisoCobro.objects.filter(condominio=condominio).exclude(estado=AvisoCobro.Estado.ANULADO)
    agg = avisos.aggregate(facturado=Sum("monto_total_base"), pagado=Sum("monto_pagado_base"))
    facturado = q2(agg["facturado"] or Decimal("0"))
    pagado = q2(agg["pagado"] or Decimal("0"))
    deuda_inicial = q2(
        Inmueble.objects.filter(condominio=condominio).aggregate(s=Sum("deuda_inicial_base"))["s"] or Decimal("0")
    )
    deuda = q2((facturado - pagado) + deuda_inicial)
    denominador = q2(facturado + deuda_inicial)
    pct = q2((deuda / denominador) * Decimal("100")) if denominador > 0 else Decimal("0.00")

    total_inm = Inmueble.objects.filter(condominio=condominio).count()
    con_aviso_ids = set(
        avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL]).values_list(
            "inmueble_id", flat=True
        )
    )
    manuales_ids = set(
        Inmueble.objects.filter(condominio=condominio)
        .filter(Q(moroso_manual=True) | Q(deuda_inicial_base__gt=0))
        .values_list("id", flat=True)
    )
    morosos = len(con_aviso_ids | manuales_ids)
    return {
        "facturado_total_base": f"{facturado:.2f}",
        "deuda_total_base": f"{deuda:.2f}",
        "porcentaje_morosidad": f"{pct:.2f}",
        "total_inmuebles": total_inm,
        "inmuebles_solventes": max(total_inm - morosos, 0),
        "inmuebles_morosos": morosos,
    }


def _fondo_reserva_widget(condominio) -> dict:
    acumulado = q2(
        DetalleAvisoCobro.objects.filter(
            aviso_cobro__condominio=condominio,
            concepto="Fondo de reserva",
        )
        .exclude(aviso_cobro__estado=AvisoCobro.Estado.ANULADO)
        .aggregate(s=Sum("monto_correspondiente_base"))["s"]
        or Decimal("0")
    )
    return {
        "acumulado_base": f"{acumulado:.2f}",
        "porcentaje_configurado": f"{condominio.porcentaje_fondo_reserva}",
    }


def _facturado_vs_recaudado_widget(condominio) -> list[dict]:
    periodos = list(
        Periodo.objects.filter(condominio=condominio)
        .exclude(estado=Periodo.Estado.BORRADOR)
        .order_by("-anio", "-mes")[:12]
    )
    periodos.reverse()
    aggs = {
        row["periodo_id"]: row
        for row in AvisoCobro.objects.filter(periodo_id__in=[p.id for p in periodos])
        .exclude(estado=AvisoCobro.Estado.ANULADO)
        .values("periodo_id")
        .annotate(facturado=Sum("monto_total_base"), recaudado=Sum("monto_pagado_base"))
    }
    serie = []
    for p in periodos:
        agg = aggs.get(p.id, {})
        f = q2(agg.get("facturado") or Decimal("0"))
        r = q2(agg.get("recaudado") or Decimal("0"))
        serie.append({
            "periodo": f"{p.mes:02d}/{p.anio}",
            "facturado_base": f"{f:.2f}",
            "recaudado_base": f"{r:.2f}",
            "pendiente_base": f"{q2(f - r):.2f}",
        })
    return serie


def _morosidad_por_categoria_widget(condominio) -> dict:
    avisos = (
        AvisoCobro.objects.filter(condominio=condominio)
        .exclude(estado=AvisoCobro.Estado.ANULADO)
        .select_related("inmueble__grupo__padre")
    )
    por_grupo: dict[str, dict] = {}
    por_tipo: dict[str, dict] = {}
    tipo_labels = dict(Inmueble.TipoUnidad.choices)

    for a in avisos:
        inm = a.inmueble
        deuda = a.monto_total_base - a.monto_pagado_base
        if a.estado not in (AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL):
            deuda = Decimal("0.00")

        g_label = inm.grupo.ruta_completa if inm.grupo_id else (inm.torre_o_zona or "Sin categoría")
        g_entry = por_grupo.setdefault(g_label, {"categoria": g_label, "facturado": Decimal("0"), "deuda": Decimal("0")})
        g_entry["facturado"] += a.monto_total_base
        g_entry["deuda"] += deuda

        t_label = tipo_labels.get(inm.tipo_unidad, inm.tipo_unidad)
        t_entry = por_tipo.setdefault(t_label, {"tipo": t_label, "facturado": Decimal("0"), "deuda": Decimal("0")})
        t_entry["facturado"] += a.monto_total_base
        t_entry["deuda"] += deuda

    def _fmt_rows(mapping, key_name):
        rows = []
        for row in mapping.values():
            f = q2(row["facturado"])
            d = q2(row["deuda"])
            pct = q2((d / f) * Decimal("100")) if f > 0 else Decimal("0.00")
            rows.append({
                key_name: row[key_name],
                "facturado_base": f"{f:.2f}",
                "deuda_base": f"{d:.2f}",
                "morosidad_pct": f"{pct:.2f}",
            })
        rows.sort(key=lambda x: Decimal(x["deuda_base"]), reverse=True)
        return rows

    return {
        "por_grupo": _fmt_rows(por_grupo, "categoria"),
        "por_tipo_unidad": _fmt_rows(por_tipo, "tipo"),
    }


def _metodos_pago_widget(condominio) -> list[dict]:
    labels = dict(Pago.Metodo.choices)
    agrupados = list(
        Pago.objects.filter(condominio=condominio, estado=Pago.Estado.APROBADO)
        .values("metodo")
        .annotate(total=Sum("monto_equivalente_base"), cantidad=Count("id"))
    )
    gran_total = sum((row["total"] or Decimal("0") for row in agrupados), Decimal("0"))

    filas = []
    for row in agrupados:
        t = q2(row["total"] or Decimal("0"))
        pct = q2((t / gran_total) * Decimal("100")) if gran_total > 0 else Decimal("0.00")
        filas.append({
            "metodo": row["metodo"],
            "label": labels.get(row["metodo"], row["metodo"]),
            "total_base": f"{t:.2f}",
            "cantidad": int(row["cantidad"] or 0),
            "porcentaje": f"{pct:.2f}",
        })
    filas.sort(key=lambda x: Decimal(x["total_base"]), reverse=True)
    return filas


def _antiguedad_saldos_widget(condominio, hoy) -> dict:
    avisos = (
        AvisoCobro.objects.filter(
            condominio=condominio,
            estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL],
        )
        .select_related("inmueble__grupo__padre", "inmueble__propietario")
    )
    rangos = {
        "al_dia": {"label": "Al día (no vencido)", "monto": Decimal("0"), "avisos": 0},
        "d_1_30": {"label": "1 a 30 días", "monto": Decimal("0"), "avisos": 0},
        "d_31_60": {"label": "31 a 60 días", "monto": Decimal("0"), "avisos": 0},
        "d_61_90": {"label": "61 a 90 días", "monto": Decimal("0"), "avisos": 0},
        "d_mas_90": {"label": "Más de 90 días", "monto": Decimal("0"), "avisos": 0},
    }
    por_inmueble: dict[str, dict] = {}

    for a in avisos:
        saldo = q2(a.monto_total_base - a.monto_pagado_base)
        if saldo <= 0:
            continue
        dias = (hoy - a.fecha_vencimiento).days
        if dias <= 0:
            bucket = "al_dia"
        elif dias <= 30:
            bucket = "d_1_30"
        elif dias <= 60:
            bucket = "d_31_60"
        elif dias <= 90:
            bucket = "d_61_90"
        else:
            bucket = "d_mas_90"
        rangos[bucket]["monto"] += saldo
        rangos[bucket]["avisos"] += 1

        inm = a.inmueble
        key = str(inm.id)
        entry = por_inmueble.setdefault(
            key,
            {
                "inmueble_id": key,
                "inmueble": str(inm),
                "categoria": inm.grupo.ruta_completa if inm.grupo_id else (inm.torre_o_zona or "Sin categoría"),
                "propietario": (
                    (inm.propietario.nombre_completo or inm.propietario.email)
                    if inm.propietario_id
                    else "Sin inquilino"
                ),
                "deuda": Decimal("0"),
                "avisos": 0,
                "max_dias_mora": 0,
            },
        )
        entry["deuda"] += saldo
        entry["avisos"] += 1
        entry["max_dias_mora"] = max(entry["max_dias_mora"], max(dias, 0))

    top_morosos = sorted(por_inmueble.values(), key=lambda x: x["deuda"], reverse=True)[:10]
    return {
        "rangos": [
            {"id": k, "label": v["label"], "monto_base": f"{q2(v['monto']):.2f}", "avisos": v["avisos"]}
            for k, v in rangos.items()
        ],
        "top_morosos": [
            {
                "inmueble_id": m["inmueble_id"],
                "inmueble": m["inmueble"],
                "categoria": m["categoria"],
                "propietario": m["propietario"],
                "deuda_base": f"{q2(m['deuda']):.2f}",
                "avisos": m["avisos"],
                "max_dias_mora": m["max_dias_mora"],
            }
            for m in top_morosos
        ],
    }


def calcular_widgets(condominio, widget_ids: set[str] | None = None, fecha=None) -> dict:
    hoy = fecha or timezone.localdate()
    activos = widget_ids if widget_ids is not None else WIDGET_IDS
    datos = {}
    if "kpi_tasas_bcv" in activos:
        datos["kpi_tasas_bcv"] = _tasas_widget(hoy)
    if "kpi_recaudacion_mes" in activos:
        datos["kpi_recaudacion_mes"] = _recaudacion_mes_widget(condominio, hoy)
    if "kpi_morosidad" in activos:
        datos["kpi_morosidad"] = _morosidad_widget(condominio)
    if "kpi_fondo_reserva" in activos:
        datos["kpi_fondo_reserva"] = _fondo_reserva_widget(condominio)
    if "chart_facturado_vs_recaudado" in activos:
        datos["chart_facturado_vs_recaudado"] = _facturado_vs_recaudado_widget(condominio)
    if "chart_morosidad_por_categoria" in activos:
        datos["chart_morosidad_por_categoria"] = _morosidad_por_categoria_widget(condominio)
    if "chart_metodos_pago" in activos:
        datos["chart_metodos_pago"] = _metodos_pago_widget(condominio)
    if "table_antiguedad_saldos" in activos:
        datos["table_antiguedad_saldos"] = _antiguedad_saldos_widget(condominio, hoy)
    return datos
