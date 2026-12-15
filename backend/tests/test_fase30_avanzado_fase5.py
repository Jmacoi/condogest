"""Pruebas de Fase 5: Convenios de Pago, Presupuesto Anual y Pre-conciliación Bancaria."""

from datetime import date
from decimal import Decimal
import io

from django.core.files.uploadedfile import SimpleUploadedFile
import openpyxl
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.finanzas.models import Gasto, Periodo
from apps.pagos.models import Pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db


def _setup_condo_y_usuarios(suffix="f5"):
    admin = Usuario.objects.create_user(
        email=f"admin_{suffix}@test.com", password="Password123!", nombre_completo="Admin F5"
    )
    residente = Usuario.objects.create_user(
        email=f"res_{suffix}@test.com", password="Password123!", nombre_completo="Residente F5"
    )
    condo = Condominio.objects.create(nombre=f"Residencias {suffix}", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO)
    inm = Inmueble.objects.create(
        condominio=condo,
        identificador="A-101",
        alicuota=Decimal("100.0000"),
        propietario=residente,
        deuda_inicial_base=Decimal("100.00"),
    )
    c_admin = APIClient()
    c_admin.force_authenticate(user=admin)
    c_admin.defaults["HTTP_X_CONDOMINIO_ID"] = str(condo.id)

    c_res = APIClient()
    c_res.force_authenticate(user=residente)
    c_res.defaults["HTTP_X_CONDOMINIO_ID"] = str(condo.id)
    return condo, admin, residente, inm, c_admin, c_res


def test_convenio_pago_cuotas_exactas_abono_y_cumplimiento():
    condo, admin, residente, inm, c_admin, c_res = _setup_condo_y_usuarios("conv")

    # Residente no puede crear convenios
    r_forbid = c_res.post(
        "/api/convenios/",
        {"inmueble": str(inm.id), "num_cuotas": 3},
        format="json",
    )
    assert r_forbid.status_code == 403

    # Admin crea convenio tomando deuda actual (100.00) en 3 cuotas -> 33.33 + 33.33 + 33.34
    r_create = c_admin.post(
        "/api/convenios/",
        {"inmueble": str(inm.id), "num_cuotas": 3, "frecuencia_dias": 30, "fecha_inicio": "2026-06-01"},
        format="json",
    )
    assert r_create.status_code == 201, r_create.data
    conv = r_create.data
    assert conv["deuda_acordada_base"] == "100.00"
    cuotas = conv["cuotas"]
    assert len(cuotas) == 3
    assert [c["monto_base"] for c in cuotas] == ["33.33", "33.33", "33.34"]

    # No permite duplicar convenio activo en el mismo inmueble
    r_dup = c_admin.post(
        "/api/convenios/",
        {"inmueble": str(inm.id), "num_cuotas": 2},
        format="json",
    )
    assert r_dup.status_code == 400

    # Residente puede consultar su propio convenio
    r_list_res = c_res.get("/api/convenios/")
    assert r_list_res.status_code == 200
    assert len(r_list_res.data) == 1

    # Abono parcial (50.00) con registro contable directo -> cubre cuota 1 completa y deja cuota 2 parcial
    r_ab1 = c_admin.post(
        f"/api/convenios/{conv['id']}/abonar/",
        {
            "monto_base": "50.00",
            "metodo": "efectivo_usd",
            "referencia": "CONV-01",
            "registrar_pago_contable": True,
        },
        format="json",
    )
    assert r_ab1.status_code == 200, r_ab1.data
    assert r_ab1.data["pago_id"] is not None
    assert r_ab1.data["convenio"]["estado"] == "activo"
    estados_cuotas = [c["estado"] for c in r_ab1.data["convenio"]["cuotas"]]
    assert estados_cuotas == ["pagada", "parcial", "pendiente"]

    # Abono final (50.00) -> completa todas las cuotas y marca convenio CUMPLIDO
    r_ab2 = c_admin.post(
        f"/api/convenios/{conv['id']}/abonar/",
        {
            "monto_base": "50.00",
            "metodo": "efectivo_usd",
            "referencia": "CONV-02",
            "registrar_pago_contable": True,
        },
        format="json",
    )
    assert r_ab2.status_code == 200, r_ab2.data
    assert r_ab2.data["convenio"]["estado"] == "cumplido"
    inm.refresh_from_db()
    assert inm.deuda_inicial_base == Decimal("0.00")


def test_presupuesto_anual_vs_ejecutado_excluye_anulados_y_detecta_excedidos():
    condo, admin, residente, inm, c_admin, _ = _setup_condo_y_usuarios("presup")

    # Configurar partidas presupuestarias para 2026
    r1 = c_admin.post(
        "/api/presupuesto/",
        {"anio": 2026, "categoria": "Mantenimiento", "monto_presupuestado_base": "500.00"},
        format="json",
    )
    assert r1.status_code == 201
    r2 = c_admin.post(
        "/api/presupuesto/",
        {"anio": 2026, "categoria": "Vigilancia", "monto_presupuestado_base": "1000.00"},
        format="json",
    )
    assert r2.status_code == 201

    p1 = Periodo.objects.create(condominio=condo, anio=2026, mes=1)
    Gasto.objects.create(
        condominio=condo,
        periodo=p1,
        categoria="Mantenimiento",
        descripcion="Bomba de agua",
        monto_base=Decimal("650.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    # Gasto anulado no debe sumar al ejecutado
    Gasto.objects.create(
        condominio=condo,
        periodo=p1,
        categoria="Vigilancia",
        descripcion="Factura anulada",
        monto_base=Decimal("900.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
        anulado=True,
    )
    # Gasto no presupuestado aparece igual con presupuestado=0 y alerta_excedido=True
    Gasto.objects.create(
        condominio=condo,
        periodo=p1,
        categoria="Jardinería",
        descripcion="Poda",
        monto_base=Decimal("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )

    resp = c_admin.get("/api/presupuesto/?anio=2026")
    assert resp.status_code == 200
    d = resp.data
    assert d["total_presupuestado_base"] == "1500.00"
    assert d["total_ejecutado_base"] == "750.00"
    assert d["diferencia_total_base"] == "750.00"
    assert d["categorias_excedidas"] == 2  # Mantenimiento (650 > 500) y Jardinería (100 > 0)

    by_cat = {item["categoria"]: item for item in d["items"]}
    assert by_cat["Mantenimiento"]["alerta_excedido"] is True
    assert by_cat["Mantenimiento"]["diferencia_base"] == "-150.00"
    assert by_cat["Vigilancia"]["ejecutado_base"] == "0.00"
    assert by_cat["Vigilancia"]["alerta_excedido"] is False
    assert by_cat["Jardinería"]["alerta_excedido"] is True


def test_preconciliacion_extracto_csv_y_aprobacion_en_lote():
    condo, admin, residente, inm, c_admin, _ = _setup_condo_y_usuarios("ext_csv")

    p_exacto = Pago.objects.create(
        condominio=condo,
        inmueble=inm,
        usuario_reporta=residente,
        fecha_pago=date(2026, 6, 10),
        metodo=Pago.Metodo.ZELLE,
        referencia="000987654",
        moneda_original="USD",
        monto_original=Decimal("40.00"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("40.00"),
        estado=Pago.Estado.POR_VALIDAR,
    )
    p_probable = Pago.objects.create(
        condominio=condo,
        inmueble=inm,
        usuario_reporta=residente,
        fecha_pago=date(2026, 6, 11),
        metodo=Pago.Metodo.ZELLE,
        referencia="OTRA-REF",
        moneda_original="USD",
        monto_original=Decimal("25.50"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("25.50"),
        estado=Pago.Estado.POR_VALIDAR,
    )
    Pago.objects.create(
        condominio=condo,
        inmueble=inm,
        usuario_reporta=residente,
        fecha_pago=date(2026, 6, 5),
        metodo=Pago.Metodo.ZELLE,
        referencia="YAAPROB99",
        moneda_original="USD",
        monto_original=Decimal("15.00"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("15.00"),
        estado=Pago.Estado.APROBADO,
        validado_por=admin,
    )

    csv_content = (
        "Fecha;Referencia;Descripcion;Monto\n"
        "2026-06-10;987654;Zelle A-101;40,00\n"
        "2026-06-12;SINREF123;Zelle monto igual;25,50\n"
        "2026-06-05;YAAPROB99;Ya conciliado;15,00\n"
        "2026-06-14;DESCONOCIDO;Transferencia sin reporte;80,00\n"
        "2026-06-14;COMISION;Debito bancario;-5,00\n"
    ).encode("utf-8")
    archivo = SimpleUploadedFile("extracto_junio.csv", csv_content, content_type="text/csv")

    resp = c_admin.post("/api/conciliacion/extracto/", {"archivo": archivo}, format="multipart")
    assert resp.status_code == 200, resp.data
    assert resp.data["total_creditos_extracto"] == 4
    assert resp.data["coincidencias_exactas"] == 1
    assert resp.data["coincidencias_probables"] == 1
    assert resp.data["ya_aprobados"] == 1
    assert resp.data["sin_coincidencia"] == 1

    exact_row = next(r for r in resp.data["resultados"] if r["estado_match"] == "exacta")
    assert exact_row["pago_id"] == str(p_exacto.id)
    prob_row = next(r for r in resp.data["resultados"] if r["estado_match"] == "probable")
    assert prob_row["pago_id"] == str(p_probable.id)

    # Aprobar en lote el pago exacto
    r_lote = c_admin.post(
        "/api/conciliacion/aprobar-lote/",
        {"pago_ids": [str(p_exacto.id)]},
        format="json",
    )
    assert r_lote.status_code == 200, r_lote.data
    assert r_lote.data["aprobados"] == 1
    assert r_lote.data["errores"] == []
    p_exacto.refresh_from_db()
    assert p_exacto.estado == Pago.Estado.APROBADO
    inm.refresh_from_db()
    assert inm.deuda_inicial_base == Decimal("60.00")


def test_preconciliacion_extracto_excel_xlsx():
    condo, admin, residente, inm, c_admin, _ = _setup_condo_y_usuarios("ext_xlsx")
    Pago.objects.create(
        condominio=condo,
        inmueble=inm,
        usuario_reporta=residente,
        fecha_pago=date(2026, 6, 15),
        metodo=Pago.Metodo.ZELLE,
        referencia="XLSX-777",
        moneda_original="USD",
        monto_original=Decimal("55.00"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("55.00"),
        estado=Pago.Estado.POR_VALIDAR,
    )

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.append(["Fecha", "Referencia", "Concepto", "Credito"])
    ws.append([date(2026, 6, 15), "XLSX-777", "Pago Excel", 55.00])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)

    archivo = SimpleUploadedFile(
        "banco.xlsx",
        buf.read(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    resp = c_admin.post("/api/conciliacion/extracto/", {"archivo": archivo}, format="multipart")
    assert resp.status_code == 200, resp.data
    assert resp.data["coincidencias_exactas"] == 1
