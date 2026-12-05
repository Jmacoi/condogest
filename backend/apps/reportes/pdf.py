from datetime import date
from decimal import Decimal

from django.template.loader import render_to_string

from apps.core.money import ServicioError, q2
from apps.finanzas.models import AvisoCobro
from apps.finanzas.services import convertir_moneda, obtener_tasa_ves


def fmt(valor):
    """1234.5 -> '1.234,50' (formato venezolano)."""
    return f"{Decimal(valor):,.2f}".replace(",", "X").replace(".", ",").replace("X", ".")


def deuda_inmueble(inmueble):
    avisos = inmueble.avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
    return q2(sum((a.monto_total_base - a.monto_pagado_base for a in avisos), Decimal("0")))


def equivalentes(monto, base, fecha=None):
    """Equivalente en Bs (BCV) y en la otra divisa. None si no hay tasa disponible."""
    fecha = fecha or date.today()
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
        "condominio": inmueble.condominio, "inmueble": inmueble, "hoy": date.today().strftime("%d/%m/%Y"),
    })

