import hashlib
import hmac
import logging
import secrets
import time
from html import escape

from django.core.cache import cache

from apps.core.money import ServicioError
from apps.core.notificaciones import enviar_correo

logger = logging.getLogger(__name__)

OTP_TTL_SECONDS = 15 * 60  # 15 minutos
OTP_COOLDOWN_SECONDS = 60  # 60 segundos entre reenvíos
OTP_MAX_INTENTOS = 5


def _otp_key(user_id) -> str:
    return f"email_otp:{user_id}"


def _cooldown_key(user_id) -> str:
    return f"email_otp_cd:{user_id}"


def _hash_otp(user_id, codigo: str) -> str:
    raw = f"{user_id}:{codigo}".encode("utf-8")
    return hashlib.sha256(raw).hexdigest()


def generar_codigo_otp() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


def segundos_cooldown_restantes(user) -> int:
    until = cache.get(_cooldown_key(user.id))
    if not until:
        return 0
    return max(0, int(round(float(until) - time.time())))


def enviar_codigo_verificacion(user, *, respetar_cooldown: bool = False) -> tuple[str, int]:
    """Genera un OTP de 6 dígitos, lo guarda hasheado en caché y lo envía por correo.
    Retorna (codigo, cooldown_seconds). Si respetar_cooldown=True y está en cooldown, lanza ServicioError.
    """
    if respetar_cooldown:
        rem = segundos_cooldown_restantes(user)
        if rem > 0:
            raise ServicioError(f"Debes esperar {rem} segundos antes de solicitar un nuevo código.")

    codigo = generar_codigo_otp()
    cache.set(
        _otp_key(user.id),
        {"hash": _hash_otp(user.id, codigo), "intentos": 0},
        timeout=OTP_TTL_SECONDS,
    )
    cache.set(
        _cooldown_key(user.id),
        time.time() + OTP_COOLDOWN_SECONDS,
        timeout=OTP_COOLDOWN_SECONDS,
    )

    nombre = user.nombre_completo or user.email
    asunto = f"Tu código de verificación CondoGest: {codigo}"
    texto = (
        f"Hola {nombre},\n\n"
        f"Tu código de verificación de correo electrónico en CondoGest es:\n\n"
        f"    {codigo}\n\n"
        f"Este código expira en 15 minutos. Si no solicitaste este registro, puedes ignorar este mensaje.\n"
    )
    html = (
        "<!DOCTYPE html><html lang='es'><body style='font-family:Arial,sans-serif;background:#e0e5ec;"
        "color:#1e293b;padding:24px;margin:0;'>"
        "<div style='max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;'>"
        "<div style='background:#065f46;color:#ffffff;padding:20px 24px;'>"
        "<p style='margin:0;font-size:12px;opacity:0.9;'>CondoGest</p>"
        "<h2 style='margin:4px 0 0;font-size:20px;'>Verifica tu correo electrónico</h2>"
        "</div>"
        "<div style='padding:24px;'>"
        f"<p style='margin:0 0 14px;font-size:14px;'>Hola <strong>{escape(nombre)}</strong>,</p>"
        "<p style='margin:0 0 18px;font-size:14px;color:#475569;'>"
        "Ingresa el siguiente código de 6 dígitos en la plataforma para confirmar tu correo electrónico:"
        "</p>"
        "<div style='background:#f1f5f9;border-radius:14px;padding:18px;text-align:center;"
        "font-family:monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:#065f46;'>"
        f"{codigo}"
        "</div>"
        "<p style='margin:18px 0 0;font-size:12px;color:#64748b;'>"
        "Este código expira en <strong>15 minutos</strong>. Si no creaste esta cuenta, ignora este correo."
        "</p>"
        "</div></div></body></html>"
    )

    enviar_correo([user.email], asunto, texto, html)
    return codigo, OTP_COOLDOWN_SECONDS


def verificar_codigo_otp(user, codigo_raw: str) -> None:
    """Valida el código de 6 dígitos y marca user.email_verificado = True."""
    if user.email_verificado:
        return

    codigo = "".join(ch for ch in (codigo_raw or "") if ch.isdigit())
    if len(codigo) != 6:
        raise ServicioError("Ingresa un código válido de 6 dígitos.")

    key = _otp_key(user.id)
    payload = cache.get(key)
    if not payload:
        raise ServicioError("El código ha expirado o no existe. Solicita uno nuevo.")

    esperado = payload.get("hash", "")
    recibido = _hash_otp(user.id, codigo)
    if not hmac.compare_digest(esperado, recibido):
        intentos = int(payload.get("intentos", 0)) + 1
        if intentos >= OTP_MAX_INTENTOS:
            cache.delete(key)
            raise ServicioError("Demasiados intentos fallidos. Solicita un nuevo código de verificación.")
        payload["intentos"] = intentos
        cache.set(key, payload, timeout=OTP_TTL_SECONDS)
        restantes = OTP_MAX_INTENTOS - intentos
        raise ServicioError(f"Código incorrecto. Te quedan {restantes} intento(s).")

    user.email_verificado = True
    user.save(update_fields=["email_verificado"])
    cache.delete(key)
    cache.delete(_cooldown_key(user.id))


# ------------------------------------ Recuperación de Contraseña (OTP) ----
def _reset_otp_key(user_id) -> str:
    return f"pwd_reset_otp:{user_id}"


def _reset_cooldown_key(user_id) -> str:
    return f"pwd_reset_cd:{user_id}"


def enviar_codigo_recuperacion(user) -> str | None:
    """Genera y envía un OTP de 6 dígitos para restablecer contraseña.
    Respeta cooldown de 60s silenciosamente (retorna None si está en cooldown).
    """
    until = cache.get(_reset_cooldown_key(user.id))
    if until and float(until) > time.time():
        return None

    codigo = generar_codigo_otp()
    cache.set(
        _reset_otp_key(user.id),
        {"hash": _hash_otp(user.id, codigo), "intentos": 0},
        timeout=OTP_TTL_SECONDS,
    )
    cache.set(
        _reset_cooldown_key(user.id),
        time.time() + OTP_COOLDOWN_SECONDS,
        timeout=OTP_COOLDOWN_SECONDS,
    )

    nombre = user.nombre_completo or user.email
    asunto = f"Recuperación de contraseña CondoGest: {codigo}"
    texto = (
        f"Hola {nombre},\n\n"
        f"Recibimos una solicitud para restablecer tu contraseña en CondoGest.\n"
        f"Tu código de seguridad de 6 dígitos es:\n\n"
        f"    {codigo}\n\n"
        f"Este código expira en 15 minutos. Si no solicitaste este cambio, ignora este mensaje.\n"
    )
    html = (
        "<!DOCTYPE html><html lang='es'><body style='font-family:Arial,sans-serif;background:#e0e5ec;"
        "color:#1e293b;padding:24px;margin:0;'>"
        "<div style='max-width:520px;margin:0 auto;background:#ffffff;border-radius:18px;overflow:hidden;'>"
        "<div style='background:#065f46;color:#ffffff;padding:20px 24px;'>"
        "<p style='margin:0;font-size:12px;opacity:0.9;'>CondoGest</p>"
        "<h2 style='margin:4px 0 0;font-size:20px;'>Recuperar contraseña</h2>"
        "</div>"
        "<div style='padding:24px;'>"
        f"<p style='margin:0 0 14px;font-size:14px;'>Hola <strong>{escape(nombre)}</strong>,</p>"
        "<p style='margin:0 0 18px;font-size:14px;color:#475569;'>"
        "Ingresa el siguiente código de 6 dígitos para crear una nueva contraseña:"
        "</p>"
        "<div style='background:#f1f5f9;border-radius:14px;padding:18px;text-align:center;"
        "font-family:monospace;font-size:32px;font-weight:700;letter-spacing:10px;color:#065f46;'>"
        f"{codigo}"
        "</div>"
        "<p style='margin:18px 0 0;font-size:12px;color:#64748b;'>"
        "Este código expira en <strong>15 minutos</strong>. Si no solicitaste recuperar tu contraseña, ignora este correo."
        "</p>"
        "</div></div></body></html>"
    )
    enviar_correo([user.email], asunto, texto, html)
    return codigo


def verificar_codigo_recuperacion(user, codigo_raw: str) -> None:
    """Valida el OTP de recuperación de contraseña (máx. 5 intentos, 15 min TTL)."""
    codigo = "".join(ch for ch in (codigo_raw or "") if ch.isdigit())
    if len(codigo) != 6:
        raise ServicioError("Ingresa un código válido de 6 dígitos.")

    key = _reset_otp_key(user.id)
    payload = cache.get(key)
    if not payload:
        raise ServicioError("El código ha expirado o es inválido. Solicita uno nuevo.")

    esperado = payload.get("hash", "")
    recibido = _hash_otp(user.id, codigo)
    if not hmac.compare_digest(esperado, recibido):
        intentos = int(payload.get("intentos", 0)) + 1
        if intentos >= OTP_MAX_INTENTOS:
            cache.delete(key)
            raise ServicioError("Demasiados intentos fallidos. Solicita un nuevo código de recuperación.")
        payload["intentos"] = intentos
        cache.set(key, payload, timeout=OTP_TTL_SECONDS)
        restantes = OTP_MAX_INTENTOS - intentos
        raise ServicioError(f"Código incorrecto. Te quedan {restantes} intento(s).")

    cache.delete(key)
    cache.delete(_reset_cooldown_key(user.id))
