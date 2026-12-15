from datetime import date
from decimal import Decimal

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, CuentaBancariaCondominio, Inmueble
from apps.core.models import AuditLog, PoliticaCobranza
from apps.core.money import ServicioError
from apps.finanzas.models import AvisoCobro, Gasto, MovimientoCuenta, MovimientoFondoReserva, Periodo, TasaCambio
from apps.finanzas.services import generar_avisos_periodo
from apps.finanzas.tesoreria import (
    anular_movimiento_cuenta,
    calcular_saldo_cuenta,
    calcular_saldo_fondo_reserva,
    obtener_resumen_tesoreria,
    registrar_movimiento_cuenta,
)
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago, reportar_pago, reversar_pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


def _auth_client(user, condo):
    client = APIClient()
    client.force_authenticate(user=user)
    client.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return client


@pytest.fixture
def escenario_fase1(db):
    cache.clear()
    TasaCambio.objects.get_or_create(
        fecha=date(2026, 5, 1),
        moneda="USD",
        fuente="BCV",
        defaults={"tasa_ves": Decimal("50.0000")},
    )
    TasaCambio.objects.get_or_create(
        fecha=date(2026, 5, 1),
        moneda="EUR",
        fuente="BCV",
        defaults={"tasa_ves": Decimal("55.0000")},
    )
    condo = Condominio.objects.create(
        nombre="Res. Fase 1",
        rif="J-55511122-3",
        moneda_base="USD",
        porcentaje_fondo_reserva=Decimal("10.00"),
        dia_vencimiento=15,
    )
    admin = Usuario.objects.create_user(email="admin_f1@test.com", password="Password123!", nombre_completo="Admin F1")
    vecino = Usuario.objects.create_user(email="vecino_f1@test.com", password="Password123!", nombre_completo="Vecino F1")
    otro = Usuario.objects.create_user(email="otro_f1@test.com", password="Password123!", nombre_completo="Otro F1")

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm1 = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="1-A",
        alicuota=Decimal("40.00000"),
        propietario=vecino,
    )
    inm2 = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="1-B",
        alicuota=Decimal("30.00000"),
        propietario=vecino,
    )
    inm3 = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="2-A",
        alicuota=Decimal("30.00000"),
        propietario=otro,
    )
    cta_pm = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Banesco Pago Móvil",
        tipo=CuentaBancariaCondominio.TipoCuenta.PAGO_MOVIL,
        titular="Condominio Res. Fase 1",
        numero_o_dato="04141234567",
        activa=True,
    )
    cta_zelle = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Zelle Condominio",
        tipo=CuentaBancariaCondominio.TipoCuenta.ZELLE,
        titular="Condominio Res. Fase 1",
        numero_o_dato="pagos@resfase1.com",
        activa=True,
    )
    return {
        "condo": condo,
        "admin": admin,
        "vecino": vecino,
        "otro": otro,
        "inm1": inm1,
        "inm2": inm2,
        "inm3": inm3,
        "cta_pm": cta_pm,
        "cta_zelle": cta_zelle,
    }


def test_fifo_deuda_inicial_primero_y_bloquea_pronto_pago(escenario_fase1):
    condo = escenario_fase1["condo"]
    admin = escenario_fase1["admin"]
    vecino = escenario_fase1["vecino"]
    inm1 = escenario_fase1["inm1"]

    # Configurar 10% pronto pago antes del día 10
    PoliticaCobranza.objects.create(
        condominio=condo,
        descuento_pronto_pago_pct=Decimal("10.00"),
        dias_pronto_pago=10,
    )
    # Deuda histórica previa de 50 USD
    inm1.deuda_inicial_base = Decimal("50.00")
    inm1.moroso_manual = True
    inm1.save(update_fields=["deuda_inicial_base", "moroso_manual"])

    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Vigilancia",
        monto_base=Decimal("250.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    generar_avisos_periodo(periodo.id, admin, notificar=False)
    aviso1 = AvisoCobro.objects.get(inmueble=inm1, periodo=periodo)
    # 40% de 250 = 100 + 10% FR = 110.00
    assert aviso1.monto_total_base == Decimal("110.00")

    # Paga 100 USD el día 3 (dentro de pronto pago), pero tenía deuda histórica de 50 USD
    pago = reportar_pago(
        inmueble=inm1,
        usuario=vecino,
        fecha_pago=date(2026, 5, 3),
        metodo=Pago.Metodo.ZELLE,
        moneda_original="USD",
        monto_original=Decimal("100.00"),
        referencia="Z-FIFO-001",
    )
    aprobar_pago(pago.id, admin, notificar=False)

    inm1.refresh_from_db()
    aviso1.refresh_from_db()
    pago.refresh_from_db()

    # FIFO estricto: primero salda los 50 de deuda inicial, luego 50 al aviso nuevo, SIN pronto pago
    assert inm1.deuda_inicial_base == Decimal("0.00")
    assert pago.deuda_inicial_aplicada_base == Decimal("50.00")
    assert aviso1.monto_descuento_pronto_pago_base == Decimal("0.00")
    assert aviso1.monto_pagado_base == Decimal("50.00")
    assert aviso1.estado == AvisoCobro.Estado.PARCIAL


def test_aprobar_pago_alimenta_tesoreria_y_fondo_reserva_y_reversar_revierte_todo(escenario_fase1):
    condo = escenario_fase1["condo"]
    admin = escenario_fase1["admin"]
    vecino = escenario_fase1["vecino"]
    inm1 = escenario_fase1["inm1"]
    cta_pm = escenario_fase1["cta_pm"]

    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=5)
    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Mantenimiento",
        monto_base=Decimal("250.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    generar_avisos_periodo(periodo.id, admin, notificar=False)
    aviso1 = AvisoCobro.objects.get(inmueble=inm1, periodo=periodo)
    assert aviso1.monto_total_base == Decimal("110.00")  # 100 gastos + 10 FR

    # Residente paga 5500 VES (= 110 USD) por Pago Móvil; admin aprueba SIN pasar cuenta_id
    pago = reportar_pago(
        inmueble=inm1,
        usuario=vecino,
        fecha_pago=date(2026, 5, 5),
        metodo=Pago.Metodo.PAGO_MOVIL,
        moneda_original="VES",
        monto_original=Decimal("5500.00"),
        referencia="PM-AUTO-01",
    )
    aprobar_pago(pago.id, admin, notificar=False)

    # 1. Tesorería aumentó automáticamente en la cuenta Pago Móvil
    resumen = obtener_resumen_tesoreria(condo)
    assert resumen["total_ingresos_base"] == "110.00"
    assert resumen["total_cuentas_base"] == "110.00"
    saldo_pm = calcular_saldo_cuenta(cta_pm)
    assert saldo_pm["saldo_original"] == Decimal("5500.00")
    assert saldo_pm["saldo_base"] == Decimal("110.00")

    # 2. Fondo de Reserva aumentó automáticamente en 10.00 USD
    fr = calcular_saldo_fondo_reserva(condo)
    assert fr["saldo_base"] == Decimal("10.00")

    # 3. No se puede anular directamente el MovimientoCuenta mientras el pago siga aprobado
    mov = MovimientoCuenta.objects.get(pago=pago)
    with pytest.raises(ServicioError):
        anular_movimiento_cuenta(movimiento_id=mov.id, condominio=condo, usuario=admin, motivo="Intento directo")

    # 4. Reversar el pago vía API revierte aviso, Tesorería y Fondo de Reserva atómicamente
    cli_admin = _auth_client(admin, condo)
    resp = cli_admin.post(f"/api/pagos/{pago.id}/reversar/", {"motivo": "Comprobante duplicado"}, format="json")
    assert resp.status_code == 200
    assert resp.data["estado"] == "anulado"

    aviso1.refresh_from_db()
    assert aviso1.estado == AvisoCobro.Estado.PENDIENTE
    assert aviso1.monto_pagado_base == Decimal("0.00")
    assert calcular_saldo_cuenta(cta_pm)["saldo_base"] == Decimal("0.00")
    assert calcular_saldo_fondo_reserva(condo)["saldo_base"] == Decimal("0.00")


def test_transferencia_multimoneda_no_mezcla_usd_con_ves(escenario_fase1):
    condo = escenario_fase1["condo"]
    admin = escenario_fase1["admin"]
    cta_zelle = escenario_fase1["cta_zelle"]
    cta_pm = escenario_fase1["cta_pm"]

    registrar_movimiento_cuenta(
        condominio=condo,
        cuenta=cta_zelle,
        cuenta_destino=cta_pm,
        tipo="transferencia",
        moneda_original="USD",
        monto_original=Decimal("100.00"),
        fecha_mov=date(2026, 5, 1),
        concepto="Cambio de divisas a Bs.",
        usuario=admin,
    )

    saldo_z = calcular_saldo_cuenta(cta_zelle)
    saldo_pm = calcular_saldo_cuenta(cta_pm)
    assert saldo_z["saldo_original"] == Decimal("-100.00")
    assert saldo_z["saldo_base"] == Decimal("-100.00")
    # 100 USD * 50 VES/USD = 5000.00 VES en la cuenta Pago Móvil (NO 100.00!)
    assert saldo_pm["saldo_original"] == Decimal("5000.00")
    assert saldo_pm["saldo_base"] == Decimal("100.00")


def test_editar_alicuota_validacion_auditoria_y_tolerancia_emision(escenario_fase1):
    condo = escenario_fase1["condo"]
    admin = escenario_fase1["admin"]
    inm1 = escenario_fase1["inm1"]
    inm2 = escenario_fase1["inm2"]
    inm3 = escenario_fase1["inm3"]

    cli_admin = _auth_client(admin, condo)

    # Intentar pasar de 100% total -> 400
    r_bad = cli_admin.patch(f"/api/inmuebles/{inm1.id}/", {"alicuota": "45.00000"}, format="json")
    assert r_bad.status_code == 400

    # Editar las 3 unidades a 33.33333% (suma 99.99999%) -> permitido y auditable
    for inm in (inm1, inm2, inm3):
        r_ok = cli_admin.patch(f"/api/inmuebles/{inm.id}/", {"alicuota": "33.33333"}, format="json")
        assert r_ok.status_code == 200
        assert Decimal(r_ok.data["alicuota"]) == Decimal("33.33333")

    log = AuditLog.objects.filter(registro_id=inm1.id, accion="editar_inmueble").order_by("-fecha_hora").first()
    assert log is not None
    assert log.datos_anteriores["alicuota"] == "40.00000"
    assert log.datos_nuevos["alicuota"] == "33.33333"

    # Emitir periodo con suma 99.99999% funciona gracias a tolerancia ±0.001 y cuadra centavos exactos
    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=6)
    Gasto.objects.create(
        condominio=condo,
        periodo=periodo,
        categoria="Electricidad",
        monto_base=Decimal("100.00"),
        tipo_reparto=Gasto.Reparto.ALICUOTA,
    )
    avisos = generar_avisos_periodo(periodo.id, admin, notificar=False)
    assert len(avisos) == 3
    # Los gastos repartidos suman exactamente 100.00 (33.34 + 33.33 + 33.33)
    suma_gastos = sum(
        (d.monto_correspondiente_base for a in avisos for d in a.detalles.exclude(concepto="Fondo de reserva")),
        Decimal("0.00"),
    )
    assert suma_gastos == Decimal("100.00")


def test_pago_lote_multi_inmueble_y_seguridad_residente(escenario_fase1):
    condo = escenario_fase1["condo"]
    vecino = escenario_fase1["vecino"]
    inm1 = escenario_fase1["inm1"]
    inm2 = escenario_fase1["inm2"]
    inm3 = escenario_fase1["inm3"]  # pertenece a 'otro'

    cli_vec = _auth_client(vecino, condo)

    # 1. Pago multi-inmueble con 1 misma referencia bancaria compartida
    payload = {
        "compartir_referencia": True,
        "pagos": [
            {
                "inmueble": str(inm1.id),
                "fecha_pago": "2026-05-05",
                "metodo": "pago_movil",
                "moneda_original": "VES",
                "monto_original": "2500.00",
                "referencia": "REF-LOTE-777",
            },
            {
                "inmueble": str(inm2.id),
                "fecha_pago": "2026-05-05",
                "metodo": "pago_movil",
                "moneda_original": "VES",
                "monto_original": "1500.00",
                "referencia": "REF-LOTE-777",
            },
        ],
    }
    resp = cli_vec.post("/api/pagos/lote/", payload, format="json")
    assert resp.status_code == 201
    assert resp.data["creados"] == 2
    assert resp.data["lote_id"] is not None
    assert len({p["lote_id"] for p in resp.data["pagos"]}) == 1

    # 2. Reutilizar esa misma referencia en otro envío debe bloquearse
    cache.clear()
    resp_dup = cli_vec.post("/api/pagos/lote/", payload, format="json")
    assert resp_dup.status_code == 400

    # 3. IDOR: no puede incluir un inmueble ajeno en el lote
    cache.clear()
    resp_idor = cli_vec.post(
        "/api/pagos/lote/",
        {
            "compartir_referencia": False,
            "pagos": [
                {
                    "inmueble": str(inm3.id),
                    "fecha_pago": "2026-05-05",
                    "metodo": "zelle",
                    "moneda_original": "USD",
                    "monto_original": "50.00",
                    "referencia": "Z-AJENO-01",
                }
            ],
        },
        format="json",
    )
    assert resp_idor.status_code == 403
