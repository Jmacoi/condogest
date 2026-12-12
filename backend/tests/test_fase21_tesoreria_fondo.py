from datetime import date
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, CuentaBancariaCondominio, Inmueble, Moneda
from apps.core.models import ProtectedDeleteError
from apps.finanzas.models import MovimientoCuenta, MovimientoFondoReserva, Periodo
from apps.pagos.models import Pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


def _setup_tesoreria():
    admin = Usuario.objects.create_user(email="tes_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="tes_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    otro_admin = Usuario.objects.create_user(email="tes_otro@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Tesoreria", rif="J-93000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Otro", rif="J-93000002-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro_admin, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)

    cta_zelle = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Zelle Principal",
        tipo=CuentaBancariaCondominio.TipoCuenta.ZELLE,
        titular="Condo Tesoreria",
        numero_o_dato="pagos@condo.ve",
    )
    cta_caja = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Caja Chica USD",
        tipo=CuentaBancariaCondominio.TipoCuenta.EFECTIVO_USD,
        titular="Administración",
        numero_o_dato="Caja Oficina 1",
    )
    return admin, residente, otro_admin, condo, condo_b, cta_zelle, cta_caja


@pytest.mark.django_db
def test_cuadre_exacto_saldos_transferencias_y_anulacion():
    admin, residente, otro_admin, condo, condo_b, cta_zelle, cta_caja = _setup_tesoreria()
    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # 1. Ingreso de 500.25 en Zelle
    r1 = client.post(
        "/api/tesoreria/movimientos/",
        {
            "cuenta": str(cta_zelle.id),
            "tipo": "ingreso",
            "moneda_original": "USD",
            "monto_original": "500.25",
            "fecha": str(date.today()),
            "concepto": "Cobranza mensual",
        },
        format="json",
        **hdr,
    )
    assert r1.status_code == 201, r1.data

    # 2. Egreso de 120.10 en Zelle
    r2 = client.post(
        "/api/tesoreria/movimientos/",
        {
            "cuenta": str(cta_zelle.id),
            "tipo": "egreso",
            "moneda_original": "USD",
            "monto_original": "120.10",
            "fecha": str(date.today()),
            "concepto": "Mantenimiento ascensor",
        },
        format="json",
        **hdr,
    )
    assert r2.status_code == 201, r2.data

    # 3. Transferencia de 100.00 de Zelle a Caja Chica
    r3 = client.post(
        "/api/tesoreria/movimientos/",
        {
            "cuenta": str(cta_zelle.id),
            "cuenta_destino": str(cta_caja.id),
            "tipo": "transferencia",
            "moneda_original": "USD",
            "monto_original": "100.00",
            "fecha": str(date.today()),
            "concepto": "Reposición caja chica",
        },
        format="json",
        **hdr,
    )
    assert r3.status_code == 201, r3.data
    trf_id = r3.data["id"]

    # Verificar saldos exactos: Zelle = 500.25 - 120.10 - 100.00 = 280.15; Caja = 100.00; Total = 380.15
    res = client.get("/api/tesoreria/resumen/", **hdr)
    assert res.status_code == 200
    saldos = {c["id"]: c["saldo_base"] for c in res.data["cuentas"]}
    assert saldos[str(cta_zelle.id)] == "280.15"
    assert saldos[str(cta_caja.id)] == "100.00"
    assert res.data["total_cuentas_base"] == "380.15"

    # 4. Anular transferencia -> anula ambos lados y revierte saldos exactos
    r_an = client.post(
        f"/api/tesoreria/movimientos/{trf_id}/anular/",
        {"motivo": "Transferencia duplicada"},
        format="json",
        **hdr,
    )
    assert r_an.status_code == 200
    res2 = client.get("/api/tesoreria/resumen/", **hdr)
    saldos2 = {c["id"]: c["saldo_base"] for c in res2.data["cuentas"]}
    assert saldos2[str(cta_zelle.id)] == "380.15"
    assert saldos2[str(cta_caja.id)] == "0.00"
    assert res2.data["total_cuentas_base"] == "380.15"

    # 5. NoDeleteModel impide DELETE físico
    mov = MovimientoCuenta.objects.first()
    with pytest.raises(ProtectedDeleteError):
        mov.delete()
    with pytest.raises(ProtectedDeleteError):
        MovimientoCuenta.objects.all().delete()

    # 6. Exportación Excel con 2 hojas
    r_xlsx = client.get("/api/reportes/libro-bancos.xlsx", **hdr)
    assert r_xlsx.status_code == 200
    wb = load_workbook(BytesIO(r_xlsx.content))
    assert wb.sheetnames == ["Libro de Bancos", "Fondo de Reserva"]

    # 7. Residente -> 403; Otro condominio -> no ve movimientos de Condo A
    client.force_authenticate(user=residente)
    assert client.get("/api/tesoreria/resumen/", **hdr).status_code == 403

    client.force_authenticate(user=otro_admin)
    r_otro = client.get("/api/tesoreria/movimientos/", HTTP_X_CONDOMINIO_ID=str(condo_b.id))
    assert r_otro.status_code == 200
    assert r_otro.data == []
    r_cross_anular = client.post(
        f"/api/tesoreria/movimientos/{r1.data['id']}/anular/",
        {"motivo": "Intento cross-tenant"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_b.id),
    )
    assert r_cross_anular.status_code == 400


@pytest.mark.django_db
def test_fondo_reserva_bloqueo_retiro_y_nodelete():
    admin, _, _, condo, _, cta_zelle, _ = _setup_tesoreria()
    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # Retiro sin fondos -> 400
    r_fail = client.post(
        "/api/tesoreria/fondo-reserva/",
        {"tipo": "retiro", "monto_base": "50.00", "fecha": str(date.today()), "concepto": "Emergencia"},
        format="json",
        **hdr,
    )
    assert r_fail.status_code == 400

    # Aporte de 300.00
    r_ap = client.post(
        "/api/tesoreria/fondo-reserva/",
        {
            "tipo": "aporte",
            "monto_base": "300.00",
            "fecha": str(date.today()),
            "concepto": "Aporte mensual 10%",
            "cuenta": str(cta_zelle.id),
        },
        format="json",
        **hdr,
    )
    assert r_ap.status_code == 201, r_ap.data

    # Retiro mayor al saldo (300.01) -> 400
    r_over = client.post(
        "/api/tesoreria/fondo-reserva/",
        {"tipo": "retiro", "monto_base": "300.01", "fecha": str(date.today()), "concepto": "Exceso"},
        format="json",
        **hdr,
    )
    assert r_over.status_code == 400

    # Retiro válido de 125.50 -> saldo queda en 174.50
    r_ret = client.post(
        "/api/tesoreria/fondo-reserva/",
        {"tipo": "retiro", "monto_base": "125.50", "fecha": str(date.today()), "concepto": "Bomba de agua"},
        format="json",
        **hdr,
    )
    assert r_ret.status_code == 201

    res = client.get("/api/tesoreria/resumen/", **hdr)
    assert res.data["fondo_reserva"]["saldo_base"] == "174.50"

    # No se puede anular el aporte porque el saldo quedaría negativo
    r_bad_an = client.post(
        f"/api/tesoreria/fondo-reserva/{r_ap.data['id']}/anular/",
        {"motivo": "Prueba negativo"},
        format="json",
        **hdr,
    )
    assert r_bad_an.status_code == 400

    # NoDeleteModel impide DELETE físico
    fm = MovimientoFondoReserva.objects.first()
    with pytest.raises(ProtectedDeleteError):
        fm.delete()


@pytest.mark.django_db
def test_integracion_automatica_pago_y_gasto_en_tesoreria():
    admin, residente, _, condo, _, cta_zelle, _ = _setup_tesoreria()
    inm = Inmueble.objects.create(
        condominio=condo,
        identificador="Apto 1-A",
        alicuota="10.00000",
        propietario=residente,
        deuda_inicial_base=Decimal("100.00"),
    )
    pago = Pago.objects.create(
        condominio=condo,
        inmueble=inm,
        usuario_reporta=residente,
        fecha_pago=date.today(),
        metodo=Pago.Metodo.ZELLE,
        referencia="TES-AUTO-1",
        moneda_original=Pago.MonedaOriginal.USD,
        monto_original=Decimal("100.00"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("100.00"),
    )
    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=12)

    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # Aprobar pago indicando cuenta_id -> genera ingreso automático de 100.00
    r_ap = client.post(f"/api/pagos/{pago.id}/aprobar/", {"cuenta_id": str(cta_zelle.id)}, format="json", **hdr)
    assert r_ap.status_code == 200, r_ap.data

    # Registrar gasto indicando cuenta_id -> genera egreso automático de 35.00
    r_g = client.post(
        "/api/gastos/",
        {
            "periodo": str(periodo.id),
            "categoria": "Electricidad",
            "proveedor": "Corpoelec",
            "monto_base": "35.00",
            "tipo_reparto": "alicuota",
            "cuenta_id": str(cta_zelle.id),
        },
        format="json",
        **hdr,
    )
    assert r_g.status_code == 201, r_g.data

    res = client.get("/api/tesoreria/resumen/", **hdr)
    assert res.status_code == 200
    saldos = {c["id"]: c["saldo_base"] for c in res.data["cuentas"]}
    assert saldos[str(cta_zelle.id)] == "65.00"
