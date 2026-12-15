from datetime import date
from decimal import Decimal
from io import BytesIO

import pytest
from openpyxl import Workbook
from rest_framework.test import APIClient
from rest_framework_simplejwt.tokens import RefreshToken

from apps.condominios import importador
from apps.condominios.models import Condominio, CuentaBancariaCondominio, Inmueble
from apps.core.models import HistorialNotificacion
from apps.core.tasks import (
    notificar_avisos_periodo_task,
    notificar_morosos_diario_task,
    notificar_pago_aprobado_task,
    notificar_pago_rechazado_task,
)
from apps.finanzas.models import MovimientoCuenta, TasaCambio
from apps.finanzas.tasks import actualizar_tasas_bcv, aplicar_mora_mensual_task
from apps.finanzas.tesoreria import obtener_resumen_tesoreria, registrar_movimiento_cuenta
from apps.pagos.models import Pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


def _auth_client(user, condo):
    client = APIClient()
    client.force_authenticate(user=user)
    client.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return client


@pytest.fixture
def escenario_fase3(db):
    TasaCambio.objects.get_or_create(
        fecha=date(2026, 5, 1),
        moneda="USD",
        fuente="BCV",
        defaults={"tasa_ves": Decimal("50.0000")},
    )
    condo = Condominio.objects.create(
        nombre="Res. Fase 3",
        rif="J-77733344-5",
        moneda_base="USD",
    )
    admin = Usuario.objects.create_user(
        email="admin_f3@test.com",
        password="Password123!",
        nombre_completo="Admin F3",
    )
    vecino = Usuario.objects.create_user(
        email="vecino_f3@test.com",
        password="Password123!",
        nombre_completo="Vecino F3",
    )
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    inm = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="Torre A",
        identificador="1-A",
        alicuota=Decimal("50.00000"),
        propietario=vecino,
        deuda_inicial_base=Decimal("40.00"),
        moroso_manual=True,
    )
    return {"condo": condo, "admin": admin, "vecino": vecino, "inm": inm}


def test_logout_blacklist_y_cambio_password_revocan_refresh_token(escenario_fase3):
    admin = escenario_fase3["admin"]
    cli = APIClient()

    # 1. Logout revoca el refresh token en blacklist
    refresh1 = str(RefreshToken.for_user(admin))
    cli.force_authenticate(user=admin)
    r_out = cli.post("/api/auth/logout/", {"refresh": refresh1}, format="json")
    assert r_out.status_code == 200

    cli.force_authenticate(user=None)
    r_ref = cli.post("/api/auth/refresh/", {"refresh": refresh1}, format="json")
    assert r_ref.status_code == 401

    # 2. Cambiar contraseña revoca todos los refresh tokens activos del usuario
    refresh2 = str(RefreshToken.for_user(admin))
    cli.force_authenticate(user=admin)
    r_pwd = cli.post(
        "/api/auth/cambiar-password/",
        {"password_actual": "Password123!", "password_nueva": "NuevaClave456!"},
        format="json",
    )
    assert r_pwd.status_code == 200

    cli.force_authenticate(user=None)
    r_ref2 = cli.post("/api/auth/refresh/", {"refresh": refresh2}, format="json")
    assert r_ref2.status_code == 401


def test_celery_tasks_tienen_timeouts_y_acks_late():
    tareas = [
        notificar_avisos_periodo_task,
        notificar_pago_aprobado_task,
        notificar_pago_rechazado_task,
        notificar_morosos_diario_task,
        actualizar_tasas_bcv,
        aplicar_mora_mensual_task,
    ]
    for t in tareas:
        assert getattr(t, "soft_time_limit", None) is not None, f"{t.name} sin soft_time_limit"
        assert getattr(t, "time_limit", None) is not None, f"{t.name} sin time_limit"
        assert getattr(t, "acks_late", False) is True, f"{t.name} sin acks_late"
        assert getattr(t, "retry_jitter", False) is True, f"{t.name} sin retry_jitter"


def test_reintentar_correos_fallidos_endpoint(escenario_fase3):
    condo = escenario_fase3["condo"]
    admin = escenario_fase3["admin"]
    inm = escenario_fase3["inm"]

    HistorialNotificacion.objects.create(
        condominio=condo,
        inmueble=inm,
        tipo=HistorialNotificacion.Tipo.MOROSIDAD,
        destinatario_email="vecino_f3@test.com",
        estado=HistorialNotificacion.Estado.FALLIDO,
        detalle_error="SMTP timeout simulado",
    )
    cli = _auth_client(admin, condo)
    resp = cli.post("/api/morosidad/reintentar-fallidos/")
    assert resp.status_code == 200
    assert resp.data["reintentados"] == 1
    assert resp.data["errores"] == 0


def test_resumen_tesoreria_sin_n_plus_1(escenario_fase3, django_assert_max_num_queries):
    condo = escenario_fase3["condo"]
    admin = escenario_fase3["admin"]

    for i in range(6):
        cta = CuentaBancariaCondominio.objects.create(
            condominio=condo,
            banco_o_plataforma=f"Banco {i}",
            tipo=CuentaBancariaCondominio.TipoCuenta.ZELLE,
            titular="Condominio",
            numero_o_dato=f"cuenta{i}@test.com",
            activa=True,
        )
        registrar_movimiento_cuenta(
            condominio=condo,
            cuenta=cta,
            tipo=MovimientoCuenta.Tipo.INGRESO,
            moneda_original="USD",
            monto_original=Decimal("10.00"),
            fecha_mov=date(2026, 5, 1),
            concepto=f"Ingreso {i}",
            usuario=admin,
        )

    # Con 6 cuentas bancarias, el resumen debe ejecutarse en <= 4 consultas SQL (sin N+1)
    with django_assert_max_num_queries(4):
        res = obtener_resumen_tesoreria(condo)
    assert res["total_cuentas_base"] == "60.00"
    assert len(res["cuentas"]) == 6


def test_paginacion_opcional_en_pagos(escenario_fase3):
    condo = escenario_fase3["condo"]
    admin = escenario_fase3["admin"]
    vecino = escenario_fase3["vecino"]
    inm = escenario_fase3["inm"]

    for i in range(5):
        Pago.objects.create(
            condominio=condo,
            inmueble=inm,
            usuario_reporta=vecino,
            fecha_pago=date(2026, 5, 1),
            metodo=Pago.Metodo.ZELLE,
            referencia=f"PAG-REF-{i}",
            moneda_original="USD",
            monto_original=Decimal("10.00"),
            tasa_aplicada=Decimal("1.000000"),
            monto_equivalente_base=Decimal("10.00"),
        )

    cli = _auth_client(admin, condo)
    # Sin ?page= -> lista retrocompatible
    r_list = cli.get("/api/pagos/")
    assert r_list.status_code == 200
    assert isinstance(r_list.data, list)
    assert len(r_list.data) == 5

    # Con ?page=1&page_size=2 -> envelope paginado
    r_page = cli.get("/api/pagos/?page=1&page_size=2")
    assert r_page.status_code == 200
    assert r_page.data["count"] == 5
    assert r_page.data["total_pages"] == 3
    assert len(r_page.data["results"]) == 2


def test_importador_excel_deuda_inicial_telefono_y_tope_filas(escenario_fase3, monkeypatch):
    condo = escenario_fase3["condo"]
    admin = escenario_fase3["admin"]

    wb = Workbook()
    ws = wb.active
    ws.append([
        "torre_o_zona",
        "identificador",
        "alicuota",
        "propietario_email",
        "propietario_nombre",
        "telefono",
        "saldo_a_favor_inicial",
        "deuda_inicial_base",
    ])
    ws.append(["Torre B", "2-B", "25.00000", "nuevo_f3@test.com", "Elena Nueva", "04149998877", "0.00", "75.50"])
    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)

    creados = importador.importar_inmuebles(condo, buf, admin)
    assert creados == 1
    inm_nuevo = Inmueble.objects.select_related("propietario").get(condominio=condo, identificador="2-B")
    assert inm_nuevo.deuda_inicial_base == Decimal("75.50")
    assert inm_nuevo.moroso_manual is True
    assert inm_nuevo.propietario.telefono == "04149998877"

    # Validar tope máximo de filas (DoS protection)
    monkeypatch.setattr(importador, "MAX_FILAS_IMPORTACION", 1)
    wb2 = Workbook()
    ws2 = wb2.active
    ws2.append(["identificador", "alicuota", "propietario_email"])
    ws2.append(["3-A", "10", "a@test.com"])
    ws2.append(["3-B", "10", "b@test.com"])
    buf2 = BytesIO()
    wb2.save(buf2)
    buf2.seek(0)
    with pytest.raises(importador.ImportacionError):
        importador.importar_inmuebles(condo, buf2, admin)
