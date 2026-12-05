from datetime import date, timedelta
from decimal import Decimal

import pytest
from rest_framework.test import APIClient

from apps.condominios.models import GrupoInmueble, Inmueble
from apps.finanzas.estadisticas import calcular_widgets
from apps.finanzas.models import AvisoCobro, Gasto, Periodo
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.services import aprobar_pago, reportar_pago

pytestmark = pytest.mark.django_db
D = Decimal


def _api(user, condo):
    c = APIClient()
    c.force_authenticate(user)
    c.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return c


def test_grupos_jerarquicos_y_filtros_inmuebles(admin, vecino, condo):
    cli = _api(admin, condo)
    # Residente no puede crear categorías
    assert _api(vecino, condo).post("/api/grupos-inmuebles/", {"nombre": "X", "tipo": "torre"}, format="json").status_code == 403

    r_edif = cli.post("/api/grupos-inmuebles/", {"nombre": "Edificio Norte", "tipo": "edificio"}, format="json")
    assert r_edif.status_code == 201
    edif_id = r_edif.data["id"]

    r_piso = cli.post(
        "/api/grupos-inmuebles/",
        {"nombre": "Piso 4", "tipo": "piso", "padre": edif_id},
        format="json",
    )
    assert r_piso.status_code == 201
    assert r_piso.data["ruta_completa"] == "Edificio Norte / Piso 4"
    piso_id = r_piso.data["id"]

    # Evitar ciclo al editar padre
    r_ciclo = cli.patch(f"/api/grupos-inmuebles/{edif_id}/", {"padre": piso_id}, format="json")
    assert r_ciclo.status_code == 400

    # Crear 2 inmuebles: uno en Piso 4 (apartamento) y otro sin grupo (local comercial)
    r_i1 = cli.post(
        "/api/inmuebles/",
        {
            "identificador": "4-A",
            "tipo_unidad": "apartamento",
            "grupo": piso_id,
            "piso_o_nivel": "4",
            "alicuota": "60.00000",
            "propietario_email": "p4a@condo.ve",
            "propietario_nombre": "Ana",
        },
        format="json",
    )
    assert r_i1.status_code == 201
    assert r_i1.data["grupo_nombre"] == "Edificio Norte / Piso 4"

    r_i2 = cli.post(
        "/api/inmuebles/",
        {
            "identificador": "L-01",
            "tipo_unidad": "local_comercial",
            "alicuota": "40.00000",
            "propietario_email": "local@condo.ve",
            "propietario_nombre": "Comercio",
        },
        format="json",
    )
    assert r_i2.status_code == 201

    # Filtrar por Edificio Norte (padre) debe incluir los inmuebles de su hijo Piso 4
    r_filt_edif = cli.get(f"/api/inmuebles/?grupo={edif_id}")
    assert r_filt_edif.status_code == 200
    assert [i["identificador"] for i in r_filt_edif.data] == ["4-A"]

    # Filtrar por tipo_unidad=local_comercial
    r_filt_tipo = cli.get("/api/inmuebles/?tipo_unidad=local_comercial")
    assert r_filt_tipo.status_code == 200
    assert [i["identificador"] for i in r_filt_tipo.data] == ["L-01"]


def test_reparto_gasto_exclusivo_por_grupo_jerarquico(admin, condo, vecino):
    condo.porcentaje_fondo_reserva = D("0.00")
    condo.save()

    edif_a = GrupoInmueble.objects.create(condominio=condo, nombre="Edificio A", tipo=GrupoInmueble.Tipo.EDIFICIO)
    piso_1 = GrupoInmueble.objects.create(condominio=condo, nombre="Piso 1", tipo=GrupoInmueble.Tipo.PISO, padre=edif_a)
    edif_b = GrupoInmueble.objects.create(condominio=condo, nombre="Edificio B", tipo=GrupoInmueble.Tipo.EDIFICIO)

    i1 = Inmueble.objects.create(condominio=condo, identificador="A-1", grupo=piso_1, alicuota=D("10"), propietario=vecino)
    i2 = Inmueble.objects.create(condominio=condo, identificador="A-2", grupo=edif_a, alicuota=D("30"), propietario=vecino)
    i3 = Inmueble.objects.create(condominio=condo, identificador="B-1", grupo=edif_b, alicuota=D("60"), propietario=vecino)

    p = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    # Gasto de $100 solo para Edificio A (incluye Piso 1): i1=10/(10+30)=25%, i2=30/40=75%, i3=0
    Gasto.objects.create(
        condominio=condo,
        periodo=p,
        categoria="Ascensor Edificio A",
        monto_base=D("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
        grupo_objetivo=edif_a,
    )
    avisos = generar_avisos_periodo(p.id, admin)
    por_inm = {a.inmueble_id: a.monto_total_base for a in avisos}
    assert por_inm == {i1.id: D("25.00"), i2.id: D("75.00")}
    assert i3.id not in por_inm


def test_estadisticas_modulares_aging_y_preferencias(admin, vecino, condo, tasas):
    edif = GrupoInmueble.objects.create(condominio=condo, nombre="Torre Este", tipo=GrupoInmueble.Tipo.TORRE)
    i1 = Inmueble.objects.create(
        condominio=condo, identificador="E-1", grupo=edif, tipo_unidad="apartamento", alicuota=D("50"), propietario=vecino
    )
    i2 = Inmueble.objects.create(
        condominio=condo, identificador="L-1", tipo_unidad="local_comercial", alicuota=D("50"), propietario=vecino
    )

    p1 = Periodo.objects.create(condominio=condo, anio=2026, mes=1)
    Gasto.objects.create(condominio=condo, periodo=p1, categoria="Mantenimiento", monto_base=D("200.00"), tipo_reparto="alicuota")
    avisos = generar_avisos_periodo(p1.id, admin)

    # Ajustar fechas de vencimiento para probar Aging Report (15 días vencido y 75 días vencido)
    hoy = date(2026, 6, 1)
    a1 = next(a for a in avisos if a.inmueble_id == i1.id)
    a2 = next(a for a in avisos if a.inmueble_id == i2.id)
    AvisoCobro.objects.filter(pk=a1.id).update(fecha_vencimiento=hoy - timedelta(days=15))
    AvisoCobro.objects.filter(pk=a2.id).update(fecha_vencimiento=hoy - timedelta(days=75))

    # Pago parcial sobre i1 por $50 (de $110 con 10% fondo reserva)
    pago = reportar_pago(i1, vecino, date(2026, 1, 1), "zelle", "USD", D("50.00"), referencia="Z-STAT-1")
    aprobar_pago(pago.id, admin)

    widgets = calcular_widgets(condo, fecha=hoy)
    assert widgets["kpi_fondo_reserva"]["acumulado_base"] == "20.00"
    assert widgets["chart_metodos_pago"][0]["metodo"] == "zelle"
    assert widgets["chart_metodos_pago"][0]["total_base"] == "50.00"

    rangos = {r["id"]: r["monto_base"] for r in widgets["table_antiguedad_saldos"]["rangos"]}
    assert rangos["d_1_30"] == "60.00"
    assert rangos["d_61_90"] == "110.00"

    # Preferencias de dashboard persistidas por usuario/condominio
    cli = _api(admin, condo)
    r_put = cli.put(
        "/api/estadisticas/preferencias/",
        {
            "layout": [
                {"id": "table_antiguedad_saldos", "visible": True, "size": "lg"},
                {"id": "kpi_tasas_bcv", "visible": False, "size": "sm"},
            ]
        },
        format="json",
    )
    assert r_put.status_code == 200
    assert r_put.data["layout"][0]["id"] == "table_antiguedad_saldos"
    assert r_put.data["layout"][1]["visible"] is False

    r_widgets = cli.get("/api/estadisticas/widgets/")
    assert r_widgets.status_code == 200
    assert "table_antiguedad_saldos" in r_widgets.data["widgets"]
    assert "kpi_tasas_bcv" not in r_widgets.data["widgets"]
