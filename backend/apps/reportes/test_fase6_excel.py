from decimal import Decimal
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from openpyxl import load_workbook
from rest_framework.test import APIClient

from apps.condominios.importador import COLUMNAS
from apps.condominios.models import Inmueble

pytestmark = pytest.mark.django_db
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _api(user, condo):
    c = APIClient()
    c.force_authenticate(user)
    c.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return c


def test_plantilla_inmuebles_descargable_y_reimportable(admin, vecino, condo):
    # Residente no puede descargar la plantilla de importación administrativa
    assert _api(vecino, condo).get("/api/inmuebles/plantilla.xlsx").status_code == 403

    r = _api(admin, condo).get("/api/inmuebles/plantilla.xlsx")
    assert r.status_code == 200
    assert r["Content-Type"] == XLSX

    wb = load_workbook(BytesIO(r.content))
    assert wb.sheetnames == ["Inmuebles", "Instrucciones"]
    ws = wb["Inmuebles"]
    cabecera = [ws.cell(row=1, column=i).value for i in range(1, len(COLUMNAS) + 1)]
    assert cabecera == COLUMNAS
    assert len(ws.data_validations.dataValidation) == 2

    # Llenar 2 filas directamente sobre la plantilla descargada y re-importarla
    ws.append(["Torre Norte", "P1-A", 40.0, "norte1@condo.ve", "Luis Pérez", 15.5])
    ws.append(["Torre Norte", "P1-B", 60.0, "norte2@condo.ve", "Elena Ruiz", 0])
    buf = BytesIO()
    wb.save(buf)

    archivo = SimpleUploadedFile("plantilla-llena.xlsx", buf.getvalue(), content_type=XLSX)
    r_imp = _api(admin, condo).post("/api/inmuebles/importar/", {"archivo": archivo}, format="multipart")
    assert r_imp.status_code == 201
    assert r_imp.data["creados"] == 2
    assert Inmueble.objects.filter(condominio=condo).count() == 2
    assert Inmueble.objects.get(condominio=condo, identificador="P1-A").saldo_a_favor_base == Decimal("15.50")


def test_inmuebles_xlsx_exportacion_corporativa(admin, vecino, condo, inmuebles):
    assert _api(vecino, condo).get("/api/reportes/inmuebles.xlsx").status_code == 403

    r = _api(admin, condo).get("/api/reportes/inmuebles.xlsx")
    assert r.status_code == 200
    assert r["Content-Type"] == XLSX

    wb = load_workbook(BytesIO(r.content))
    assert "Inmuebles" in wb.sheetnames and "Resumen" in wb.sheetnames
    ws = wb["Inmuebles"]
    assert ws.max_row == 6  # cabecera + 4 inmuebles + total
    assert ws["E6"].value == "=SUM(E2:E5)"
    assert ws["F6"].value == "=SUM(F2:F5)"
    assert ws["G6"].value == "=SUM(G2:G5)"
    assert ws.auto_filter.ref == "A1:H5"
    assert wb["Resumen"]["B3"].value == condo.nombre
