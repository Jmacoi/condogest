import json
import urllib.request
from decimal import Decimal

from celery import shared_task
from django.conf import settings
from django.utils import timezone

from .models import TasaCambio


def descargar_tasas_bcv():
    """Devuelve {'USD': Decimal, 'EUR': Decimal} con la tasa oficial BCV."""
    req = urllib.request.Request(settings.BCV_API_URL, headers={"User-Agent": "condominios/1.0"})
    with urllib.request.urlopen(req, timeout=20) as resp:
        datos = json.loads(resp.read().decode("utf-8"), parse_float=Decimal)
    tasas = {}
    for item in datos:
        if item.get("fuente") == "oficial" and item.get("moneda") in ("USD", "EUR") and item.get("promedio"):
            tasas[item["moneda"]] = Decimal(item["promedio"]).quantize(Decimal("0.0001"))
    faltan = {"USD", "EUR"} - set(tasas)
    if faltan:
        raise ValueError(f"La fuente no devolvió tasa para: {sorted(faltan)}")
    return tasas


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=60, max_retries=5)
def actualizar_tasas_bcv(self, fecha=None):
    fecha = fecha or timezone.localdate()
    guardadas = {}
    for moneda, tasa in descargar_tasas_bcv().items():
        obj, _ = TasaCambio.objects.update_or_create(
            fecha=fecha, moneda=moneda, fuente="BCV", defaults={"tasa_ves": tasa}
        )
        guardadas[moneda] = str(obj.tasa_ves)
    return guardadas
