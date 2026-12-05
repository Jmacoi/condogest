from datetime import date
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.finanzas.models import TasaCambio
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db
PWD = "Clave-segura-123"


def _login(email):
    c = APIClient()
    r = c.post("/api/auth/login/", {"email": email, "password": PWD}, format="json")
    assert r.status_code == 200
    return r.data["access"]


def _client(email, condo_id=None):
    c = APIClient()
    extra = {"HTTP_X_CONDOMINIO_ID": str(condo_id)} if condo_id else {}
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {_login(email)}", **extra)
    return c


def test_flujo_completo_fase4_admin_y_residente():
    hoy = date.today()
    TasaCambio.objects.create(fecha=hoy, moneda="USD", tasa_ves=Decimal("52.5000"))
    TasaCambio.objects.create(fecha=hoy, moneda="EUR", tasa_ves=Decimal("57.0000"))

    c_usd = Condominio.objects.create(
        nombre="Res. El Parque", rif="J-10000001-1", moneda_base=Moneda.USD, porcentaje_fondo_reserva=Decimal("10.00")
    )
    c_eur = Condominio.objects.create(
        nombre="Torre Mercedes", rif="J-10000002-2", moneda_base=Moneda.EUR, porcentaje_fondo_reserva=Decimal("0.00")
    )
    admin = Usuario.objects.create_user(email="adm@test.ve", password=PWD, nombre_completo="Admin Test")
    vecino = Usuario.objects.create_user(email="vec@test.ve", password=PWD, nombre_completo="Vecino Test")
    MiembroCondominio.objects.create(usuario=admin, condominio=c_usd, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=admin, condominio=c_eur, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=vecino, condominio=c_usd, rol=Rol.PROPIETARIO)

    # 1. /api/auth/me/ devuelve ambos condominios del admin
    cli_me = _client("adm@test.ve")
    r_me = cli_me.get("/api/auth/me/")
    assert r_me.status_code == 200
    assert len(r_me.data["membresias"]) == 2

    # 2. Admin crea inmuebles en c_usd sumando 100%
    cli_adm = _client("adm@test.ve", c_usd.id)
    r_i1 = cli_adm.post(
        "/api/inmuebles/",
        {
            "torre_o_zona": "Torre A",
            "identificador": "4-B",
            "alicuota": "60.00000",
            "propietario_email": "vec@test.ve",
            "propietario_nombre": "Vecino Test",
        },
        format="json",
    )
    assert r_i1.status_code == 201
    inm_id = r_i1.data["id"]

    r_i2 = cli_adm.post(
        "/api/inmuebles/",
        {
            "torre_o_zona": "Torre A",
            "identificador": "4-A",
            "alicuota": "40.00000",
            "propietario_email": "otro@test.ve",
            "propietario_nombre": "Otro Propietario",
        },
        format="json",
    )
    assert r_i2.status_code == 201

    # 3. Admin crea periodo, carga gasto y emite avisos
    r_p = cli_adm.post("/api/periodos/", {"anio": hoy.year, "mes": hoy.month}, format="json")
    assert r_p.status_code == 201
    periodo_id = r_p.data["id"]

    r_g = cli_adm.post(
        "/api/gastos/",
        {
            "periodo": periodo_id,
            "categoria": "Vigilancia",
            "proveedor": "Seguridad C.A.",
            "monto_base": "500.00",
            "tipo_reparto": "alicuota",
        },
        format="json",
    )
    assert r_g.status_code == 201

    r_emit = cli_adm.post(f"/api/periodos/{periodo_id}/emitir/")
    assert r_emit.status_code == 200
    assert r_emit.data["avisos_creados"] == 2
    assert r_emit.data["total_emitido_base"] == "550.00"  # 500 + 10% fondo reserva

    # 4. Cambio de condominio a c_eur refleja moneda EUR en dashboard
    cli_eur = _client("adm@test.ve", c_eur.id)
    r_dash_eur = cli_eur.get("/api/dashboard/")
    assert r_dash_eur.status_code == 200
    assert r_dash_eur.data["moneda_base"] == "EUR"
    assert r_dash_eur.data["total_inmuebles"] == 0

    # 5. Residente consulta resumen con equivalentes BCV y reporta pago en Bs.
    cli_vec = _client("vec@test.ve", c_usd.id)
    r_res = cli_vec.get("/api/residente/resumen/")
    assert r_res.status_code == 200
    assert r_res.data["deuda_total_base"] == "330.00"  # 60% de 550
    assert r_res.data["equivalentes"] is not None
    assert r_res.data["equivalentes"]["otra_moneda"] == "EUR"

    # Paga exactamente 330 USD en Bs (330 * 52.50 = 17325.00 Bs)
    r_pago = cli_vec.post(
        "/api/pagos/",
        {
            "inmueble": inm_id,
            "fecha_pago": str(hoy),
            "metodo": "pago_movil",
            "moneda_original": "VES",
            "monto_original": "17325.00",
            "referencia": "PM-E2E-001",
        },
        format="json",
    )
    assert r_pago.status_code == 201
    assert r_pago.data["estado"] == "por_validar"
    assert r_pago.data["monto_equivalente_base"] == "330.00"
    pago_id = r_pago.data["id"]

    # 6. Admin aprueba el pago en conciliación y verifica dashboard + PDF recibo + solvencia
    r_apr = cli_adm.post(f"/api/pagos/{pago_id}/aprobar/")
    assert r_apr.status_code == 200
    assert r_apr.data["estado"] == "aprobado"

    r_dash = cli_adm.get("/api/dashboard/")
    assert r_dash.status_code == 200
    assert r_dash.data["recaudacion_mes_base"] == "330.00"
    assert r_dash.data["inmuebles_solventes"] == 1

    # Residente ahora está solvente y puede descargar recibo + carta de solvencia PDF
    r_recibo = cli_vec.get(f"/api/reportes/pagos/{pago_id}/recibo/")
    assert r_recibo.status_code == 200
    assert r_recibo["Content-Type"] == "application/pdf"

    r_solv = cli_vec.get(f"/api/reportes/inmuebles/{inm_id}/solvencia/")
    assert r_solv.status_code == 200
    assert r_solv["Content-Type"] == "application/pdf"

    # Admin descarga Excel de morosidad
    r_xlsx = cli_adm.get("/api/reportes/morosidad.xlsx")
    assert r_xlsx.status_code == 200
    assert "spreadsheetml" in r_xlsx["Content-Type"]

