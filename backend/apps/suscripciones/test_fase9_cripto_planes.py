from decimal import Decimal
from io import BytesIO

import pytest
from cryptography.fernet import Fernet
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
from django.test import override_settings
from openpyxl import Workbook
from rest_framework.test import APIClient

from apps.condominios.importador import COLUMNAS
from apps.condominios.models import CuentaBancariaCondominio, Inmueble
from apps.core.crypto import PREFIX, desencriptar_texto, encriptar_texto
from apps.suscripciones.models import PlanSuscripcion, SuscripcionCondominio
from apps.suscripciones.services import asegurar_planes_default, obtener_suscripcion
from apps.usuarios.models import Usuario

pytestmark = pytest.mark.django_db
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _api(user, condo):
    c = APIClient()
    c.force_authenticate(user)
    c.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return c


def test_cifrado_en_reposo_pii_y_cuentas_bancarias(admin, condo):
    # 1. Usuario.telefono cifrado en BD pero transparente en ORM
    u = Usuario.objects.create_user(
        email="pii@condo.ve", password="PasswordSegura123!", nombre_completo="PII User", telefono="+58 412-9998877"
    )
    # Hasher Argon2 activo
    assert u.password.startswith("argon2$")

    with connection.cursor() as cur:
        cur.execute("SELECT telefono FROM usuarios_usuario WHERE id = %s", [str(u.id).replace("-", "")])
        row = cur.fetchone()
        if row is None:
            cur.execute("SELECT telefono FROM usuarios_usuario WHERE id = %s", [str(u.id)])
            row = cur.fetchone()
        raw_tel = row[0]

    assert raw_tel.startswith(PREFIX)
    assert "9998877" not in raw_tel
    assert Usuario.objects.get(pk=u.id).telefono == "+58 412-9998877"

    # 2. CuentaBancariaCondominio cifrada vía API
    cli = _api(admin, condo)
    r = cli.post(
        "/api/cuentas-bancarias/",
        {
            "banco_o_plataforma": "Banco Mercantil",
            "tipo": "pago_movil",
            "titular": "Condominio Torre Test",
            "titular_documento": "J-30123456-7",
            "numero_o_dato": "0414-7776655",
            "nota_interna": "Cuenta principal recaudadora",
        },
        format="json",
    )
    assert r.status_code == 201
    assert r.data["numero_o_dato"] == "0414-7776655"
    cuenta_id = r.data["id"]

    with connection.cursor() as cur:
        cur.execute(
            "SELECT numero_o_dato, titular_documento FROM condominios_cuentabancariacondominio WHERE id = %s",
            [str(cuenta_id).replace("-", "")],
        )
        row = cur.fetchone()
        if row is None:
            cur.execute(
                "SELECT numero_o_dato, titular_documento FROM condominios_cuentabancariacondominio WHERE id = %s",
                [str(cuenta_id)],
            )
            row = cur.fetchone()
        raw_num, raw_doc = row

    assert raw_num.startswith(PREFIX) and "7776655" not in raw_num
    assert raw_doc.startswith(PREFIX) and "30123456" not in raw_doc
    assert CuentaBancariaCondominio.objects.get(pk=cuenta_id).numero_o_dato == "0414-7776655"


def test_rotacion_claves_multifernet():
    k1 = Fernet.generate_key().decode()
    k2 = Fernet.generate_key().decode()

    with override_settings(FIELD_ENCRYPTION_KEYS=k1):
        cifrado_v1 = encriptar_texto("Dato Ultra Secreto")
        assert cifrado_v1.startswith(PREFIX)
        assert desencriptar_texto(cifrado_v1) == "Dato Ultra Secreto"

    # Rotación: clave nueva k2 primero, clave vieja k1 segundo -> sigue descifrando lo de k1
    with override_settings(FIELD_ENCRYPTION_KEYS=f"{k2},{k1}"):
        assert desencriptar_texto(cifrado_v1) == "Dato Ultra Secreto"
        cifrado_v2 = encriptar_texto("Dato Nuevo Con K2")
        assert desencriptar_texto(cifrado_v2) == "Dato Nuevo Con K2"

    # Solo con k2, el texto cifrado con k2 funciona
    with override_settings(FIELD_ENCRYPTION_KEYS=k2):
        assert desencriptar_texto(cifrado_v2) == "Dato Nuevo Con K2"


def test_planes_saas_limites_inmuebles_y_upgrade(admin, vecino, condo):
    asegurar_planes_default()
    susc = obtener_suscripcion(condo)
    susc.plan = PlanSuscripcion.objects.get(codigo="starter")
    susc.max_inmuebles_override = 2
    susc.save()

    cli = _api(admin, condo)
    # Residente no puede consultar ni cambiar el plan del condominio
    assert _api(vecino, condo).get("/api/suscripcion/actual/").status_code == 403
    assert _api(vecino, condo).post("/api/suscripcion/cambiar/", {"plan_codigo": "enterprise"}, format="json").status_code == 403

    # Crear 2 inmuebles dentro del cupo (OK)
    for idx in (1, 2):
        r = cli.post(
            "/api/inmuebles/",
            {
                "identificador": f"U-{idx}",
                "alicuota": "25.00000",
                "propietario_email": f"u{idx}@condo.ve",
            },
            format="json",
        )
        assert r.status_code == 201

    # El 3er inmueble individual es bloqueado (402 Payment Required)
    r3 = cli.post(
        "/api/inmuebles/",
        {
            "identificador": "U-3",
            "alicuota": "25.00000",
            "propietario_email": "u3@condo.ve",
        },
        format="json",
    )
    assert r3.status_code == 402
    assert "Límite de unidades alcanzado" in r3.data["detail"]

    # Importación Excel que excede el cupo también se rechaza con rollback atómico
    wb = Workbook()
    ws = wb.active
    ws.append(COLUMNAS)
    ws.append(["T1", "U-4", 10.0, "u4@condo.ve", "Cuatro", 0])
    buf = BytesIO()
    wb.save(buf)
    r_imp = cli.post(
        "/api/inmuebles/importar/",
        {"archivo": SimpleUploadedFile("extra.xlsx", buf.getvalue(), content_type=XLSX)},
        format="multipart",
    )
    assert r_imp.status_code == 400
    assert "Límite de unidades alcanzado" in r_imp.data["errores"][0]
    assert Inmueble.objects.filter(condominio=condo).count() == 2

    # Upgrade al plan Residencial (80 unidades) -> ahora sí deja crear U-3
    r_up = cli.post("/api/suscripcion/cambiar/", {"plan_codigo": "residencial"}, format="json")
    assert r_up.status_code == 200
    assert r_up.data["plan"]["codigo"] == "residencial"
    assert r_up.data["limite_inmuebles"] == 80

    r3_ok = cli.post(
        "/api/inmuebles/",
        {
            "identificador": "U-3",
            "alicuota": "25.00000",
            "propietario_email": "u3@condo.ve",
        },
        format="json",
    )
    assert r3_ok.status_code == 201

    # Consultar estado actual del plan
    r_act = cli.get("/api/suscripcion/actual/")
    assert r_act.status_code == 200
    assert r_act.data["suscripcion"]["inmuebles_usados"] == 3
    assert len(r_act.data["planes"]) == 4
