import base64
import hashlib
import logging

from cryptography.fernet import Fernet, InvalidToken, MultiFernet
from django.conf import settings
from django.db import models

logger = logging.getLogger(__name__)
PREFIX = "enc::"


def _normalizar_clave_fernet(raw_key: str) -> bytes:
    """Acepta una clave Fernet válida (32 bytes urlsafe base64) o deriva una de 32 bytes vía SHA-256."""
    raw = raw_key.strip().encode("utf-8")
    try:
        Fernet(raw)
        return raw
    except Exception:
        digest = hashlib.sha256(raw).digest()
        return base64.urlsafe_b64encode(digest)


def _get_cipher() -> MultiFernet:
    raw_keys = getattr(settings, "FIELD_ENCRYPTION_KEYS", "")
    if isinstance(raw_keys, (list, tuple)):
        lista = [str(k).strip() for k in raw_keys if str(k).strip()]
    else:
        lista = [k.strip() for k in str(raw_keys).split(",") if k.strip()]

    if not lista:
        lista = [settings.SECRET_KEY]

    fernets = [Fernet(_normalizar_clave_fernet(k)) for k in lista]
    return MultiFernet(fernets)


def encriptar_texto(valor: str) -> str:
    if not valor:
        return valor
    if valor.startswith(PREFIX):
        return valor
    token = _get_cipher().encrypt(valor.encode("utf-8")).decode("ascii")
    return f"{PREFIX}{token}"


def desencriptar_texto(valor: str) -> str:
    if not valor or not valor.startswith(PREFIX):
        return valor
    token = valor[len(PREFIX):].encode("ascii")
    try:
        return _get_cipher().decrypt(token).decode("utf-8")
    except InvalidToken:
        logger.error("Error desencriptando campo cifrado (InvalidToken). Revisa FIELD_ENCRYPTION_KEYS.")
        return valor


class EncryptedTextField(models.TextField):
    """Campo de texto cifrado en reposo con MultiFernet (AES + HMAC-SHA256) y soporte de rotación de claves."""

    def get_prep_value(self, value):
        val = super().get_prep_value(value)
        if val in (None, ""):
            return val
        return encriptar_texto(str(val))

    def from_db_value(self, value, expression, connection):
        if value in (None, ""):
            return value
        return desencriptar_texto(str(value))

    def to_python(self, value):
        val = super().to_python(value)
        if val in (None, ""):
            return val
        return desencriptar_texto(str(val))


class EncryptedCharField(EncryptedTextField):
    """Alias semántico de EncryptedTextField para strings cortos (teléfonos, cuentas, documentos)."""
