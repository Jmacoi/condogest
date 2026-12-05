import json
import uuid
from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

import pytest
from django.core import mail
from django.test import override_settings
from rest_framework.test import APIClient

from apps.core import notificaciones
from apps.core.models import HistorialNotificacion
from apps.finanzas.models import AvisoCobro, Gasto, Periodo
from apps.finanzas.services import generar_avisos_periodo
from apps.pagos.models import Pago
from apps.pagos.services import rechazar_pago

pytestmark = pytest.mark.django_db
D = Decimal


def _api(user, condo):
    c = APIClient()
    c.force_authenticate(user)
    c.credentials(HTTP_X_CONDOMINIO_ID=str(condo.id))
    return c


@override_settings(
    EMAIL_PROVIDER="smtp",
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
def test_notificacion_morosos_con_pdf_adjunto_y_antispam(admin, vecino, condo, inmuebles, tasas):
    mail.outbox.clear()
    p = Periodo.objects.create(condominio=condo, anio=2026, mes=1)
    Gasto.objects.create(condominio=condo, periodo=p, categoria="Agua", monto_base=D("400.00"), tipo_reparto="cuota_fija")
    avisos = generar_avisos_periodo(p.id, admin)
    # Vencido hace 15 días
    AvisoCobro.objects.filter(periodo=p).update(fecha_vencimiento=date.today() - timedelta(days=15))

    fake_pdf = b"%PDF-1.4\n%fake-aviso-pdf\n%%EOF"
    with mock.patch("apps.reportes.pdf.aviso_pdf", return_value=fake_pdf):
        # 1er envío automático (forzar=False) debe enviar a los 4 inmuebles con PDF adjunto
        r1 = notificaciones.ejecutar_cobranza_condominio(condo, forzar=False)
        assert r1["enviados"] == 4
        assert r1["omitidos_antispam"] == 0
        assert len(mail.outbox) == 4
        assert len(mail.outbox[0].attachments) == 1
        nombre, contenido, mime = mail.outbox[0].attachments[0]
        assert nombre.endswith(".pdf") and contenido == fake_pdf and mime == "application/pdf"
        assert HistorialNotificacion.objects.filter(condominio=condo, tipo="morosidad", adjunto_pdf=True).count() == 4

        # 2do envío automático inmediato debe omitirse por anti-spam
        mail.outbox.clear()
        r2 = notificaciones.ejecutar_cobranza_condominio(condo, forzar=False)
        assert r2["enviados"] == 0
        assert r2["omitidos_antispam"] == 4
        assert len(mail.outbox) == 0

        # Envío manual por API para 1 inmueble con forzar=True sí envía
        cli = _api(admin, condo)
        r_api = cli.post(
            "/api/morosidad/notificar/",
            {"inmueble_id": str(inmuebles[0].id), "forzar": True},
            format="json",
        )
        assert r_api.status_code == 200
        assert r_api.data["enviados"] == 1
        assert len(mail.outbox) == 1
        assert len(mail.outbox[0].attachments) == 1

        # Residente no puede disparar cobranza ni ver historial
        assert _api(vecino, condo).post("/api/morosidad/notificar/", {}, format="json").status_code == 403
        assert _api(vecino, condo).get("/api/morosidad/historial/").status_code == 403

        # Admin actualiza política y consulta historial
        r_pol = cli.put("/api/morosidad/politica/", {"dias_gracia_morosidad": 10, "mensaje_personalizado": "Pagar pronto"}, format="json")
        assert r_pol.status_code == 200 and r_pol.data["dias_gracia_morosidad"] == 10
        r_hist = cli.get("/api/morosidad/historial/")
        assert r_hist.status_code == 200 and len(r_hist.data) == 5


def test_adjuntos_pdf_en_resend_y_sendgrid():
    resp_ok = mock.MagicMock()
    resp_ok.status = 200
    cm = mock.MagicMock()
    cm.__enter__.return_value = resp_ok
    adj = [("aviso-001.pdf", b"%PDF-test", "application/pdf")]

    with override_settings(EMAIL_PROVIDER="resend", RESEND_API_KEY="re_key"):
        with mock.patch("urllib.request.urlopen", return_value=cm) as m_open:
            notificaciones.enviar_correo(["a@x.com"], "Asunto", "Txt", "<p>Hi</p>", adjuntos=adj)
            body = json.loads(m_open.call_args.args[0].data.decode())
            assert body["attachments"][0]["filename"] == "aviso-001.pdf"

    with override_settings(EMAIL_PROVIDER="sendgrid", SENDGRID_API_KEY="SG_key"):
        with mock.patch("urllib.request.urlopen", return_value=cm) as m_open:
            notificaciones.enviar_correo(["a@x.com"], "Asunto", "Txt", "<p>Hi</p>", adjuntos=adj)
            body = json.loads(m_open.call_args.args[0].data.decode())
            assert body["attachments"][0]["filename"] == "aviso-001.pdf"
            assert body["attachments"][0]["type"] == "application/pdf"


@override_settings(PAGO_COOLDOWN_SECONDS=60)
def test_pago_idempotencia_cooldown_y_referencia_duplicada(admin, vecino, condo, inmuebles, tasas):
    cli = _api(vecino, condo)
    idem = str(uuid.uuid4())
    payload = {
        "inmueble": str(inmuebles[0].id),
        "fecha_pago": "2026-01-01",
        "metodo": "pago_movil",
        "moneda_original": "VES",
        "monto_original": "365.00",
        "referencia": "REF-UNICA-999",
    }

    # 1. Primer envío crea el pago (201)
    r1 = cli.post("/api/pagos/", payload, format="json", HTTP_IDEMPOTENCY_KEY=idem)
    assert r1.status_code == 201
    pago_id = r1.data["id"]

    # 2. Reintento con la MISMA Idempotency-Key devuelve 200 con el mismo pago (sin duplicar ni dar 429)
    r2 = cli.post("/api/pagos/", payload, format="json", HTTP_IDEMPOTENCY_KEY=idem)
    assert r2.status_code == 200
    assert r2.data["id"] == pago_id
    assert Pago.objects.filter(condominio=condo).count() == 1

    # 3. Nuevo envío inmediato con otra clave dispara cooldown 429 con retry_after
    r3 = cli.post(
        "/api/pagos/",
        {**payload, "referencia": "REF-OTRA-888"},
        format="json",
        HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
    )
    assert r3.status_code == 429
    assert r3.data["retry_after"] >= 1

    # 4. Sin cooldown (simulando que ya pasaron los 60s), misma referencia activa -> 409 Conflict
    with override_settings(PAGO_COOLDOWN_SECONDS=0):
        r4 = cli.post(
            "/api/pagos/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
        )
        assert r4.status_code == 409

        # 5. Si el admin rechaza el pago original, el vecino SÍ puede volver a reportar esa referencia
        rechazar_pago(pago_id, admin, "Captura borrosa")
        r5 = cli.post(
            "/api/pagos/",
            payload,
            format="json",
            HTTP_IDEMPOTENCY_KEY=str(uuid.uuid4()),
        )
        assert r5.status_code == 201
        assert Pago.objects.filter(condominio=condo).count() == 2
