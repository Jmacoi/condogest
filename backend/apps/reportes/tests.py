from datetime import date
from decimal import Decimal
import importlib.util
from io import BytesIO

import pytest

requires_weasyprint = pytest.mark.skipif(
    importlib.util.find_spec("weasyprint") is None,
    reason="weasyprint no instalado en este entorno local",
)
from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import Workbook, load_workbook
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble
from apps.finanzas import services
from apps.pagos import services as pagos
from apps.reportes import pdf
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

D = Decimal
pytestmark = pytest.mark.django_db
PDF = "application/pdf"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def api(user, condo):
    c = APIClient()
    c.force_authenticate(user)
    c.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return c


@pytest.fixture
def emitido(admin, condo, inmuebles, nuevo_periodo, tasas):
    """Un aviso de 110.00 por inmueble (periodo 1 emitido)."""
    p = nuevo_periodo(1, [("400.00", "cuota_fija", {})])
    return services.generar_avisos_periodo(p.id, admin)


def assert_pdf(r):
    assert r.status_code == 200, getattr(r, "data", r.content[:200])
    assert r["Content-Type"] == PDF
    assert r.content.startswith(b"%PDF") and b"%%EOF" in r.content[-32:] and len(r.content) > 1500


# ----------------------------------------------------------------- PDF ------
@requires_weasyprint
def test_aviso_pdf(admin, condo, emitido):
    r = api(admin, condo).get(f"/api/reportes/avisos/{emitido[0].id}/pdf/")
    assert_pdf(r)


def test_aviso_contiene_desglose_y_equivalentes(emitido, condo):
    ctx = pdf.contexto_aviso(emitido[0])
    assert ctx["total"] == "110,00" and ctx["saldo"] == "110,00"
    assert ctx["equiv"]["ves"] == "4.015,00"  # 110 * 36.5
    assert ctx["equiv"]["otra_moneda"] == "EUR" and ctx["equiv"]["otra"] == "100,38"  # 110*36.5/40
    assert [c for c, _ in ctx["detalles"]] == ["Gasto", "Fondo de reserva"]


@requires_weasyprint
def test_recibo_solo_para_pagos_aprobados(admin, vecino, condo, emitido, inmuebles):
    pago = pagos.reportar_pago(inmuebles[0], vecino, date(2026, 1, 1), "zelle", "USD", "150.00")
    c = api(admin, condo)
    assert c.get(f"/api/reportes/pagos/{pago.id}/recibo/").status_code == 400
    pagos.aprobar_pago(pago.id, admin)
    assert_pdf(c.get(f"/api/reportes/pagos/{pago.id}/recibo/"))
    ctx = pdf.contexto_recibo(pago)
    assert ctx["excedente"] == "40,00" and ctx["aplicaciones"][0][2] == "110,00"


@requires_weasyprint
def test_solvencia_rechazada_con_deuda_y_emitida_sin_deuda(admin, vecino, condo, emitido, inmuebles):
    c = api(admin, condo)
    url = f"/api/reportes/inmuebles/{inmuebles[0].id}/solvencia/"
    assert c.get(url).status_code == 400
    pagos.aprobar_pago(pagos.reportar_pago(inmuebles[0], vecino, date(2026, 1, 1), "zelle", "USD", "110.00").id, admin)
    assert_pdf(c.get(url))
    assert c.get(f"/api/reportes/inmuebles/{inmuebles[1].id}/solvencia/").status_code == 400


# ------------------------------------------------------------ seguridad -----
@requires_weasyprint
def test_residente_solo_ve_su_inmueble_y_no_exporta(admin, condo, emitido, inmuebles):
    otro = Usuario.objects.create_user("otro@x.com", "x")
    MiembroCondominio.objects.create(usuario=otro, condominio=condo, rol=Rol.PROPIETARIO)
    ajeno = Inmueble.objects.create(condominio=condo, identificador="Z9", alicuota=D("0"), propietario=otro)
    c = api(inmuebles[0].propietario, condo)  # dueño de A1..A4
    assert_pdf(c.get(f"/api/reportes/avisos/{emitido[0].id}/pdf/"))
    c2 = api(otro, condo)
    assert c2.get(f"/api/reportes/avisos/{emitido[0].id}/pdf/").status_code == 403
    assert c2.get(f"/api/reportes/inmuebles/{ajeno.id}/solvencia/").status_code == 200
    for u in ("morosidad.xlsx", "gastos.xlsx", "pagos.xlsx"):
        assert c2.get(f"/api/reportes/{u}").status_code == 403


def test_aislamiento_entre_condominios(admin, condo, emitido):
    otro = Condominio.objects.create(nombre="Otro", rif="J-77")
    ajeno = Usuario.objects.create_user("ajeno@x.com", "x")
    MiembroCondominio.objects.create(usuario=ajeno, condominio=otro, rol=Rol.ADMINISTRADOR)
    assert api(ajeno, otro).get(f"/api/reportes/avisos/{emitido[0].id}/pdf/").status_code == 404
    assert api(ajeno, condo).get("/api/reportes/morosidad.xlsx").status_code == 403
    assert APIClient().get("/api/reportes/morosidad.xlsx").status_code == 401


# --------------------------------------------------------------- Excel ------
def hoja(r):
    assert r.status_code == 200 and r["Content-Type"] == XLSX
    return load_workbook(BytesIO(r.content)).active  # sin data_only: conserva fórmulas


def test_morosidad_xlsx_con_formulas_y_numeros_reales(admin, vecino, condo, emitido, inmuebles):
    pagos.aprobar_pago(pagos.reportar_pago(inmuebles[0], vecino, date(2026, 1, 1), "zelle", "USD", "10.00").id, admin)
    ws = hoja(api(admin, condo).get("/api/reportes/morosidad.xlsx"))
    assert ws.max_row == 6  # cabecera + 4 inmuebles + total
    assert ws["E2"].value == 100 and isinstance(ws["E2"].value, (int, float))  # 110 - 10
    assert ws["E2"].number_format == "#,##0.00"
    assert ws["E6"].value == "=SUM(E2:E5)"


def test_gastos_y_pagos_xlsx(admin, vecino, condo, emitido, inmuebles):
    ws = hoja(api(admin, condo).get("/api/reportes/gastos.xlsx"))
    assert ws["F2"].value == 400 and ws["F3"].value == "=SUM(F2:F2)"
    pagos.aprobar_pago(pagos.reportar_pago(inmuebles[0], vecino, date(2026, 1, 1), "zelle", "USD", "50.00").id, admin)
    ws = hoja(api(admin, condo).get("/api/reportes/pagos.xlsx"))
    assert ws["H2"].value == 50 and ws["H3"].value == "=SUM(H2:H2)"
    assert hoja(api(admin, condo).get(f"/api/reportes/gastos.xlsx?periodo={emitido[0].periodo_id}"))["F2"].value == 400


# ------------------------------------------------------------ importador ----
CAB = ["torre_o_zona", "identificador", "alicuota", "propietario_email", "propietario_nombre", "saldo_a_favor_inicial"]


def xlsx(filas, cab=CAB):
    wb = Workbook()
    ws = wb.active
    ws.append(cab)
    for f in filas:
        ws.append(f)
    buf = BytesIO()
    wb.save(buf)
    return SimpleUploadedFile("inm.xlsx", buf.getvalue(), content_type=XLSX)


def subir(user, condo, archivo):
    return api(user, condo).post("/api/inmuebles/importar/", {"archivo": archivo}, format="multipart")


def test_importar_valido(admin, condo):
    r = subir(admin, condo, xlsx([["T1", "1A", 50.5, "a@x.com", "Ana", 25.5], ["T1", "1B", 49.5, "b@x.com", "Beto", None]]))
    assert r.status_code == 201 and r.data["creados"] == 2
    i = Inmueble.objects.get(condominio=condo, identificador="1A")
    assert i.alicuota == D("50.50000") and i.saldo_a_favor_base == D("25.50") and i.propietario.email == "a@x.com"
    assert not i.propietario.has_usable_password()
    assert Inmueble.objects.get(identificador="1B").saldo_a_favor_base == 0


def test_importar_rollback_atomico_con_errores(admin, condo):
    filas = [["T1", "1A", 10, "ok@x.com", "Ok", 0], ["T1", "1B", "abc", "x@x.com", "", 0], ["T1", "1A", 5, "d@x.com", "", 0],
             ["T1", "1C", 5, "no-es-email", "", 0], ["T1", "1D", 5, "z@x.com", "", -3]]
    r = subir(admin, condo, xlsx(filas))
    assert r.status_code == 400
    errores = " | ".join(r.data["errores"])
    assert "Fila 3" in errores and "Fila 4" in errores and "duplicado" in errores and "Fila 5" in errores and "Fila 6" in errores
    assert Inmueble.objects.count() == 0 and not Usuario.objects.filter(email="ok@x.com").exists()


def test_importar_columnas_faltantes_y_archivo_invalido(admin, condo):
    r = subir(admin, condo, xlsx([["1A", 10]], cab=["identificador", "alicuota"]))
    assert r.status_code == 400 and "propietario_email" in r.data["errores"][0]
    r = subir(admin, condo, SimpleUploadedFile("x.xlsx", b"no soy un excel"))
    assert r.status_code == 400 and "válido" in r.data["errores"][0]


def test_importar_duplicado_contra_bd_y_alicuotas_mayores_a_100(admin, condo, inmuebles):
    r = subir(admin, condo, xlsx([["", "A1", 1, "n@x.com", "", 0]]))
    assert r.status_code == 400 and "duplicado" in r.data["errores"][0]
    r = subir(admin, condo, xlsx([["", "NUEVO", 10, "n@x.com", "", 0]]))  # 4*25 existentes + 10
    assert r.status_code == 400 and "supera 100" in r.data["errores"][0]
    assert Inmueble.objects.filter(condominio=condo).count() == 4


def test_importar_solo_administradores(vecino, condo):
    assert subir(vecino, condo, xlsx([["", "1A", 10, "a@x.com", "", 0]])).status_code == 403

