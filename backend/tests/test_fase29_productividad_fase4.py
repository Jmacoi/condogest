from datetime import date
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, CuentaBancariaCondominio, HistorialTitularidad, Inmueble
from apps.finanzas.models import AvisoCobro, Gasto, Periodo, TasaCambio
from apps.finanzas.services import generar_avisos_periodo
from apps.finanzas.tesoreria import calcular_saldo_cuenta, calcular_saldo_fondo_reserva
from apps.pagos.models import Pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


def _auth_client(user, condo):
    client = APIClient()
    client.force_authenticate(user=user)
    client.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return client


@pytest.fixture
def escenario_fase4(db):
    TasaCambio.objects.get_or_create(
        fecha=date(2026, 5, 1),
        moneda="USD",
        fuente="BCV",
        defaults={"tasa_ves": Decimal("50.0000")},
    )
    condo = Condominio.objects.create(
        nombre="Res. Fase 4",
        rif="J-88844455-6",
        moneda_base="USD",
        porcentaje_fondo_reserva=Decimal("10.00"),
    )
    admin = Usuario.objects.create_user(email="admin_f4@test.com", password="Password123!", nombre_completo="Admin F4")
    vecino = Usuario.objects.create_user(email="vecino_f4@test.com", password="Password123!", nombre_completo="Vecino F4")
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="4-A",
        alicuota=Decimal("100.00000"),
        propietario=vecino,
        deuda_inicial_base=Decimal("50.00"),
        moroso_manual=True,
    )
    cta_ef = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Caja Chica USD",
        tipo=CuentaBancariaCondominio.TipoCuenta.EFECTIVO_USD,
        titular="Condominio",
        numero_o_dato="Oficina",
        activa=True,
    )
    return {"condo": condo, "admin": admin, "vecino": vecino, "inm": inm, "cta_ef": cta_ef}


def test_pago_directo_admin_en_un_paso_sin_cooldown(escenario_fase4):
    condo = escenario_fase4["condo"]
    admin = escenario_fase4["admin"]
    inm = escenario_fase4["inm"]
    cta_ef = escenario_fase4["cta_ef"]

    cli = _auth_client(admin, condo)
    # 2 pagos directos seguidos en el mismo segundo (sin bloqueo de cooldown)
    r1 = cli.post(
        "/api/pagos/directo/",
        {
            "inmueble": str(inm.id),
            "fecha_pago": "2026-05-05",
            "metodo": "efectivo_usd",
            "moneda_original": "USD",
            "monto_original": "30.00",
            "referencia": "TAQ-001",
            "cuenta_id": str(cta_ef.id),
        },
        format="json",
    )
    assert r1.status_code == 201, r1.data
    assert r1.data["estado"] == "aprobado"

    r2 = cli.post(
        "/api/pagos/directo/",
        {
            "inmueble": str(inm.id),
            "fecha_pago": "2026-05-05",
            "metodo": "efectivo_usd",
            "moneda_original": "USD",
            "monto_original": "20.00",
            "referencia": "TAQ-002",
            "cuenta_id": str(cta_ef.id),
        },
        format="json",
    )
    assert r2.status_code == 201, r2.data
    inm.refresh_from_db()
    assert inm.deuda_inicial_base == Decimal("0.00")
    assert calcular_saldo_cuenta(cta_ef)["saldo_base"] == Decimal("50.00")
    assert calcular_saldo_fondo_reserva(condo)["saldo_base"] > Decimal("0.00")


def test_clonar_gastos_periodo_anterior_omite_individuales(escenario_fase4):
    condo = escenario_fase4["condo"]
    admin = escenario_fase4["admin"]
    inm = escenario_fase4["inm"]

    p_origen = Periodo.objects.create(condominio=condo, anio=2026, mes=4)
    Gasto.objects.create(
        condominio=condo,
        periodo=p_origen,
        categoria="Vigilancia",
        monto_base=Decimal("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    Gasto.objects.create(
        condominio=condo,
        periodo=p_origen,
        categoria="Multa individual",
        monto_base=Decimal("25.00"),
        tipo_reparto=Gasto.Reparto.INDIVIDUAL,
        inmueble=inm,
    )
    p_destino = Periodo.objects.create(condominio=condo, anio=2026, mes=5)

    cli = _auth_client(admin, condo)
    resp = cli.post(f"/api/periodos/{p_destino.id}/clonar-gastos/")
    assert resp.status_code == 201, resp.data
    assert resp.data["clonados"] == 1
    assert resp.data["total_clonado_base"] == "100.00"
    assert Gasto.objects.filter(periodo=p_destino, categoria="Vigilancia").exists()
    assert not Gasto.objects.filter(periodo=p_destino, categoria="Multa individual").exists()


def test_balance_periodo_json_asamblea(escenario_fase4):
    condo = escenario_fase4["condo"]
    admin = escenario_fase4["admin"]
    inm = escenario_fase4["inm"]

    p = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    Gasto.objects.create(
        condominio=condo,
        periodo=p,
        categoria="Ascensores",
        monto_base=Decimal("200.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    generar_avisos_periodo(p.id, admin, notificar=False)

    cli = _auth_client(admin, condo)
    resp = cli.get(f"/api/reportes/periodos/{p.id}/balance/")
    assert resp.status_code == 200, resp.data
    assert resp.data["periodo_label"] == "05/2026"
    assert resp.data["total_gastos_base"] == "200.00"
    assert resp.data["facturado_periodo_base"] == "220.00"
    assert resp.data["gastos_por_categoria"][0]["categoria"] == "Ascensores"


def test_historial_titularidad_registra_saldo_de_corte(escenario_fase4):
    condo = escenario_fase4["condo"]
    admin = escenario_fase4["admin"]
    inm = escenario_fase4["inm"]

    cli = _auth_client(admin, condo)
    # Cambiar propietario de vecino_f4@test.com a nuevo_dueno@test.com
    r_patch = cli.patch(
        f"/api/inmuebles/{inm.id}/",
        {
            "propietario_email": "nuevo_dueno@test.com",
            "propietario_nombre": "María Compradora",
            "motivo_cambio_titular": "Venta registrada en documento notariado",
        },
        format="json",
    )
    assert r_patch.status_code == 200, r_patch.data

    r_hist = cli.get(f"/api/inmuebles/{inm.id}/historial-titularidad/")
    assert r_hist.status_code == 200
    assert len(r_hist.data) == 1
    assert r_hist.data[0]["usuario_anterior_email"] == "vecino_f4@test.com"
    assert r_hist.data[0]["usuario_nuevo_email"] == "nuevo_dueno@test.com"
    assert r_hist.data[0]["deuda_corte_base"] == "50.00"
    assert "Venta registrada" in r_hist.data[0]["motivo"]
