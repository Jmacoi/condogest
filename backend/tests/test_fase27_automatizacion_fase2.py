from datetime import date, time, timedelta
from decimal import Decimal

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.comunidad.models import AreaComun, ReservaAreaComun
from apps.condominios.models import Condominio, CuentaBancariaCondominio, Inmueble
from apps.core.models import AuditLog, PoliticaCobranza
from apps.finanzas.models import AvisoCobro, Gasto, MovimientoCuenta, Periodo, TasaCambio
from apps.finanzas.services import aplicar_recargo_mora_condominio, generar_avisos_periodo
from apps.finanzas.tasks import aplicar_mora_mensual_task
from apps.finanzas.tesoreria import calcular_saldo_cuenta, calcular_saldo_fondo_reserva, registrar_movimiento_fondo_reserva
from apps.nomina.models import Empleado
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


def _auth_client(user, condo):
    client = APIClient()
    client.force_authenticate(user=user)
    client.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return client


@pytest.fixture
def escenario_fase2(db):
    cache.clear()
    TasaCambio.objects.get_or_create(
        fecha=date(2026, 5, 1),
        moneda="USD",
        fuente="BCV",
        defaults={"tasa_ves": Decimal("50.0000")},
    )
    condo = Condominio.objects.create(
        nombre="Res. Fase 2",
        rif="J-66622233-4",
        moneda_base="USD",
        porcentaje_fondo_reserva=Decimal("10.00"),
        dia_vencimiento=5,
    )
    admin = Usuario.objects.create_user(email="admin_f2@test.com", password="Password123!", nombre_completo="Admin F2")
    vecino = Usuario.objects.create_user(email="vecino_f2@test.com", password="Password123!", nombre_completo="Vecino F2")

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm1 = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="1-A",
        alicuota=Decimal("100.00000"),
        propietario=vecino,
    )
    cta_zelle = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Zelle Principal",
        tipo=CuentaBancariaCondominio.TipoCuenta.ZELLE,
        titular="Condominio Res. Fase 2",
        numero_o_dato="pagos@resfase2.com",
        activa=True,
    )
    return {"condo": condo, "admin": admin, "vecino": vecino, "inm1": inm1, "cta_zelle": cta_zelle}


def test_nomina_conectada_con_tesoreria_y_anulacion(escenario_fase2):
    condo = escenario_fase2["condo"]
    admin = escenario_fase2["admin"]
    cta_zelle = escenario_fase2["cta_zelle"]

    emp = Empleado.objects.create(
        condominio=condo,
        nombre_completo="Carlos Vigilante",
        cargo=Empleado.Cargo.VIGILANCIA,
        salario_mensual_base=Decimal("200.00"),
    )
    cli = _auth_client(admin, condo)

    r_pay = cli.post(
        "/api/nomina/pagos/",
        {
            "empleado": str(emp.id),
            "fecha_pago": "2026-05-15",
            "concepto": "1ra Quincena Mayo",
            "metodo": "zelle",
            "moneda_original": "USD",
            "monto_original": "100.00",
            "referencia": "NOM-001",
            "cuenta_id": str(cta_zelle.id),
        },
        format="json",
    )
    assert r_pay.status_code == 201, r_pay.data
    assert calcular_saldo_cuenta(cta_zelle)["saldo_base"] == Decimal("-100.00")
    assert MovimientoCuenta.objects.filter(pago_nomina_id=r_pay.data["id"], estado="activo").exists()

    # Al anular el pago de nómina, también se anula el egreso en Tesorería
    r_an = cli.post(
        f"/api/nomina/pagos/{r_pay.data['id']}/anular/",
        {"motivo": "Error de monto"},
        format="json",
    )
    assert r_an.status_code == 200
    assert calcular_saldo_cuenta(cta_zelle)["saldo_base"] == Decimal("0.00")


def test_fondo_reserva_con_cuenta_sincroniza_tesoreria(escenario_fase2):
    condo = escenario_fase2["condo"]
    admin = escenario_fase2["admin"]
    cta_zelle = escenario_fase2["cta_zelle"]

    registrar_movimiento_fondo_reserva(
        condominio=condo,
        tipo="aporte",
        monto_base=Decimal("250.00"),
        fecha_mov=date(2026, 5, 2),
        concepto="Aporte inicial fondo",
        usuario=admin,
        cuenta=cta_zelle,
    )
    assert calcular_saldo_fondo_reserva(condo)["saldo_base"] == Decimal("250.00")
    assert calcular_saldo_cuenta(cta_zelle)["saldo_base"] == Decimal("250.00")

    registrar_movimiento_fondo_reserva(
        condominio=condo,
        tipo="retiro",
        monto_base=Decimal("50.00"),
        fecha_mov=date(2026, 5, 3),
        concepto="Reparación bomba",
        usuario=admin,
        cuenta=cta_zelle,
    )
    assert calcular_saldo_fondo_reserva(condo)["saldo_base"] == Decimal("200.00")
    assert calcular_saldo_cuenta(cta_zelle)["saldo_base"] == Decimal("200.00")


def test_mora_mensual_recurrente_y_tarea_celery(escenario_fase2):
    condo = escenario_fase2["condo"]
    admin = escenario_fase2["admin"]
    inm1 = escenario_fase2["inm1"]

    PoliticaCobranza.objects.create(
        condominio=condo,
        dias_gracia_morosidad=5,
        tasa_mora_mensual_pct=Decimal("5.00"),
    )
    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=3)
    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Agua",
        monto_base=Decimal("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    generar_avisos_periodo(periodo.id, admin, notificar=False)
    aviso = AvisoCobro.objects.get(inmueble=inm1, periodo=periodo)
    # Vence 2026-03-05, monto 110.00 (100 + 10 FR)
    assert aviso.monto_total_base == Decimal("110.00")

    # Ciclo 1: 2026-03-20 (vencido + 5 días de gracia) -> aplica 5% = 5.50
    r1 = aplicar_recargo_mora_condominio(condo, admin, fecha_ref=date(2026, 3, 20))
    assert r1["aplicados"] == 1
    assert r1["total_recargo_base"] == "5.50"

    # Re-ejecutar 10 días después (dentro del ciclo de 30 días) -> idempotente (0 aplicados)
    r_dup = aplicar_recargo_mora_condominio(condo, admin, fecha_ref=date(2026, 3, 30))
    assert r_dup["aplicados"] == 0

    # Ciclo 2: 31 días después (2026-04-20) -> aplica 5% sobre saldo 115.50 = 5.78
    r2 = aplicar_recargo_mora_condominio(condo, admin, fecha_ref=date(2026, 4, 20))
    assert r2["aplicados"] == 1
    assert r2["total_recargo_base"] == "5.78"

    # La tarea Celery Beat corre sin errores
    beat_res = aplicar_mora_mensual_task()
    assert beat_res["condominios"] >= 1
    assert beat_res["errores"] == 0


def test_cerrar_periodo_contable(escenario_fase2):
    condo = escenario_fase2["condo"]
    admin = escenario_fase2["admin"]
    cli = _auth_client(admin, condo)

    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    # Borrador no se puede cerrar -> 400
    r_bad = cli.post(f"/api/periodos/{periodo.id}/cerrar/")
    assert r_bad.status_code == 400

    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Aseo",
        monto_base=Decimal("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    generar_avisos_periodo(periodo.id, admin, notificar=False)

    r_ok = cli.post(f"/api/periodos/{periodo.id}/cerrar/")
    assert r_ok.status_code == 200, r_ok.data
    assert r_ok.data["periodo"]["estado"] == "cerrado"
    assert r_ok.data["facturado_base"] == "110.00"
    assert AuditLog.objects.filter(registro_id=periodo.id, accion="cerrar_periodo").exists()

    # Cerrar dos veces -> 400
    r_dup = cli.post(f"/api/periodos/{periodo.id}/cerrar/")
    assert r_dup.status_code == 400


def test_reserva_area_comun_con_costo_genera_gasto_individual(escenario_fase2):
    condo = escenario_fase2["condo"]
    admin = escenario_fase2["admin"]
    vecino = escenario_fase2["vecino"]
    inm1 = escenario_fase2["inm1"]

    periodo_borrador = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    area = AreaComun.objects.create(
        condominio=condo,
        nombre="Salón de Fiestas",
        costo_reserva_base=Decimal("25.00"),
        requiere_solvencia=False,
    )
    reserva = ReservaAreaComun.objects.create(
        condominio=condo,
        area=area,
        inmueble=inm1,
        usuario=vecino,
        fecha=date(2026, 5, 20),
        hora_inicio=time(14, 0),
        hora_fin=time(20, 0),
    )

    cli = _auth_client(admin, condo)
    resp = cli.post(f"/api/reservas/{reserva.id}/resolver/", {"accion": "aprobar"}, format="json")
    assert resp.status_code == 200, resp.data
    assert resp.data["estado"] == "aprobada"
    assert resp.data["gasto_generado_id"] is not None

    gasto = Gasto.objects.get(pk=resp.data["gasto_generado_id"])
    assert gasto.periodo_id == periodo_borrador.id
    assert gasto.tipo_reparto == Gasto.Reparto.INDIVIDUAL
    assert gasto.inmueble_id == inm1.id
    assert gasto.monto_base == Decimal("25.00")
