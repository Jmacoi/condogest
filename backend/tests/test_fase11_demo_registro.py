from decimal import Decimal
from unittest.mock import patch

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, GrupoInmueble, Inmueble, Moneda
from apps.finanzas.models import AvisoCobro, Gasto
from apps.pagos.models import Pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario
from apps.usuarios.throttles import RegisterRateThrottle


@pytest.mark.django_db
def test_registro_exitoso_crea_demo_y_jwt():
    cache.clear()
    client = APIClient()

    res = client.post(
        "/api/auth/registro/",
        {
            "email": "Nuevo.Admin@Ejemplo.ve",
            "password": "ClaveSegura#2026!",
            "nombre_completo": "José Martínez",
            "telefono": "0414-1234567",
        },
        format="json",
    )
    assert res.status_code == 201, res.data
    assert "access" in res.data and "refresh" in res.data
    assert res.data["usuario"]["email"] == "nuevo.admin@ejemplo.ve"
    assert len(res.data["usuario"]["membresias"]) == 1

    membresia_data = res.data["usuario"]["membresias"][0]
    assert membresia_data["rol"] == Rol.ADMINISTRADOR
    condo_id = membresia_data["condominio"]["id"]
    assert membresia_data["condominio"]["es_demo"] is True

    # Verifica Argon2 como hasher principal
    user = Usuario.objects.get(email="nuevo.admin@ejemplo.ve")
    assert user.password.startswith("argon2$")

    # Verifica datos poblados del entorno demo
    condo = Condominio.objects.get(pk=condo_id)
    assert condo.es_demo is True
    assert GrupoInmueble.objects.filter(condominio=condo).count() >= 2
    assert Inmueble.objects.filter(condominio=condo).count() >= 4
    assert Gasto.objects.filter(condominio=condo).count() >= 2
    assert AvisoCobro.objects.filter(condominio=condo).count() >= 4
    assert Pago.objects.filter(condominio=condo).count() >= 2

    # Verifica que el JWT funciona en /me/, /dashboard/ y /estadisticas/widgets/
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {res.data['access']}")
    me_res = client.get("/api/auth/me/")
    assert me_res.status_code == 200
    assert me_res.data["membresias"][0]["condominio"]["es_demo"] is True

    dash_res = client.get("/api/dashboard/", HTTP_X_CONDOMINIO_ID=condo_id)
    assert dash_res.status_code == 200
    assert dash_res.data["total_inmuebles"] >= 4
    assert Decimal(dash_res.data["recaudacion_mes_base"]) > Decimal("0")

    est_res = client.get("/api/estadisticas/widgets/", HTTP_X_CONDOMINIO_ID=condo_id)
    assert est_res.status_code == 200
    assert "kpi_recaudacion_mes" in est_res.data["widgets"]


@pytest.mark.django_db
def test_registro_validaciones_y_duplicados():
    cache.clear()
    client = APIClient()

    # Contraseña débil
    res_weak = client.post(
        "/api/auth/registro/",
        {"email": "weak@ejemplo.ve", "password": "123", "nombre_completo": "Ana"},
        format="json",
    )
    assert res_weak.status_code == 400

    # Primer registro válido
    res1 = client.post(
        "/api/auth/registro/",
        {"email": "admin1@ejemplo.ve", "password": "ClaveSegura#2026!", "nombre_completo": "Admin Uno"},
        format="json",
    )
    assert res1.status_code == 201
    condo1_id = res1.data["usuario"]["membresias"][0]["condominio"]["id"]
    rif1 = res1.data["usuario"]["membresias"][0]["condominio"]["rif"]

    # Email duplicado (mayúsculas)
    res_dup = client.post(
        "/api/auth/registro/",
        {"email": "ADMIN1@EJEMPLO.VE", "password": "ClaveSegura#2026!", "nombre_completo": "Duplicado"},
        format="json",
    )
    assert res_dup.status_code == 400
    assert Condominio.objects.filter(es_demo=True).count() == 1

    # Segundo registro consecutivo: RIF único y aislamiento total
    res2 = client.post(
        "/api/auth/registro/",
        {"email": "admin2@ejemplo.ve", "password": "ClaveSegura#2026!", "nombre_completo": "Admin Dos"},
        format="json",
    )
    assert res2.status_code == 201
    condo2_id = res2.data["usuario"]["membresias"][0]["condominio"]["id"]
    rif2 = res2.data["usuario"]["membresias"][0]["condominio"]["rif"]
    assert condo1_id != condo2_id
    assert rif1 != rif2

    # Admin 2 no puede acceder al condominio demo de Admin 1
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {res2.data['access']}")
    forbidden = client.get("/api/dashboard/", HTTP_X_CONDOMINIO_ID=condo1_id)
    assert forbidden.status_code == 403


@pytest.mark.django_db
def test_registro_rate_limit():
    cache.clear()
    client = APIClient()

    with patch.object(RegisterRateThrottle, "get_rate", return_value="2/min"):
        for idx in range(2):
            r = client.post(
                "/api/auth/registro/",
                {
                    "email": f"rate{idx}@ejemplo.ve",
                    "password": "ClaveSegura#2026!",
                    "nombre_completo": f"Rate User {idx}",
                },
                format="json",
            )
            assert r.status_code == 201

        r_blocked = client.post(
            "/api/auth/registro/",
            {
                "email": "rate_blocked@ejemplo.ve",
                "password": "ClaveSegura#2026!",
                "nombre_completo": "Blocked User",
            },
            format="json",
        )
        assert r_blocked.status_code == 429


@pytest.mark.django_db
def test_activar_plan_limpia_demo_atomicamente():
    cache.clear()
    client = APIClient()

    reg = client.post(
        "/api/auth/registro/",
        {"email": "demo_plan@ejemplo.ve", "password": "ClaveSegura#2026!", "nombre_completo": "Demo Plan"},
        format="json",
    )
    assert reg.status_code == 201
    condo_id = reg.data["usuario"]["membresias"][0]["condominio"]["id"]
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['access']}")

    # Sin verificar correo: debe bloquear activación de plan real (acceso suave)
    unverified = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "residencial"},
        format="json",
        HTTP_X_CONDOMINIO_ID=condo_id,
    )
    assert unverified.status_code == 400
    assert "verificar tu correo" in unverified.data["detail"].lower()

    # Marcar correo verificado
    Usuario.objects.filter(email="demo_plan@ejemplo.ve").update(email_verificado=True)

    # Plan inválido: no debe tocar el demo (atomicidad)
    bad = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "plan_inexistente"},
        format="json",
        HTTP_X_CONDOMINIO_ID=condo_id,
    )
    assert bad.status_code == 400
    assert Condominio.objects.get(pk=condo_id).activo is True

    # Activación válida: limpia/desvincula el demo y retorna requiere_onboarding
    ok = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "residencial"},
        format="json",
        HTTP_X_CONDOMINIO_ID=condo_id,
    )
    assert ok.status_code == 200, ok.data
    assert ok.data["requiere_onboarding"] is True
    assert ok.data["demo_limpiado"] is True
    assert ok.data["plan"]["codigo"] == "residencial"

    condo = Condominio.objects.get(pk=condo_id)
    assert condo.activo is False

    # /api/auth/me/ ya no muestra el condominio demo
    me = client.get("/api/auth/me/")
    assert me.status_code == 200
    assert me.data["membresias"] == []


@pytest.mark.django_db
def test_activar_plan_bloquea_condominio_real_y_residente():
    cache.clear()
    admin = Usuario.objects.create_user(
        email="real_admin@ejemplo.ve",
        password="ClaveSegura#2026!",
        nombre_completo="Real Admin",
        email_verificado=True,
    )
    residente = Usuario.objects.create_user(email="real_res@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Residente")
    condo_real = Condominio.objects.create(
        nombre="Condominio Real",
        rif="J-99887766-1",
        moneda_base=Moneda.USD,
        es_demo=False,
    )
    MiembroCondominio.objects.create(usuario=admin, condominio=condo_real, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo_real, rol=Rol.PROPIETARIO, activo=True)

    # Admin sobre condominio real -> bloqueado (HTTP 400), datos intactos
    client = APIClient()
    client.force_authenticate(user=admin)
    res_real = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "starter"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_real.id),
    )
    assert res_real.status_code == 400
    condo_real.refresh_from_db()
    assert condo_real.activo is True

    # Residente -> HTTP 403
    client.force_authenticate(user=residente)
    res_forbidden = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "starter"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_real.id),
    )
    assert res_forbidden.status_code == 403


@pytest.mark.django_db
def test_verificacion_correo_otp_flujo_completo():
    import re
    from django.core import mail

    cache.clear()
    mail.outbox.clear()
    client = APIClient()

    reg = client.post(
        "/api/auth/registro/",
        {"email": "otp_user@ejemplo.ve", "password": "ClaveSegura#2026!", "nombre_completo": "Usuario OTP"},
        format="json",
    )
    assert reg.status_code == 201
    assert reg.data["usuario"]["email_verificado"] is False
    assert len(mail.outbox) == 1
    match = re.search(r"\b(\d{6})\b", mail.outbox[0].body)
    assert match is not None
    codigo_inicial = match.group(1)

    client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['access']}")

    # Reenvío inmediato debe devolver 429 (cooldown 60s)
    res_cd = client.post("/api/auth/reenviar-verificacion/")
    assert res_cd.status_code == 429
    assert res_cd.data["retry_after"] > 0

    # Código incorrecto decrementa intentos y no verifica
    bad_code = "000000" if codigo_inicial != "000000" else "999999"
    res_bad = client.post("/api/auth/verificar-correo/", {"codigo": bad_code}, format="json")
    assert res_bad.status_code == 400

    # Agotar los 5 intentos invalida el OTP
    for _ in range(4):
        res_fail = client.post("/api/auth/verificar-correo/", {"codigo": bad_code}, format="json")
        assert res_fail.status_code == 400
    res_expired = client.post("/api/auth/verificar-correo/", {"codigo": codigo_inicial}, format="json")
    assert res_expired.status_code == 400

    # Limpiar cooldown y reenviar nuevo código
    user = Usuario.objects.get(email="otp_user@ejemplo.ve")
    cache.delete(f"email_otp_cd:{user.id}")
    mail.outbox.clear()
    res_resend = client.post("/api/auth/reenviar-verificacion/")
    assert res_resend.status_code == 200
    assert len(mail.outbox) == 1
    nuevo_codigo = re.search(r"\b(\d{6})\b", mail.outbox[0].body).group(1)

    # Verificar con el nuevo código válido
    res_ok = client.post("/api/auth/verificar-correo/", {"codigo": nuevo_codigo}, format="json")
    assert res_ok.status_code == 200
    assert res_ok.data["usuario"]["email_verificado"] is True
    user.refresh_from_db()
    assert user.email_verificado is True

