from urllib.parse import unquote, urlparse
import uuid

from django.conf import settings
from django.core.files.storage import default_storage
from rest_framework.exceptions import ValidationError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_UPLOAD_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".pdf"}
UPLOAD_FOLDERS = ("comprobantes/", "facturas/", "facturas_proveedores/", "tickets/", "documentos/")


def _detectar_extension_segura(header: bytes) -> str | None:
    """Detecta el tipo real por magic bytes (permite imágenes reales renombradas como .jpg en Android/WhatsApp)."""
    if header.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if header.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP":
        return ".webp"
    if header.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return ".heic"
    if header.startswith(b"%PDF-"):
        return ".pdf"
    return None


def validar_y_guardar_archivo(request, archivo, carpeta: str) -> str:
    """Valida extensión (allowlist), tamaño y firma de magic bytes antes de guardar en storage."""
    if archivo is None:
        raise ValidationError("No se recibió ningún archivo.")
    if getattr(archivo, "size", 0) > MAX_UPLOAD_BYTES:
        raise ValidationError("El archivo supera el tamaño máximo permitido (10 MB).")

    raw_name = getattr(archivo, "name", "") or ""
    ext = ("." + raw_name.rsplit(".", 1)[1].lower()) if "." in raw_name else ""
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise ValidationError(
            "Formato de archivo no permitido. Solo se aceptan imágenes JPG, PNG, WEBP, HEIC o documentos PDF."
        )

    pos = archivo.tell() if hasattr(archivo, "tell") else None
    header = archivo.read(16) or b""
    if pos is not None and hasattr(archivo, "seek"):
        archivo.seek(pos)
    elif hasattr(archivo, "seek"):
        archivo.seek(0)

    ext_real = _detectar_extension_segura(header)
    if ext_real is None:
        raise ValidationError("El archivo no es una imagen o PDF válido.")

    # Si declaró .pdf debe ser PDF real; si declaró imagen debe ser imagen real (no PDF ni HTML)
    if ext == ".pdf" and ext_real != ".pdf":
        raise ValidationError("El archivo PDF no tiene una firma válida.")
    if ext != ".pdf" and ext_real == ".pdf":
        raise ValidationError("El archivo parece un PDF con extensión de imagen.")

    nombre = f"{carpeta}/{uuid.uuid4().hex}{ext_real}"
    ruta = default_storage.save(nombre, archivo)
    return request.build_absolute_uri(default_storage.url(ruta))


def _extraer_key_storage(url: str) -> str | None:
    """Extrae la clave relativa de objeto (ej. 'comprobantes/abc.jpg') desde una URL firmada R2/S3 o media."""
    if not url:
        return None
    parsed = urlparse(url)
    path = unquote(parsed.path or "").lstrip("/")
    for folder in UPLOAD_FOLDERS:
        idx = path.find(folder)
        if idx != -1:
            return path[idx:]
    return None


def refrescar_url_archivo(url: str | None, request=None) -> str | None:
    """Re-firma dinámicamente URLs de Cloudflare R2 / S3 para evitar ExpiredRequest tras 1 hora.
    Si la URL ya es local o externa, la devuelve intacta.
    """
    if not url:
        return url
    # Solo re-firmar si usamos almacenamiento remoto (S3/R2) o si la URL original era una presigned URL S3/R2
    es_presigned = "X-Amz-Signature=" in url or "r2.cloudflarestorage.com" in url
    usa_r2 = bool(getattr(settings, "AWS_STORAGE_BUCKET_NAME", ""))
    if not (es_presigned or usa_r2):
        return url

    key = _extraer_key_storage(url)
    if not key:
        return url
    try:
        fresh = default_storage.url(key)
        if request is not None and fresh.startswith("/"):
            return request.build_absolute_uri(fresh)
        return fresh
    except Exception:
        return url
