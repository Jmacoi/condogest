import uuid

from django.core.files.storage import default_storage
from rest_framework.exceptions import ValidationError

MAX_UPLOAD_BYTES = 8 * 1024 * 1024  # 8 MB
ALLOWED_UPLOAD_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp", ".pdf"}

_MAGIC_SIGNATURES: dict[str, tuple[bytes, ...]] = {
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".pdf": (b"%PDF-",),
}


def validar_y_guardar_archivo(request, archivo, carpeta: str) -> str:
    """Valida extensión (allowlist), tamaño y firma de magic bytes antes de guardar en storage."""
    if archivo is None:
        raise ValidationError("No se recibió ningún archivo.")
    if getattr(archivo, "size", 0) > MAX_UPLOAD_BYTES:
        raise ValidationError("El archivo supera el tamaño máximo permitido (8 MB).")

    raw_name = getattr(archivo, "name", "") or ""
    ext = ("." + raw_name.rsplit(".", 1)[1].lower()) if "." in raw_name else ""
    if ext not in ALLOWED_UPLOAD_EXTENSIONS:
        raise ValidationError(
            "Formato de archivo no permitido. Solo se aceptan imágenes JPG, PNG, WEBP o documentos PDF."
        )

    pos = archivo.tell() if hasattr(archivo, "tell") else None
    header = archivo.read(16) or b""
    if pos is not None and hasattr(archivo, "seek"):
        archivo.seek(pos)
    elif hasattr(archivo, "seek"):
        archivo.seek(0)

    if ext == ".webp":
        if not (len(header) >= 12 and header[:4] == b"RIFF" and header[8:12] == b"WEBP"):
            raise ValidationError("El archivo WEBP no tiene una firma de imagen válida.")
    else:
        sigs = _MAGIC_SIGNATURES.get(ext, ())
        if sigs and not any(header.startswith(sig) for sig in sigs):
            raise ValidationError("El contenido del archivo no coincide con la extensión declarada.")

    nombre = f"{carpeta}/{uuid.uuid4().hex}{ext}"
    ruta = default_storage.save(nombre, archivo)
    return request.build_absolute_uri(default_storage.url(ruta))
