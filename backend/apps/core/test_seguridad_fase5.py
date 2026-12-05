import io
import json
import uuid
from datetime import date
from decimal import Decimal
from unittest import mock

import pytest
from django.core import mail
from django.test import override_settings
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble
from apps.core import notificaciones, tasks
from apps.finanzas.models import Gasto, Periodo, TasaCambio
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.services import aprobar_pago, rechazar_pago, reportar_pago
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db
PWD = "Clave-segura-123"


def _login(email, https=False):
    c = APIClient()
    extra = {"HTTP_X_FORWARDED_PROTO": "https"} if https else {}
    r = c.post("/api/auth/login/", {"email": email, "password": PWD}, format="json", **extra)
    assert r.status_code == 200
    return r.data["access"]


def _client(email, condo_id=None):
    c = APIClient()
    extra = {"HTTP_X_CONDOMINIO_ID": str(condo_id)} if condo_id else {}
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {_login(email)}", **extra)
    return c


# ------------------------------------------------------- Notificaciones ----
@override_settings(
    EMAIL_PROVIDER="smtp",
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
    FRONTEND_URL="https://app.condogest.ve",
)
def test_notificaciones_aviso_pago_aprobado_y_rechazado(
    admin, condo, inmuebles, vecino, tasas, nuevo_periodo, django_capture_on_commit_callbacks
):
    mail.outbox.clear()
    p = nuevo_periodo(1, [("400.00", "cuota_fija", {})])

    with mock.patch.object(tasks.notificar_avisos_periodo_task, "delay") as m_delay:
        with django_capture_on_commit_callbacks(execute=True):
            generar_avisos_periodo(p.id, admin)
        m_delay.assert_called_once_with(str(p.id))

    res = tasks.notificar_avisos_periodo_task(str(p.id))
    assert res["enviados"] == 4
    assert len(mail.outbox) == 4
    assert "Aviso de Cobro" in mail.outbox[0].subject
    assert "https://app.condogest.ve/portal" in mail.outbox[0].body

    # Pago aprobado
    mail.outbox.clear()
    pago_ok = reportar_pago(inmuebles[0], vecino, date(2026, 1, 1), "zelle", "USD", Decimal("110.00"), referencia="Z-100")
    with mock.patch.object(tasks.notificar_pago_aprobado_task, "delay") as m_ap:
        with django_capture_on_commit_callbacks(execute=True):
            aprobar_pago(pago_ok.id, admin)
        m_ap.assert_called_once_with(str(pago_ok.id))

    res_ap = tasks.notificar_pago_aprobado_task(str(pago_ok.id))
    assert res_ap["enviados"] == 1
    assert len(mail.outbox) == 1
    assert "Pago Aprobado" in mail.outbox[0].subject
    assert "Z-100" in mail.outbox[0].body

    # Pago rechazado
    mail.outbox.clear()
    pago_bad = reportar_pago(inmuebles[1], vecino, date(2026, 1, 1), "zelle", "USD", Decimal("50.00"), referencia="Z-ERR")
    with mock.patch.object(tasks.notificar_pago_rechazado_task, "delay") as m_rec:
        with django_capture_on_commit_callbacks(execute=True):
            rechazar_pago(pago_bad.id, admin, "Referencia no encontrada en banco")
        m_rec.assert_called_once_with(str(pago_bad.id))

    res_rec = tasks.notificar_pago_rechazado_task(str(pago_bad.id))
    assert res_rec["enviados"] == 1
    assert len(mail.outbox) == 1
    assert "Pago Rechazado" in mail.outbox[0].subject
    assert "Referencia no encontrada en banco" in mail.outbox[0].body


def test_enviar_correo_resend_y_sendgrid():
    resp_ok = mock.MagicMock()
    resp_ok.status = 200
    cm = mock.MagicMock()
    cm.__enter__.return_value = resp_ok

    with override_settings(EMAIL_PROVIDER="resend", RESEND_API_KEY="re_test_123"):
        with mock.patch("urllib.request.urlopen", return_value=cm) as m_open:
            n = notificaciones.enviar_correo(["a@x.com"], "Hola", "Texto", "<p>Hola</p>")
            assert n == 1
            req = m_open.call_args.args[0]
            assert req.full_url == "https://api.resend.com/emails"
            assert req.headers["Authorization"] == "Bearer re_test_123"
            body = json.loads(req.data.decode())
            assert body["to"] == ["a@x.com"]

    with override_settings(EMAIL_PROVIDER="sendgrid", SENDGRID_API_KEY="SG.test_123"):
        with mock.patch("urllib.request.urlopen", return_value=cm) as m_open:
            n = notificaciones.enviar_correo(["b@x.com"], "Hola SG", "Texto", "<p>SG</p>")
            assert n == 1
            req = m_open.call_args.args[0]
            assert req.full_url == "https://api.sendgrid.com/v3/mail/send"
            assert req.headers["Authorization"] == "Bearer SG.test_123"


# --------------------------------------------------------- Rate Limiting ----
def test_rate_limiting_login_devuelve_429():
    Usuario.objects.create_user(email="ratelimit@x.com", password=PWD)
    c = APIClient()
    for i in range(5):
        r = c.post("/api/auth/login/", {"email": "ratelimit@x.com", "password": "wrong"}, format="json")
        assert r.status_code == 401, f"Intento {i + 1} esperaba 401 y dio {r.status_code}"
    r6 = c.post("/api/auth/login/", {"email": "ratelimit@x.com", "password": "wrong"}, format="json")
    assert r6.status_code == 429


# ------------------------------------------------------- Matriz Permisos ----
def test_matriz_permisos_y_aislamiento_endpoints_fase4():
    TasaCambio.objects.create(fecha=date.today(), moneda="USD", tasa_ves=Decimal("52.0000"))
    TasaCambio.objects.create(fecha=date.today(), moneda="EUR", tasa_ves=Decimal("56.0000"))

    c1 = Condominio.objects.create(nombre="C1", rif="J-500001")
    c2 = Condominio.objects.create(nombre="C2", rif="J-500002")

    adm1 = Usuario.objects.create_user(email="adm1@x.com", password=PWD)
    prop1 = Usuario.objects.create_user(email="prop1@x.com", password=PWD)
    prop2 = Usuario.objects.create_user(email="prop2@x.com", password=PWD)

    MiembroCondominio.objects.create(usuario=adm1, condominio=c1, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=prop1, condominio=c1, rol=Rol.PROPIETARIO)
    MiembroCondominio.objects.create(usuario=prop2, condominio=c2, rol=Rol.ADMINISTRADOR)

    inm1 = Inmueble.objects.create(condominio=c1, identificador="1A", alicuota=Decimal("100"), propietario=prop1)
    p1 = Periodo.objects.create(condominio=c1, anio=2026, mes=1)
    g1 = Gasto.objects.create(condominio=c1, periodo=p1, categoria="Agua", monto_base=Decimal("50"), tipo_reparto="cuota_fija")
    pago1 = reportar_pago(inm1, prop1, date.today(), "zelle", "USD", Decimal("25"), referencia="REF-1")

    cli_prop = _client("prop1@x.com", c1.id)
    # Propietario bloqueado (403) en todos los endpoints exclusivos de administración
    checks_prop_403 = [
        cli_prop.post("/api/inmuebles/", {"identificador": "9Z", "alicuota": "10", "propietario_email": "x@x.com"}, format="json"),
        cli_prop.post("/api/inmuebles/importar/"),
        cli_prop.post("/api/periodos/", {"anio": 2026, "mes": 2}, format="json"),
        cli_prop.post(f"/api/periodos/{p1.id}/emitir/"),
        cli_prop.get("/api/gastos/"),
        cli_prop.post("/api/gastos/", {"periodo": str(p1.id), "categoria": "X", "monto_base": "10", "tipo_reparto": "cuota_fija"}, format="json"),
        cli_prop.post(f"/api/gastos/{g1.id}/anular/", {"motivo": "x"}, format="json"),
        cli_prop.get("/api/dashboard/"),
        cli_prop.post(f"/api/pagos/{pago1.id}/aprobar/"),
        cli_prop.post(f"/api/pagos/{pago1.id}/rechazar/", {"motivo": "x"}, format="json"),
        cli_prop.get("/api/reportes/morosidad.xlsx"),
        cli_prop.get("/api/reportes/gastos.xlsx"),
        cli_prop.get("/api/reportes/pagos.xlsx"),
    ]
    for resp in checks_prop_403:
        assert resp.status_code == 403, f"Se esperaba 403 y dio {resp.status_code}: {resp.request}"

    # Admin de c2 intentando acceder a c1 recibe 403 en todos los endpoints nuevos
    cli_c2_a_c1 = _client("prop2@x.com", c1.id)
    for resp in (
        cli_c2_a_c1.get("/api/dashboard/"),
        cli_c2_a_c1.get("/api/periodos/"),
        cli_c2_a_c1.get("/api/gastos/"),
        cli_c2_a_c1.get("/api/avisos/"),
        cli_c2_a_c1.get("/api/pagos/"),
        cli_c2_a_c1.get("/api/residente/resumen/"),
    ):
        assert resp.status_code == 403

    # Admin de c1 intentando operar sobre recurso de c1 con ID inexistente devuelve 404 (aislamiento)
    cli_adm1 = _client("adm1@x.com", c1.id)
    assert cli_adm1.post(f"/api/pagos/{uuid.uuid4()}/aprobar/").status_code == 404


# -------------------------------------------- Healthcheck & Hardening SSL ----
def test_healthcheck_publico():
    r = APIClient().get("/api/health/")
    assert r.status_code == 200
    assert r.data["status"] == "ok"
    assert r.data["db"] == "ok"
    assert r.data["redis"] == "ok"


@override_settings(
    DEBUG=False,
    SECURE_SSL_REDIRECT=True,
    SECURE_PROXY_SSL_HEADER=("HTTP_X_FORWARDED_PROTO", "https"),
    SECURE_HSTS_SECONDS=31536000,
    SECURE_HSTS_INCLUDE_SUBDOMAINS=True,
    SECURE_HSTS_PRELOAD=True,
    SECURE_CONTENT_TYPE_NOSNIFF=True,
    X_FRAME_OPTIONS="DENY",
)
def test_hardening_produccion_https_headers_y_schema_protegido():
    c = APIClient()
    # Sin X-Forwarded-Proto: https -> redirige 301 a HTTPS
    r_http = c.get("/api/health/")
    assert r_http.status_code == 301
    assert r_http["Location"].startswith("https://")

    # Con X-Forwarded-Proto: https -> 200 con headers SSL/seguridad activos
    r_https = c.get("/api/health/", HTTP_X_FORWARDED_PROTO="https")
    assert r_https.status_code == 200
    assert "max-age=31536000" in r_https["Strict-Transport-Security"]
    assert r_https["X-Content-Type-Options"] == "nosniff"
    assert r_https["X-Frame-Options"] == "DENY"

    # En DEBUG=False, /api/schema/ exige usuario staff/admin
    r_schema_anon = c.get("/api/schema/", HTTP_X_FORWARDED_PROTO="https")
    assert r_schema_anon.status_code == 401

    Usuario.objects.create_user(email="normal@x.com", password=PWD, is_staff=False)
    tok_normal = _login("normal@x.com", https=True)
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {tok_normal}")
    assert c.get("/api/schema/", HTTP_X_FORWARDED_PROTO="https").status_code == 403

    Usuario.objects.create_superuser(email="staff@x.com", password=PWD)
    tok_staff = _login("staff@x.com", https=True)
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {tok_staff}")
    assert c.get("/api/schema/", HTTP_X_FORWARDED_PROTO="https").status_code == 200

