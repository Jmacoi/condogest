import io
import json
import logging
from datetime import date
from decimal import Decimal
from unittest.mock import patch

import pytest
from django.conf import settings
from django.core.cache import cache
from django.utils import timezone
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Moneda
from apps.finanzas.bcv import sincronizar_tasas_bcv
from apps.finanzas.models import TasaCambio
from apps.finanzas.tasks import actualizar_tasas_bcv
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


class _FakeResponse:
    def __init__(self, body: bytes):
        self._buf = io.BytesIO(body)

    def read(self) -> bytes:
        return self._buf.read()

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


@pytest.mark.django_db
def test_sincronizar_bcv_fuente_primaria_mock():
    cache.clear()
    payload = json.dumps(
        [
            {"fuente": "oficial", "moneda": "USD", "promedio": 54.3210},
            {"fuente": "oficial", "moneda": "EUR", "promedio": 59.8765},
        ]
    ).encode("utf-8")

    with patch("apps.finanzas.bcv.urllib.request.urlopen", return_value=_FakeResponse(payload)):
        res = sincronizar_tasas_bcv(fecha=date(2026, 12, 11), respetar_cooldown=False)

    assert res["fuente"] == "primaria"
    assert res["actualizado"] is True
    assert res["usd"] == "54.3210"
    assert res["eur"] == "59.8765"

    usd = TasaCambio.objects.get(fecha=date(2026, 12, 11), moneda="USD", fuente="BCV")
    eur = TasaCambio.objects.get(fecha=date(2026, 12, 11), moneda="EUR", fuente="BCV")
    assert usd.tasa_ves == Decimal("54.3210")
    assert eur.tasa_ves == Decimal("59.8765")

    # Re-ejecución mismo día actualiza sin crear duplicados
    payload2 = json.dumps(
        [
            {"fuente": "oficial", "moneda": "USD", "promedio": 55.1000},
            {"fuente": "oficial", "moneda": "EUR", "promedio": 60.2000},
        ]
    ).encode("utf-8")
    with patch("apps.finanzas.bcv.urllib.request.urlopen", return_value=_FakeResponse(payload2)):
        sincronizar_tasas_bcv(fecha=date(2026, 12, 11), respetar_cooldown=False)

    assert TasaCambio.objects.filter(fecha=date(2026, 12, 11), fuente="BCV").count() == 2
    assert TasaCambio.objects.get(fecha=date(2026, 12, 11), moneda="USD", fuente="BCV").tasa_ves == Decimal("55.1000")


@pytest.mark.django_db
def test_sincronizar_bcv_fallback_scraping():
    cache.clear()
    html_bcv = (
        '<div id="dolar"><div><strong> 56,8245 </strong></div></div>'
        '<div id="euro"><div><strong> 61,9512 </strong></div></div>'
    ).encode("utf-8")

    def fake_urlopen(req, *args, **kwargs):
        if "bcv.org.ve" in req.full_url:
            return _FakeResponse(html_bcv)
        raise TimeoutError("Fuente primaria caída")

    with patch("apps.finanzas.bcv.urllib.request.urlopen", side_effect=fake_urlopen):
        res = sincronizar_tasas_bcv(fecha=date(2026, 12, 11), respetar_cooldown=False)

    assert res["fuente"] == "fallback_bcv"
    assert res["actualizado"] is True
    assert res["usd"] == "56.8245"
    assert res["eur"] == "61.9512"
    assert TasaCambio.objects.get(fecha=date(2026, 12, 11), moneda="USD", fuente="BCV").tasa_ves == Decimal("56.8245")
    assert TasaCambio.objects.get(fecha=date(2026, 12, 11), moneda="EUR", fuente="BCV").tasa_ves == Decimal("61.9512")


@pytest.mark.django_db
def test_sincronizar_bcv_fallo_total_conserva_ultima_tasa(caplog):
    cache.clear()
    hoy = timezone.localdate()
    TasaCambio.objects.create(fecha=hoy, moneda="USD", fuente="BCV", tasa_ves=Decimal("52.4800"))
    TasaCambio.objects.create(fecha=hoy, moneda="EUR", fuente="BCV", tasa_ves=Decimal("56.8200"))

    corrupt_json = json.dumps([{"fuente": "oficial", "moneda": "USD", "promedio": -5}]).encode("utf-8")

    def fake_urlopen(req, *args, **kwargs):
        if "bcv.org.ve" in req.full_url:
            return _FakeResponse(b"<html><body>sin tasas</body></html>")
        return _FakeResponse(corrupt_json)

    with caplog.at_level(logging.ERROR, logger="apps.finanzas.bcv"):
        with patch("apps.finanzas.bcv.urllib.request.urlopen", side_effect=fake_urlopen):
            res = sincronizar_tasas_bcv(fecha=hoy, respetar_cooldown=False)

    assert res["fuente"] == "resguardo_bd"
    assert res["actualizado"] is False
    assert res["usd"] == "52.4800"
    assert res["eur"] == "56.8200"
    assert any("Ambas fuentes BCV fallaron" in rec.message for rec in caplog.records)
    assert TasaCambio.objects.get(fecha=hoy, moneda="USD", fuente="BCV").tasa_ves == Decimal("52.4800")


@pytest.mark.django_db
def test_endpoint_sincronizar_cooldown_y_permisos():
    cache.clear()
    admin = Usuario.objects.create_user(email="bcv_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="bcv_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    condo = Condominio.objects.create(nombre="Condo BCV", rif="J-80000001-1", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    client = APIClient()

    # No autenticado -> 401
    assert client.post("/api/tasas/sincronizar/").status_code == 401

    # Residente -> 403
    client.force_authenticate(user=residente)
    assert client.post("/api/tasas/sincronizar/", HTTP_X_CONDOMINIO_ID=str(condo.id)).status_code == 403

    # Admin -> 200 primera llamada, 429 segunda llamada dentro de cooldown sin re-consultar HTTP
    client.force_authenticate(user=admin)
    payload = json.dumps(
        [
            {"fuente": "oficial", "moneda": "USD", "promedio": 57.1234},
            {"fuente": "oficial", "moneda": "EUR", "promedio": 62.5678},
        ]
    ).encode("utf-8")

    with patch("apps.finanzas.bcv.urllib.request.urlopen", return_value=_FakeResponse(payload)) as mock_http:
        r1 = client.post("/api/tasas/sincronizar/", HTTP_X_CONDOMINIO_ID=str(condo.id))
        assert r1.status_code == 200, r1.data
        assert r1.data["usd"] == "57.1234"
        assert r1.data["eur"] == "62.5678"
        assert r1.data["fuente"] == "primaria"
        assert r1.data["ultima_actualizacion"]

        r2 = client.post("/api/tasas/sincronizar/", HTTP_X_CONDOMINIO_ID=str(condo.id))
        assert r2.status_code == 429
        assert r2.data["retry_after"] > 0
        mock_http.assert_called_once()


@pytest.mark.django_db
def test_celery_beat_schedule_tasas_bcv():
    assert "actualizar-tasas-bcv" in settings.CELERY_BEAT_SCHEDULE
    assert settings.CELERY_BEAT_SCHEDULE["actualizar-tasas-bcv"]["task"] == "apps.finanzas.tasks.actualizar_tasas_bcv"

    cache.clear()
    payload = json.dumps(
        [
            {"fuente": "oficial", "moneda": "USD", "promedio": 58.0000},
            {"fuente": "oficial", "moneda": "EUR", "promedio": 63.0000},
        ]
    ).encode("utf-8")
    with patch("apps.finanzas.bcv.urllib.request.urlopen", return_value=_FakeResponse(payload)):
        res = actualizar_tasas_bcv.run()
    assert res["usd"] == "58.0000"
    assert res["eur"] == "63.0000"
