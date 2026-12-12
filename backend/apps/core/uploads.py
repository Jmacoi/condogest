import uuid

from django.core.files.storage import default_storage
from rest_framework.exceptions import ValidationError

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_UPLOAD_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif", ".pdf"}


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
