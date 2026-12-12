import json
import logging
import re
import ssl
import time
import urllib.request
from decimal import Decimal, InvalidOperation

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from .models import TasaCambio

logger = logging.getLogger(__name__)

COOLDOWN_CACHE_KEY = "bcv_sync_cooldown"
META_CACHE_KEY = "bcv_last_sync_meta"
USER_AGENT = "CondoGest/1.0 (+https://condogest-two.vercel.app)"


class BCVCooldownError(Exception):
    def __init__(self, retry_after: int):
        self.retry_after = max(1, int(retry_after))
        super().__init__(
            f"Las tasas BCV se sincronizaron recientemente. Intenta nuevamente en {self.retry_after} segundos."
        )


def _cooldown_seconds() -> int:
    return int(getattr(settings, "BCV_SYNC_COOLDOWN_SECONDS", 300))


def segundos_cooldown_bcv() -> int:
    until = cache.get(COOLDOWN_CACHE_KEY)
    if not until:
        return 0
    return max(0, int(round(float(until) - time.time())))


def _parse_decimal_rate(raw) -> Decimal:
    """Convierte valores JSON/HTML (incluyendo coma decimal venezolana) a Decimal exacto > 0."""
    if raw is None:
        raise ValueError("Tasa vacía")
    if isinstance(raw, Decimal):
        val = raw
    else:
        txt = str(raw).strip()
        if not txt:
            raise ValueError("Tasa vacía")
        # Soporta "56,8245" o "1.234,5678"
        if "," in txt and "." in txt:
            txt = txt.replace(".", "").replace(",", ".")
        elif "," in txt:
            txt = txt.replace(",", ".")
        try:
            val = Decimal(txt)
        except InvalidOperation as exc:
            raise ValueError(f"Valor de tasa inválido: {raw!r}") from exc

    if not val.is_finite() or val <= Decimal("0"):
        raise ValueError(f"Tasa fuera de rango válido: {val}")
    return val.quantize(Decimal("0.0001"))


def consultar_fuente_primaria() -> dict[str, Decimal]:
    """Consulta la API JSON primaria de tasas oficiales BCV (USD y EUR)."""
    url = getattr(settings, "BCV_API_URL", "https://ve.dolarapi.com/v1/cotizaciones")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=12) as resp:
        datos = json.loads(resp.read().decode("utf-8"), parse_float=Decimal)

    if not isinstance(datos, list):
        raise ValueError("Formato JSON inesperado en fuente primaria BCV.")

    tasas: dict[str, Decimal] = {}
    for item in datos:
        if not isinstance(item, dict):
            continue
        moneda = str(item.get("moneda") or "").upper()
        fuente = str(item.get("fuente") or "").lower()
        if moneda in ("USD", "EUR") and (fuente in ("oficial", "bcv", "") or moneda not in tasas):
            bruto = item.get("promedio") or item.get("venta") or item.get("compra")
            if bruto is not None:
                tasas[moneda] = _parse_decimal_rate(bruto)

    faltan = {"USD", "EUR"} - set(tasas)
    if faltan:
        raise ValueError(f"La fuente primaria no devolvió tasa para: {sorted(faltan)}")
    return tasas


def _extraer_tasa_html_bcv(html: str, element_id: str) -> Decimal:
    patron = rf'id=["\']{element_id}["\'][^>]*>.*?<strong[^>]*>\s*([0-9.,]+)\s*</strong>'
    match = re.search(patron, html, flags=re.IGNORECASE | re.DOTALL)
    if not match:
        raise ValueError(f"No se encontró el bloque #{element_id} en el HTML del BCV.")
    return _parse_decimal_rate(match.group(1))


def consultar_fallback_bcv() -> dict[str, Decimal]:
    """Fallback: scraping directo al portal oficial bcv.org.ve para USD y EUR."""
    url = getattr(settings, "BCV_SCRAPING_URL", "https://www.bcv.org.ve/")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    ctx = ssl.create_default_context()
    if not getattr(settings, "BCV_VERIFY_SSL", False):
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE

    with urllib.request.urlopen(req, timeout=12, context=ctx) as resp:
        html = resp.read().decode("utf-8", errors="ignore")

    return {
        "USD": _extraer_tasa_html_bcv(html, "dolar"),
        "EUR": _extraer_tasa_html_bcv(html, "euro"),
    }


def _ultimo_snapshot_bd(fecha) -> dict:
    usd = TasaCambio.objects.filter(moneda="USD", fuente="BCV", fecha__lte=fecha).order_by("-fecha").first()
    eur = TasaCambio.objects.filter(moneda="EUR", fuente="BCV", fecha__lte=fecha).order_by("-fecha").first()
    eur_usd = None
    if usd and eur and usd.tasa_ves > 0:
        eur_usd = f"{(eur.tasa_ves / usd.tasa_ves).quantize(Decimal('0.000001'))}"
    ultima = None
    fechas_act = [x.actualizado_en for x in (usd, eur) if x is not None]
    if fechas_act:
        ultima = max(fechas_act).isoformat()
    return {
        "usd": f"{usd.tasa_ves:.4f}" if usd else None,
        "eur": f"{eur.tasa_ves:.4f}" if eur else None,
        "usd_ves": f"{usd.tasa_ves:.4f}" if usd else None,
        "eur_ves": f"{eur.tasa_ves:.4f}" if eur else None,
        "fecha_usd": str(usd.fecha) if usd else None,
        "fecha_eur": str(eur.fecha) if eur else None,
        "eur_usd": eur_usd,
        "ultima_actualizacion": ultima,
    }


def sincronizar_tasas_bcv(fecha=None, *, respetar_cooldown: bool = False) -> dict:
    """Sincroniza USD y EUR BCV con cascada primaria -> fallback HTML -> resguardo en BD."""
    if respetar_cooldown:
        rem = segundos_cooldown_bcv()
        if rem > 0:
            raise BCVCooldownError(rem)

    fecha = fecha or timezone.localdate()
    tasas: dict[str, Decimal] | None = None
    fuente_usada = "resguardo_bd"

    try:
        tasas = consultar_fuente_primaria()
        fuente_usada = "primaria"
    except Exception as exc_primaria:
        logger.warning("Fuente primaria BCV falló (%s). Activando fallback bcv.org.ve...", exc_primaria)
        try:
            tasas = consultar_fallback_bcv()
            fuente_usada = "fallback_bcv"
        except Exception as exc_fallback:
            logger.error(
                "Ambas fuentes BCV fallaron (primaria=%s | fallback=%s). Conservando última tasa válida en BD.",
                exc_primaria,
                exc_fallback,
            )

    actualizado = False
    if tasas:
        for moneda, tasa in tasas.items():
            TasaCambio.objects.update_or_create(
                fecha=fecha,
                moneda=moneda,
                fuente="BCV",
                defaults={"tasa_ves": tasa},
            )
        actualizado = True

    ahora_iso = timezone.now().isoformat()
    cooldown = _cooldown_seconds()
    cache.set(COOLDOWN_CACHE_KEY, time.time() + cooldown, timeout=cooldown)
    if actualizado:
        cache.set(
            META_CACHE_KEY,
            {"fuente": fuente_usada, "ultima_actualizacion": ahora_iso},
            timeout=24 * 3600,
        )

    snap = _ultimo_snapshot_bd(fecha)
    return {
        **snap,
        "fuente": fuente_usada,
        "actualizado": actualizado,
        "ultima_actualizacion": ahora_iso if actualizado else snap["ultima_actualizacion"],
        "cooldown_seconds": cooldown,
    }
