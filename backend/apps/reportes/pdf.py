from decimal import Decimal

from django.template.loader import render_to_string
from django.utils import timezone

from apps.core.money import ServicioError
from apps.finanzas.services import calcular_deuda_inmueble, convertir_moneda, obtener_tasa_ves


def fmt(valor):
    """1234.5 -> '1.234,50' (formato venezolano)."""
    return f"{Decimal(valor):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def deuda_inmueble(inmueble):
    return calcular_deuda_inmueble(inmueble)


def equivalentes(monto, base, fecha=None):
    """Equivalente en Bs (BCV) y en la otra divisa. None si no hay tasa disponible."""
    fecha = fecha or timezone.localdate()
    otra = "EUR" if base == "USD" else "USD"
    try:
        return {
            "ves": fmt(convertir_moneda(monto, base, "VES", fecha)),
            "otra": fmt(convertir_moneda(monto, base, otra, fecha)),
            "otra_moneda": otra,
            "tasa_base": f"{obtener_tasa_ves(base, fecha):,.4f}",
            "tasa_otra": f"{obtener_tasa_ves(otra, fecha):,.4f}",
            "fecha": fecha.strftime("%d/%m/%Y"),
        }
    except ServicioError:
        return None


def _pdf(plantilla, contexto):
    from weasyprint import HTML

    return HTML(string=render_to_string(plantilla, contexto)).write_pdf()


def contexto_aviso(aviso):
    base = aviso.condominio.moneda_base
    saldo = aviso.monto_total_base - aviso.monto_pagado_base
    return {
        "condominio": aviso.condominio, "inmueble": aviso.inmueble, "aviso": aviso, "periodo": aviso.periodo,
        "base": base,
        "detalles": [(d.concepto, fmt(d.monto_correspondiente_base)) for d in aviso.detalles.all()],
        "total": fmt(aviso.monto_total_base), "pagado": fmt(aviso.monto_pagado_base), "saldo": fmt(saldo),
        "equiv": equivalentes(saldo, base),
    }


def aviso_pdf(aviso):
    return _pdf("reportes/aviso.html", contexto_aviso(aviso))


def contexto_recibo(pago):
    base = pago.condominio.moneda_base
    aplicaciones = list(pago.aplicaciones.select_related("aviso_cobro__periodo").order_by("aviso_cobro__periodo__anio", "aviso_cobro__periodo__mes"))
    aplicado = sum((a.monto_aplicado_base for a in aplicaciones), Decimal("0"))
    return {
        "condominio": pago.condominio, "inmueble": pago.inmueble, "pago": pago, "base": base,
        "monto_original": fmt(pago.monto_original), "equivalente": fmt(pago.monto_equivalente_base),
        "aplicaciones": [(a.aviso_cobro.numero_recibo, f"{a.aviso_cobro.periodo.mes:02d}/{a.aviso_cobro.periodo.anio}", fmt(a.monto_aplicado_base)) for a in aplicaciones],
        "excedente": fmt(pago.monto_equivalente_base - aplicado),
    }


def recibo_pdf(pago):
    return _pdf("reportes/recibo.html", contexto_recibo(pago))


def solvencia_pdf(inmueble):
    return _pdf("reportes/solvencia.html", {
        "condominio": inmueble.condominio, "inmueble": inmueble, "hoy": timezone.localdate().strftime("%d/%m/%Y"),
    })


def contexto_balance_periodo(periodo) -> dict:
    """Resumen consolidado de Ingresos, Egresos, Tesorería, Fondo de Reserva y Morosidad para Asamblea."""
    from django.db.models import Sum

    from apps.condominios.models import Inmueble
    from apps.core.money import q2
    from apps.finanzas.models import AvisoCobro, Gasto
    from apps.finanzas.tesoreria import obtener_resumen_tesoreria
    from apps.pagos.models import Pago

    condo = periodo.condominio
    base = condo.moneda_base

    gastos_qs = (
        Gasto.objects.filter(periodo=periodo, anulado=False)
        .values("categoria")
        .annotate(total=Sum("monto_base"))
        .order_by("-total", "categoria")
    )
    gastos_por_categoria = [
        {"categoria": row["categoria"], "total_base": f"{q2(row['total'] or Decimal('0')):.2f}"}
        for row in gastos_qs
    ]
    total_gastos = q2(sum((Decimal(x["total_base"]) for x in gastos_por_categoria), Decimal("0.00")))

    avisos_qs = AvisoCobro.objects.filter(periodo=periodo).exclude(estado=AvisoCobro.Estado.ANULADO)
    av_agg = avisos_qs.aggregate(facturado=Sum("monto_total_base"), pagado=Sum("monto_pagado_base"))
    facturado = q2(av_agg["facturado"] or Decimal("0.00"))
    cobrado_periodo = q2(av_agg["pagado"] or Decimal("0.00"))
    pendiente_periodo = q2(facturado - cobrado_periodo)

    recaudado_mes = q2(
        Pago.objects.filter(
            condominio=condo,
            estado=Pago.Estado.APROBADO,
            fecha_pago__year=periodo.anio,
            fecha_pago__month=periodo.mes,
        ).aggregate(s=Sum("monto_equivalente_base"))["s"]
        or Decimal("0.00")
    )

    deuda_avisos_global = q2(
        AvisoCobro.objects.filter(
            condominio=condo,
            estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL],
        ).aggregate(s=Sum("monto_total_base") - Sum("monto_pagado_base"))["s"]
        or Decimal("0.00")
    )
    deuda_inicial_global = q2(
        Inmueble.objects.filter(condominio=condo).aggregate(s=Sum("deuda_inicial_base"))["s"] or Decimal("0.00")
    )
    morosidad_total = q2(deuda_avisos_global + deuda_inicial_global)

    tesoreria = obtener_resumen_tesoreria(condo)
    return {
        "condominio": condo.nombre,
        "rif": condo.rif,
        "moneda_base": base,
        "periodo_label": f"{periodo.mes:02d}/{periodo.anio}",
        "periodo_estado": periodo.estado,
        "fecha_emision_reporte": timezone.localdate().strftime("%d/%m/%Y"),
        "gastos_por_categoria": gastos_por_categoria,
        "total_gastos_base": f"{total_gastos:.2f}",
        "facturado_periodo_base": f"{facturado:.2f}",
        "cobrado_periodo_base": f"{cobrado_periodo:.2f}",
        "pendiente_periodo_base": f"{pendiente_periodo:.2f}",
        "recaudado_mes_base": f"{recaudado_mes:.2f}",
        "morosidad_global_base": f"{morosidad_total:.2f}",
        "tesoreria": tesoreria,
    }


def balance_periodo_pdf(periodo) -> bytes:
    from html import escape
    from weasyprint import HTML

    ctx = contexto_balance_periodo(periodo)
    base = escape(ctx["moneda_base"])
    filas_gastos = "".join(
        f"<tr><td>{escape(g['categoria'])}</td><td class='num'>{fmt(g['total_base'])} {base}</td></tr>"
        for g in ctx["gastos_por_categoria"]
    ) or "<tr><td colspan='2'>Sin gastos activos registrados en este periodo.</td></tr>"

    filas_cuentas = "".join(
        f"<tr><td>{escape(c['banco_o_plataforma'])} ({escape(c['moneda_cuenta'])})</td>"
        f"<td class='num'>{fmt(c['ingresos_base'])}</td>"
        f"<td class='num'>{fmt(c['egresos_base'])}</td>"
        f"<td class='num'><strong>{fmt(c['saldo_base'])} {base}</strong></td></tr>"
        for c in ctx["tesoreria"]["cuentas"]
    ) or "<tr><td colspan='4'>Sin cuentas bancarias registradas.</td></tr>"

    fr = ctx["tesoreria"]["fondo_reserva"]
    html = (
        "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'>"
        "<style>"
        "body{font-family:Arial,sans-serif;color:#1e293b;padding:28px;font-size:12px;}"
        ".header{border-bottom:2px solid #065f46;padding-bottom:10px;margin-bottom:18px;}"
        "h1{margin:0;font-size:18px;color:#065f46;} h2{font-size:13px;color:#0f172a;margin:18px 0 8px;border-bottom:1px solid #cbd5e1;padding-bottom:4px;}"
        ".kpis{display:table;width:100%;margin-bottom:14px;}"
        ".kpi{display:table-cell;width:25%;padding:10px;background:#f8fafc;border:1px solid #cbd5e1;}"
        ".kpi .lbl{font-size:10px;color:#475569;text-transform:uppercase;} .kpi .val{font-size:15px;font-weight:bold;margin-top:4px;color:#0f172a;}"
        "table{width:100%;border-collapse:collapse;margin-top:6px;} th,td{border:1px solid #cbd5e1;padding:7px 9px;text-align:left;}"
        "th{background:#0f172a;color:#fff;font-size:11px;} .num{text-align:right;font-variant-numeric:tabular-nums;}"
        "</style></head><body>"
        f"<div class='header'><h1>{escape(ctx['condominio'])}</h1>"
        f"<p style='margin:4px 0 0;color:#475569;'>RIF: {escape(ctx['rif'])} • Balance Mensual y Estado de Ingresos y Egresos — Periodo {escape(ctx['periodo_label'])} ({escape(ctx['periodo_estado'].upper())}) • Emitido: {escape(ctx['fecha_emision_reporte'])}</p></div>"
        "<div class='kpis'>"
        f"<div class='kpi'><div class='lbl'>Facturado Periodo</div><div class='val'>{fmt(ctx['facturado_periodo_base'])} {base}</div></div>"
        f"<div class='kpi'><div class='lbl'>Recaudado Mes</div><div class='val' style='color:#065f46;'>{fmt(ctx['recaudado_mes_base'])} {base}</div></div>"
        f"<div class='kpi'><div class='lbl'>Saldo Bancos</div><div class='val'>{fmt(ctx['tesoreria']['total_cuentas_base'])} {base}</div></div>"
        f"<div class='kpi'><div class='lbl'>Fondo de Reserva</div><div class='val'>{fmt(fr['saldo_base'])} {base}</div></div>"
        "</div>"
        "<h2>1. Relación de Gastos del Periodo por Categoría</h2>"
        f"<table><tr><th>Categoría</th><th class='num'>Total ({base})</th></tr>{filas_gastos}"
        f"<tr><td><strong>TOTAL GASTOS DEL PERIODO</strong></td><td class='num'><strong>{fmt(ctx['total_gastos_base'])} {base}</strong></td></tr></table>"
        "<h2>2. Estado de Tesorería y Cuentas Bancarias</h2>"
        f"<table><tr><th>Cuenta / Plataforma</th><th class='num'>Ingresos ({base})</th><th class='num'>Egresos ({base})</th><th class='num'>Saldo ({base})</th></tr>{filas_cuentas}</table>"
        "<h2>3. Resumen de Fondo de Reserva y Cartera Morosa</h2>"
        f"<table><tr><th>Indicador</th><th class='num'>Monto ({base})</th></tr>"
        f"<tr><td>Fondo de Reserva — Aportes Acumulados</td><td class='num'>{fmt(fr['aportes_base'])} {base}</td></tr>"
        f"<tr><td>Fondo de Reserva — Retiros Acumulados</td><td class='num'>{fmt(fr['retiros_base'])} {base}</td></tr>"
        f"<tr><td><strong>Saldo Disponible en Fondo de Reserva</strong></td><td class='num'><strong>{fmt(fr['saldo_base'])} {base}</strong></td></tr>"
        f"<tr><td>Saldo Pendiente de este Periodo</td><td class='num'>{fmt(ctx['pendiente_periodo_base'])} {base}</td></tr>"
        f"<tr><td><strong>Morosidad Global Acumulada</strong></td><td class='num' style='color:#be123c;'><strong>{fmt(ctx['morosidad_global_base'])} {base}</strong></td></tr>"
        "</table></body></html>"
    )
    return HTML(string=html).write_pdf()

