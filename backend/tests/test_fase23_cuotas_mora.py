from datetime import date, timedelta
from decimal import Decimal
from io import BytesIO

from openpyxl import load_workbook
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.core.models import PoliticaCobranza
from apps.finanzas.models import AvisoCobro, Gasto, Periodo
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_cuota_extraordinaria_independiente_en_mismo_mes():
    admin = Usuario.objects.create_user(email="f23_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res = Usuario.objects.create_user(email="f23_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    condo = Condominio.objects.create(
        nombre="Condo Cuotas", rif="J-95000001-1", moneda_base=Moneda.USD, porcentaje_fondo_reserva=Decimal("0.00")
    )
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    Inmueble.objects.create(condominio=condo, identificador="Apto 1-A", alicuota="100.00000", propietario=res)

    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # 1. Crear periodo ordinario 12/2026 -> 201
    r_ord = client.post("/api/periodos/", {"anio": 2026, "mes": 12, "tipo_cuota": "ordinaria"}, format="json", **hdr)
    assert r_ord.status_code == 201, r_ord.data

    # 2. Segundo ordinario mismo mes -> 400
    r_ord_dup = client.post("/api/periodos/", {"anio": 2026, "mes": 12, "tipo_cuota": "ordinaria"}, format="json", **hdr)
    assert r_ord_dup.status_code == 400

    # 3. Cuota extraordinaria en el MISMO mes 12/2026 -> 201 sin bloquear el ordinario
    r_ext = client.post(
        "/api/periodos/",
        {"anio": 2026, "mes": 12, "tipo_cuota": "extraordinaria", "titulo": "Pintura de Fachada"},
        format="json",
        **hdr,
    )
    assert r_ext.status_code == 201, r_ext.data
    assert r_ext.data["tipo_cuota"] == "extraordinaria"
    assert r_ext.data["titulo"] == "Pintura de Fachada"

    # Emitir ambos periodos sin colisión de numero_recibo
    p_ord = Periodo.objects.get(id=r_ord.data["id"])
    p_ext = Periodo.objects.get(id=r_ext.data["id"])
    Gasto.objects.create(
        condominio=condo, periodo=p_ord, categoria="Agua", monto_base=Decimal("100.00"), tipo_reparto="alicuota"
    )
    Gasto.objects.create(
        condominio=condo, periodo=p_ext, categoria="Pintura", monto_base=Decimal("200.00"), tipo_reparto="alicuota"
    )
    av_ord = generar_avisos_periodo(p_ord.id, admin, notificar=False)
    av_ext = generar_avisos_periodo(p_ext.id, admin, notificar=False)
    assert len(av_ord) == 1 and av_ord[0].tipo_cuota == Periodo.TipoCuota.ORDINARIA
    assert len(av_ext) == 1 and av_ext[0].tipo_cuota == Periodo.TipoCuota.EXTRAORDINARIA
    assert av_ext[0].numero_recibo.startswith("E202612-")


@pytest.mark.django_db
def test_mora_idempotente_y_descuento_pronto_pago():
    admin = Usuario.objects.create_user(email="f23_mora_adm@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res1 = Usuario.objects.create_user(email="f23_mora_r1@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res2 = Usuario.objects.create_user(email="f23_mora_r2@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    condo = Condominio.objects.create(
        nombre="Condo Mora PP", rif="J-95000002-2", moneda_base=Moneda.USD, porcentaje_fondo_reserva=Decimal("0.00")
    )
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res1, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=res2, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm_moroso = Inmueble.objects.create(condominio=condo, identificador="Apto 1-A", alicuota="50.00000", propietario=res1)
    inm_pp = Inmueble.objects.create(condominio=condo, identificador="Apto 2-B", alicuota="50.00000", propietario=res2)

    PoliticaCobranza.objects.create(
        condominio=condo,
        dias_gracia_morosidad=5,
        tasa_mora_mensual_pct=Decimal("5.00"),
        descuento_pronto_pago_pct=Decimal("10.00"),
        dias_pronto_pago=10,
    )

    # Aviso vencido hace 20 días -> aplica 5% de mora (5.00 sobre 100.00 -> 105.00)
    p_viejo = Periodo.objects.create(condominio=condo, anio=2025, mes=10, estado=Periodo.Estado.EMITIDO)
    av_vencido = AvisoCobro.objects.create(
        condominio=condo,
        inmueble=inm_moroso,
        periodo=p_viejo,
        numero_recibo="202510-0001",
        monto_total_base=Decimal("100.00"),
        fecha_vencimiento=date.today() - timedelta(days=20),
    )

    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    r_m1 = client.post("/api/morosidad/aplicar-mora/", {}, format="json", **hdr)
    assert r_m1.status_code == 200, r_m1.data
    assert r_m1.data["aplicados"] == 1
    assert r_m1.data["total_recargo_base"] == "5.00"

    av_vencido.refresh_from_db()
    assert av_vencido.monto_recargo_mora_base == Decimal("5.00")
    assert av_vencido.monto_total_base == Decimal("105.00")

    # Idempotencia: segunda llamada no vuelve a aplicar recargo
    r_m2 = client.post("/api/morosidad/aplicar-mora/", {}, format="json", **hdr)
    assert r_m2.status_code == 200
    assert r_m2.data["aplicados"] == 0
    av_vencido.refresh_from_db()
    assert av_vencido.monto_total_base == Decimal("105.00")

    # Verificar que morosidad.xlsx refleja columna Recargo Mora y Deuda Neta
    r_xl = client.get("/api/reportes/morosidad.xlsx", **hdr)
    assert r_xl.status_code == 200
    wb = load_workbook(BytesIO(r_xl.content))
    ws = wb.active
    headers = [cell.value for cell in ws[1]]
    assert any("Recargo Mora" in str(h) for h in headers)

    # Pronto pago: aviso de 100.00 en 12/2026, residente paga 90.00 el día 5 -> 10% descuento automático y queda PAGADO
    p_actual = Periodo.objects.create(condominio=condo, anio=2026, mes=12, estado=Periodo.Estado.EMITIDO)
    av_pp = AvisoCobro.objects.create(
        condominio=condo,
        inmueble=inm_pp,
        periodo=p_actual,
        numero_recibo="202612-0001",
        monto_total_base=Decimal("100.00"),
        fecha_vencimiento=date(2026, 12, 20),
    )
    pago_pp = Pago.objects.create(
        condominio=condo,
        inmueble=inm_pp,
        usuario_reporta=res2,
        fecha_pago=date(2026, 12, 5),
        metodo=Pago.Metodo.ZELLE,
        referencia="PP-2026-1",
        moneda_original=Pago.MonedaOriginal.USD,
        monto_original=Decimal("90.00"),
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("90.00"),
    )
    aprobar_pago(pago_pp.id, admin, notificar=False)

    av_pp.refresh_from_db()
    assert av_pp.monto_descuento_pronto_pago_base == Decimal("10.00")
    assert av_pp.monto_total_base == Decimal("90.00")
    assert av_pp.monto_pagado_base == Decimal("90.00")
    assert av_pp.estado == AvisoCobro.Estado.PAGADO

    # Portal residente expone politica_pronto_pago
    client.force_authenticate(user=res2)
    r_res = client.get("/api/residente/resumen/", **hdr)
    assert r_res.status_code == 200
    assert r_res.data["politica_pronto_pago"]["descuento_pronto_pago_pct"] == "10.00"
    assert r_res.data["politica_pronto_pago"]["dias_pronto_pago"] == 10
