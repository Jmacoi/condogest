from datetime import date
from decimal import Decimal

import pytest

from apps.core.models import AuditLog, ProtectedDeleteError
from apps.core.money import ServicioError
from apps.finanzas import services
from apps.finanzas.models import AvisoCobro, Gasto
from apps.pagos import services as pagos
from apps.pagos.models import AplicacionPago, Pago

D = Decimal
pytestmark = pytest.mark.django_db


@pytest.fixture
def dos_meses(admin, condo, inmuebles, nuevo_periodo):
    """Inmueble 0 debe 110.00 en enero y 110.00 en febrero (cuota fija 400 / 4 + 10%)."""
    for mes in (1, 2):
        services.generar_avisos_periodo(nuevo_periodo(mes, [("400.00", "cuota_fija", {})]).id, admin)
    return inmuebles[0]


def pago_usd(inmueble, usuario, monto, **kw):
    return pagos.reportar_pago(inmueble, usuario, date(2026, 1, 1), "zelle", "USD", monto, **kw)


def avisos_de(inmueble):
    return list(inmueble.avisos.order_by("periodo__mes"))


def test_pago_parcial(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "50.00")
    pagos.aprobar_pago(p.id, admin)
    ene, feb = avisos_de(dos_meses)
    assert (ene.estado, ene.monto_pagado_base) == ("parcial", D("50.00"))
    assert (feb.estado, feb.monto_pagado_base) == ("pendiente", D("0.00"))
    p.refresh_from_db()
    assert p.estado == "aprobado" and p.validado_por == admin


def test_pago_multiples_meses_en_una_transaccion(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "160.00")
    pagos.aprobar_pago(p.id, admin)
    ene, feb = avisos_de(dos_meses)
    assert (ene.estado, feb.estado) == ("pagado", "parcial")
    assert feb.monto_pagado_base == D("50.00")
    assert [a.monto_aplicado_base for a in p.aplicaciones.order_by("aviso_cobro__periodo__mes")] == [D("110.00"), D("50.00")]


def test_excedente_genera_saldo_a_favor_y_se_consume(dos_meses, admin, vecino, tasas, nuevo_periodo):
    p = pago_usd(dos_meses, vecino, "250.00")
    pagos.aprobar_pago(p.id, admin)
    ene, feb = avisos_de(dos_meses)
    assert ene.estado == feb.estado == "pagado"
    dos_meses.refresh_from_db()
    assert dos_meses.saldo_a_favor_base == D("30.00")
    # el siguiente periodo descuenta automáticamente el saldo
    marzo = services.generar_avisos_periodo(nuevo_periodo(3, [("400.00", "cuota_fija", {})]).id, admin)
    a = next(x for x in marzo if x.inmueble_id == dos_meses.id)
    assert (a.estado, a.monto_pagado_base) == ("parcial", D("30.00"))
    dos_meses.refresh_from_db()
    assert dos_meses.saldo_a_favor_base == D("0.00")


def test_pago_en_ves_a_tasa_bcv(dos_meses, admin, vecino, tasas):
    p = pagos.reportar_pago(dos_meses, vecino, date(2026, 1, 1), "pago_movil", "VES", "4015.00")
    assert p.monto_equivalente_base == D("110.00") and p.tasa_aplicada == D("0.027397")
    pagos.aprobar_pago(p.id, admin)
    assert avisos_de(dos_meses)[0].estado == "pagado"


def test_pago_en_eur_a_base_usd(dos_meses, admin, vecino, tasas):
    p = pagos.reportar_pago(dos_meses, vecino, date(2026, 1, 1), "efectivo_eur", "EUR", "100.00")
    assert p.monto_equivalente_base == D("109.59")


def test_fifo_ignora_avisos_anulados_y_pagados(dos_meses, admin, vecino, tasas):
    ene, feb = avisos_de(dos_meses)
    services.anular_aviso(ene.id, admin)
    pagos.aprobar_pago(pago_usd(dos_meses, vecino, "50.00").id, admin)
    ene.refresh_from_db()
    feb.refresh_from_db()
    assert ene.monto_pagado_base == 0 and feb.monto_pagado_base == D("50.00")


def test_solo_validadores_y_una_sola_vez(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "10.00")
    with pytest.raises(ServicioError):
        pagos.aprobar_pago(p.id, vecino)
    pagos.aprobar_pago(p.id, admin)
    with pytest.raises(ServicioError):
        pagos.aprobar_pago(p.id, admin)
    assert AplicacionPago.objects.filter(pago=p).count() == 1


def test_rechazar_pago(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "10.00")
    with pytest.raises(ServicioError):
        pagos.rechazar_pago(p.id, admin, " ")
    pagos.rechazar_pago(p.id, admin, "Referencia inexistente")
    p.refresh_from_db()
    assert p.estado == "rechazado" and p.motivo_rechazo
    assert avisos_de(dos_meses)[0].monto_pagado_base == 0
    with pytest.raises(ServicioError):
        pagos.aprobar_pago(p.id, admin)
    assert AuditLog.objects.filter(tabla_afectada="pagos_pago", accion="rechazar").count() == 1


def test_aprobacion_genera_auditoria(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "160.00")
    pagos.aprobar_pago(p.id, admin)
    log = AuditLog.objects.get(tabla_afectada="pagos_pago", registro_id=p.id, accion="aprobar")
    assert log.usuario == admin and log.condominio_id == p.condominio_id
    assert log.datos_nuevos["estado"] == "aprobado" and len(log.datos_nuevos["aplicaciones"]) == 2


def test_ningun_registro_financiero_permite_delete(dos_meses, admin, vecino, tasas):
    p = pago_usd(dos_meses, vecino, "10.00")
    pagos.aprobar_pago(p.id, admin)
    objetos = [Gasto.objects.first(), AvisoCobro.objects.first(), p, p.aplicaciones.first(), dos_meses.avisos.first().periodo]
    for o in objetos:
        with pytest.raises(ProtectedDeleteError):
            o.delete()
    for model in (Gasto, AvisoCobro, Pago, AplicacionPago):
        with pytest.raises(ProtectedDeleteError):
            model.objects.all().delete()
