import io
import json
from datetime import date
from decimal import Decimal
from unittest import mock

import pytest

from apps.core.models import AuditLog
from apps.core.money import ServicioError, repartir
from apps.finanzas import services, tasks
from apps.finanzas.models import AvisoCobro, DetalleAvisoCobro, Gasto, Periodo, TasaCambio

D = Decimal
pytestmark = pytest.mark.django_db
HOY = date(2026, 1, 1)


# ------------------------------------------------------------ conversión ----
def test_ves_a_usd_y_eur(tasas):
    assert services.convertir_moneda("365", "VES", "USD", HOY) == D("10.00")
    assert services.convertir_moneda("400", "VES", "EUR", HOY) == D("10.00")


def test_divisa_a_ves(tasas):
    assert services.convertir_moneda("10", "USD", "VES", HOY) == D("365.00")


def test_tasa_cruzada_eur_usd(tasas):
    assert services.convertir_moneda("100", "EUR", "USD", HOY) == D("109.59")  # 100*40/36.5
    assert services.convertir_moneda("100", "USD", "EUR", HOY) == D("91.25")  # 100*36.5/40


def test_misma_moneda_y_tasa_previa(tasas):
    assert services.convertir_moneda("12.345", "USD", "USD", HOY) == D("12.35")
    # sábado sin tasa propia: usa la más reciente anterior
    assert services.convertir_moneda("365", "VES", "USD", date(2026, 1, 3)) == D("10.00")


def test_sin_tasa_falla():
    with pytest.raises(ServicioError):
        services.convertir_moneda("1", "VES", "USD", HOY)


def test_resultado_es_decimal(tasas):
    assert isinstance(services.convertir_moneda("1", "VES", "USD", HOY), Decimal)


# -------------------------------------------------------------- reparto -----
def test_repartir_cuadra_exacto():
    assert sum(repartir("100.00", [D("33.33"), D("33.33"), D("33.34")])) == D("100.00")
    assert sum(repartir("1000.01", [D(1)] * 7)) == D("1000.01")
    assert sorted(repartir("0.02", [D(1)] * 3)) == [D("0.00"), D("0.01"), D("0.01")]
    for total, n in (("999.99", 13), ("0.01", 4), ("12345.67", 29)):
        assert sum(repartir(total, [D(1)] * n)) == D(total)


# --------------------------------------------------------------- avisos -----
def test_generar_avisos(admin, condo, inmuebles, nuevo_periodo):
    i1 = inmuebles[0]
    p = nuevo_periodo(1, [("1000.00", "alicuota", {}), ("100.00", "cuota_fija", {}), ("50.00", "individual", {"inmueble": i1})])
    anulado = Gasto.objects.create(condominio=condo, periodo=p, categoria="X", monto_base=D("999"), tipo_reparto="alicuota", anulado=True)
    avisos = services.generar_avisos_periodo(p.id, admin)
    assert len(avisos) == 4
    por_inm = {a.inmueble_id: a for a in avisos}
    assert por_inm[i1.id].monto_total_base == D("357.50")  # (250+25+50)*1.10
    assert por_inm[inmuebles[1].id].monto_total_base == D("302.50")  # (250+25)*1.10
    for a in avisos:  # el detalle congelado suma el total
        assert sum(d.monto_correspondiente_base for d in a.detalles.all()) == a.monto_total_base
        assert a.estado == "pendiente" and a.fecha_vencimiento == date(2026, 1, 15)
        assert not a.detalles.filter(gasto=anulado).exists()
    assert len({a.numero_recibo for a in avisos}) == 4
    p.refresh_from_db()
    assert p.estado == "emitido" and p.fecha_emision
    assert AuditLog.objects.filter(tabla_afectada="finanzas_periodo", accion="emitir_avisos").count() == 1


def test_alicuotas_sin_cuadre_hacen_rollback(admin, inmuebles, nuevo_periodo):
    inmuebles[0].alicuota = D("20.00000")
    inmuebles[0].save()
    p = nuevo_periodo(1, [("100.00", "cuota_fija", {}), ("1000.00", "alicuota", {})])
    with pytest.raises(ServicioError):
        services.generar_avisos_periodo(p.id, admin)
    p.refresh_from_db()
    assert p.estado == "borrador"
    assert AvisoCobro.objects.count() == 0 and DetalleAvisoCobro.objects.count() == 0


def test_alicuotas_fraccionadas_cuadran_al_centavo(admin, condo, inmuebles, nuevo_periodo):
    for i, a in zip(inmuebles, ("33.33333", "33.33333", "33.33334", "0.00000")):
        i.alicuota = D(a)
        i.save()
    condo.porcentaje_fondo_reserva = D("0")
    condo.save()
    p = nuevo_periodo(1, [("1000.01", "alicuota", {})])
    avisos = services.generar_avisos_periodo(p.id, admin)
    assert sum(a.monto_total_base for a in avisos) == D("1000.01")


def test_no_reemitir(admin, inmuebles, nuevo_periodo):
    p = nuevo_periodo(1, [("100.00", "cuota_fija", {})])
    services.generar_avisos_periodo(p.id, admin)
    with pytest.raises(ServicioError):
        services.generar_avisos_periodo(p.id, admin)


def test_saldo_a_favor_parcial_y_total(admin, inmuebles, nuevo_periodo):
    inmuebles[0].saldo_a_favor_base = D("100.00")
    inmuebles[1].saldo_a_favor_base = D("1000.00")
    inmuebles[0].save()
    inmuebles[1].save()
    p = nuevo_periodo(1, [("400.00", "cuota_fija", {})])  # 100 c/u + 10% = 110
    avisos = {a.inmueble_id: a for a in services.generar_avisos_periodo(p.id, admin)}
    a0, a1 = avisos[inmuebles[0].id], avisos[inmuebles[1].id]
    assert (a0.estado, a0.monto_pagado_base) == ("parcial", D("100.00"))
    assert (a1.estado, a1.monto_pagado_base) == ("pagado", D("110.00"))
    inmuebles[0].refresh_from_db()
    inmuebles[1].refresh_from_db()
    assert inmuebles[0].saldo_a_favor_base == D("0.00") and inmuebles[1].saldo_a_favor_base == D("890.00")
    assert AuditLog.objects.filter(accion="aplicar_saldo_a_favor").count() == 2


# ---------------------------------------------------------- anulaciones -----
def test_anular_gasto_y_aviso(admin, inmuebles, nuevo_periodo):
    p = nuevo_periodo(1, [("100.00", "cuota_fija", {})])
    g = p.gastos.first()
    services.anular_gasto(g.id, admin, "error de carga")
    g.refresh_from_db()
    assert g.anulado
    assert AuditLog.objects.filter(tabla_afectada="finanzas_gasto", accion="anular").count() == 1
    with pytest.raises(ServicioError):
        services.anular_gasto(g.id, admin)
    p2 = nuevo_periodo(2, [("100.00", "cuota_fija", {})])
    aviso = services.generar_avisos_periodo(p2.id, admin)[0]
    with pytest.raises(ServicioError):  # periodo emitido
        services.anular_gasto(p2.gastos.first().id, admin)
    services.anular_aviso(aviso.id, admin, "duplicado")
    aviso.refresh_from_db()
    assert aviso.estado == "anulado"
    assert AuditLog.objects.filter(tabla_afectada="finanzas_avisocobro", accion="anular").count() == 1


# ------------------------------------------------------------ tasas BCV -----
RESP = [
    {"moneda": "USD", "fuente": "oficial", "promedio": 935.4819},
    {"moneda": "EUR", "fuente": "oficial", "promedio": 1012.06980315},
    {"moneda": "USD", "fuente": "paralelo", "promedio": 1.0},
]


def _fake_urlopen(payload):
    cm = mock.MagicMock()
    cm.__enter__.return_value = io.BytesIO(json.dumps(payload).encode())
    return cm


def test_tarea_actualiza_tasas_idempotente():
    with mock.patch("urllib.request.urlopen", return_value=_fake_urlopen(RESP)):
        tasks.actualizar_tasas_bcv.apply(kwargs={"fecha": HOY}).get()
    with mock.patch("urllib.request.urlopen", return_value=_fake_urlopen(RESP)):
        tasks.actualizar_tasas_bcv.apply(kwargs={"fecha": HOY}).get()
    assert TasaCambio.objects.count() == 2
    assert TasaCambio.objects.get(moneda="EUR").tasa_ves == D("1012.0698")
    assert TasaCambio.objects.get(moneda="USD").tasa_ves == D("935.4819")


def test_tarea_falla_si_falta_moneda():
    with mock.patch("urllib.request.urlopen", return_value=_fake_urlopen(RESP[:1])):
        with pytest.raises(ValueError):
            tasks.descargar_tasas_bcv()
