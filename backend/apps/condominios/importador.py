from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from openpyxl import load_workbook

from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError
from apps.suscripciones.services import verificar_cupo_inmuebles
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

from .models import Inmueble

COLUMNAS = [
    "torre_o_zona",
    "identificador",
    "alicuota",
    "propietario_email",
    "propietario_nombre",
    "saldo_a_favor_inicial",
    "deuda_inicial_base",
    "telefono",
]
REQUERIDAS = ["identificador", "alicuota", "propietario_email"]
MAX_FILAS_IMPORTACION = 1000
MAX_EXCEL_BYTES = 5 * 1024 * 1024  # 5 MB


class ImportacionError(Exception):
    def __init__(self, errores):
        super().__init__("; ".join(errores))
        self.errores = errores


def _decimal(valor, decimales):
    try:
        d = Decimal(str(valor).strip())
    except (InvalidOperation, ValueError):
        return None
    if not d.is_finite() or d.as_tuple().exponent < -decimales:
        return None
    return d


def _leer(archivo):
    if getattr(archivo, "size", 0) > MAX_EXCEL_BYTES:
        raise ImportacionError(["El archivo Excel supera el tamaño máximo permitido (5 MB)."])
    try:
        wb = load_workbook(archivo, data_only=True, read_only=True)
    except Exception:
        raise ImportacionError(["El archivo no es un .xlsx válido."])
    filas = []
    for idx, row in enumerate(wb.active.iter_rows(values_only=True)):
        if idx > MAX_FILAS_IMPORTACION:
            wb.close()
            raise ImportacionError(
                [f"El archivo supera el máximo permitido de {MAX_FILAS_IMPORTACION} filas por importación."]
            )
        filas.append(row)
    wb.close()
    if not filas:
        raise ImportacionError(["El archivo está vacío."])
    cabecera = [str(c).strip().lower() if c is not None else "" for c in filas[0]]
    faltan = [c for c in REQUERIDAS if c not in cabecera]
    if faltan:
        raise ImportacionError([f"Faltan columnas obligatorias: {', '.join(faltan)}."])
    return cabecera, filas[1:]


def _validar(condominio, cabecera, filas):
    errores, registros = [], []
    existentes = {
        (i.torre_o_zona, i.identificador): i.alicuota for i in Inmueble.objects.filter(condominio=condominio)
    }
    vistos = set()
    total = sum(existentes.values(), Decimal("0"))
    for n, fila in enumerate(filas, start=2):
        datos = dict(zip(cabecera, fila))
        if all(v in (None, "") for v in datos.values()):
            continue
        err = lambda msg: errores.append(f"Fila {n}: {msg}")
        torre = str(datos.get("torre_o_zona") or "").strip()
        ident = str(datos.get("identificador") or "").strip()
        email = str(datos.get("propietario_email") or "").strip().lower()
        if not ident:
            err("identificador vacío.")
        alicuota = _decimal(datos.get("alicuota"), 5) if datos.get("alicuota") not in (None, "") else None
        if alicuota is None or not (Decimal("0") < alicuota <= Decimal("100")):
            err("alícuota inválida (debe ser un número entre 0 y 100 con máximo 5 decimales).")
            alicuota = None
        try:
            validate_email(email)
        except ValidationError:
            err(f"email de propietario inválido ('{email}').")
        saldo = Decimal("0")
        if datos.get("saldo_a_favor_inicial") not in (None, ""):
            saldo = _decimal(datos["saldo_a_favor_inicial"], 2)
            if saldo is None or saldo < 0:
                err("saldo_a_favor_inicial inválido (número >= 0 con máximo 2 decimales).")
                saldo = Decimal("0")
        deuda_ini = Decimal("0")
        if datos.get("deuda_inicial_base") not in (None, ""):
            deuda_ini = _decimal(datos["deuda_inicial_base"], 2)
            if deuda_ini is None or deuda_ini < 0:
                err("deuda_inicial_base inválida (número >= 0 con máximo 2 decimales).")
                deuda_ini = Decimal("0")
        clave = (torre, ident)
        if ident and (clave in existentes or clave in vistos):
            err(f"inmueble duplicado ({torre} {ident}).".replace("( ", "("))
        vistos.add(clave)
        if alicuota is not None:
            total += alicuota
        registros.append(dict(
            torre=torre,
            ident=ident,
            alicuota=alicuota,
            email=email,
            nombre=str(datos.get("propietario_nombre") or "").strip(),
            telefono=str(datos.get("telefono") or "").strip()[:30],
            saldo=saldo,
            deuda_ini=deuda_ini,
            tipo_unidad=(
                str(datos.get("tipo_unidad") or "").strip().lower()
                if str(datos.get("tipo_unidad") or "").strip().lower() in dict(Inmueble.TipoUnidad.choices)
                else Inmueble.TipoUnidad.APARTAMENTO
            ),
            piso_o_nivel=str(datos.get("piso_o_nivel") or "").strip(),
        ))
    if not registros and not errores:
        errores.append("El archivo no contiene filas de datos.")
    if total > Decimal("100"):
        errores.append(f"La suma de alícuotas ({total}) supera 100.")
    return errores, registros


def importar_inmuebles(condominio, archivo, usuario):
    """Carga masiva todo-o-nada. Lanza ImportacionError con la lista de errores si algo falla."""
    cabecera, filas = _leer(archivo)
    errores, registros = _validar(condominio, cabecera, filas)
    if errores:
        raise ImportacionError(errores)
    try:
        verificar_cupo_inmuebles(condominio, nuevos=len(registros))
    except ServicioError as e:
        raise ImportacionError([str(e)])
    with transaction.atomic():
        for r in registros:
            propietario = Usuario.objects.filter(email__iexact=r["email"]).first()
            if propietario is None:
                propietario = Usuario(
                    email=r["email"],
                    nombre_completo=r["nombre"],
                    telefono=r["telefono"],
                )
                propietario.set_unusable_password()
                propietario.save()
            elif r["telefono"] and not propietario.telefono:
                propietario.telefono = r["telefono"]
                propietario.save(update_fields=["telefono"])
            MiembroCondominio.objects.get_or_create(
                usuario=propietario,
                condominio=condominio,
                defaults={"rol": Rol.PROPIETARIO, "activo": True},
            )
            inmueble = Inmueble.objects.create(
                condominio=condominio,
                torre_o_zona=r["torre"],
                identificador=r["ident"],
                tipo_unidad=r["tipo_unidad"],
                piso_o_nivel=r["piso_o_nivel"],
                alicuota=r["alicuota"],
                propietario=propietario,
                saldo_a_favor_base=r["saldo"],
                deuda_inicial_base=r["deuda_ini"],
                moroso_manual=r["deuda_ini"] > Decimal("0"),
            )
            registrar_auditoria(usuario, inmueble, "importar_excel", None,
                                {"identificador": r["ident"], "alicuota": r["alicuota"], "saldo": r["saldo"]})
    return len(registros)

