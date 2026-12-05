import json
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from .models import AuditLog


def _json(valor):
    return json.loads(json.dumps(valor, default=_default))


def _default(o):
    if isinstance(o, (Decimal, UUID)):
        return str(o)
    if isinstance(o, (date, datetime)):
        return o.isoformat()
    raise TypeError(type(o))


def registrar_auditoria(usuario, instancia, accion, antes=None, despues=None, condominio_id=None):
    if condominio_id is None:
        condominio_id = getattr(instancia, "condominio_id", None)
    return AuditLog.objects.create(
        condominio_id=condominio_id,
        usuario=usuario,
        tabla_afectada=instancia._meta.db_table,
        registro_id=instancia.pk,
        accion=accion,
        datos_anteriores=_json(antes) if antes is not None else None,
        datos_nuevos=_json(despues) if despues is not None else None,
    )
