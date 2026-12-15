"""Pre-conciliación bancaria por carga de extracto CSV o Excel (.xlsx)."""

import csv
from datetime import date, datetime
from decimal import Decimal, InvalidOperation
import io
import re
import unicodedata

import openpyxl

from apps.core.money import ServicioError, q2
from apps.pagos.models import Pago

MAX_BYTES_EXTRACTO = 5 * 1024 * 1024
MAX_FILAS_EXTRACTO = 2000

HEADER_ALIASES = {
    "fecha": {"fecha", "date", "fecha_operacion", "fecha_valor", "f_operacion", "fecha_movimiento"},
    "referencia": {
        "referencia",
        "ref",
        "numero_referencia",
        "nro_referencia",
        "nro_ref",
        "comprobante",
        "documento",
        "operacion",
        "nro_operacion",
    },
    "descripcion": {"descripcion", "concepto", "detalle", "description", "memo", "observacion"},
    "monto": {"monto", "credito", "haber", "abono", "importe", "amount", "valor", "deposito"},
}


def _norm_header(raw) -> str:
    txt = str(raw or "").strip().lower()
    txt = unicodedata.normalize("NFKD", txt)
    txt = "".join(ch for ch in txt if not unicodedata.combining(ch))
    txt = re.sub(r"[^a-z0-9]+", "_", txt).strip("_")
    return txt


def _norm_ref(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9]", "", (raw or "").strip()).upper()
    return cleaned.lstrip("0") or cleaned


def _parse_monto(raw) -> Decimal | None:
    if raw is None:
        return None
    if isinstance(raw, (int, float, Decimal)):
        try:
            return q2(Decimal(str(raw)))
        except InvalidOperation:
            return None
    s = str(raw).strip()
    if not s:
        return None
    s = re.sub(r"[^\d,.\-+]", "", s)
    if not s or s in ("+", "-", ".", ","):
        return None
    # Formato 1.234,56 -> 1234.56
    if "," in s and "." in s:
        if s.rfind(",") > s.rfind("."):
            s = s.replace(".", "").replace(",", ".")
        else:
            s = s.replace(",", "")
    elif "," in s:
        partes = s.split(",")
        if len(partes) == 2 and len(partes[1]) <= 2:
            s = s.replace(",", ".")
        else:
            s = s.replace(",", "")
    try:
        return q2(Decimal(s))
    except InvalidOperation:
        return None


def _parse_fecha(raw) -> date | None:
    if raw is None:
        return None
    if isinstance(raw, datetime):
        return raw.date()
    if isinstance(raw, date):
        return raw
    s = str(raw).strip()
    if not s:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%m/%d/%Y"):
        try:
            return datetime.strptime(s[:10], fmt).date()
        except ValueError:
            continue
    return None


def _mapear_columnas(headers: list[str]) -> dict[str, int]:
    mapping: dict[str, int] = {}
    for idx, h in enumerate(headers):
        nh = _norm_header(h)
        for campo, aliases in HEADER_ALIASES.items():
            if campo not in mapping and nh in aliases:
                mapping[campo] = idx
    if "monto" not in mapping:
        raise ServicioError(
            "No se detectó columna de monto/crédito en el extracto. "
            "Incluye encabezados como: fecha, referencia, descripcion, monto."
        )
    if "referencia" not in mapping and "descripcion" not in mapping:
        raise ServicioError(
            "No se detectó columna de referencia o descripción en el extracto."
        )
    return mapping


def _leer_filas_archivo(archivo) -> list[dict]:
    nombre = (getattr(archivo, "name", "") or "").lower()
    raw_bytes = archivo.read()
    if len(raw_bytes) > MAX_BYTES_EXTRACTO:
        raise ServicioError("El archivo de extracto supera el límite de 5 MB.")
    if not raw_bytes:
        raise ServicioError("El archivo de extracto está vacío.")

    rows_raw: list[list] = []
    if nombre.endswith(".xlsx"):
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
        ws = wb.active
        for idx, row in enumerate(ws.iter_rows(values_only=True)):
            if idx > MAX_FILAS_EXTRACTO + 1:
                raise ServicioError(f"El extracto excede el límite de {MAX_FILAS_EXTRACTO} filas.")
            rows_raw.append(list(row))
        wb.close()
    elif nombre.endswith(".csv") or nombre.endswith(".txt"):
        text = None
        for enc in ("utf-8-sig", "utf-8", "latin-1"):
            try:
                text = raw_bytes.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        if text is None:
            raise ServicioError("No se pudo decodificar el archivo CSV.")
        sample = text[:2048]
        delimiter = ";" if sample.count(";") > sample.count(",") else ","
        reader = csv.reader(io.StringIO(text), delimiter=delimiter)
        for idx, row in enumerate(reader):
            if idx > MAX_FILAS_EXTRACTO + 1:
                raise ServicioError(f"El extracto excede el límite de {MAX_FILAS_EXTRACTO} filas.")
            rows_raw.append(row)
    else:
        raise ServicioError("Formato no soportado. Sube un extracto .csv o .xlsx.")

    # Buscar primera fila no vacía como encabezados
    header_idx = None
    for idx, row in enumerate(rows_raw):
        if any(str(c or "").strip() for c in row):
            header_idx = idx
            break
    if header_idx is None:
        raise ServicioError("El archivo no contiene filas con datos.")

    col_map = _mapear_columnas([str(c or "") for c in rows_raw[header_idx]])
    movimientos: list[dict] = []
    for line_num, row in enumerate(rows_raw[header_idx + 1 :], start=header_idx + 2):
        if not any(str(c or "").strip() for c in row):
            continue

        def _val(key: str):
            pos = col_map.get(key)
            if pos is None or pos >= len(row):
                return None
            return row[pos]

        monto = _parse_monto(_val("monto"))
        if monto is None or monto <= Decimal("0.00"):
            # Ignoramos débitos/egresos o filas de totales sin crédito positivo
            continue
        ref_raw = str(_val("referencia") or "").strip()
        desc_raw = str(_val("descripcion") or "").strip()
        fecha_val = _parse_fecha(_val("fecha"))
        movimientos.append(
            {
                "fila": line_num,
                "fecha": fecha_val,
                "referencia": ref_raw,
                "descripcion": desc_raw,
                "monto": monto,
            }
        )
    return movimientos


def preconciliar_extracto_bancario(*, condominio, archivo) -> dict:
    movimientos = _leer_filas_archivo(archivo)

    pendientes = list(
        Pago.objects.filter(condominio=condominio, estado=Pago.Estado.POR_VALIDAR)
        .select_related("inmueble")
        .order_by("fecha_pago", "creado_en")
    )
    aprobados_refs = {
        _norm_ref(ref)
        for ref in Pago.objects.filter(
            condominio=condominio, estado=Pago.Estado.APROBADO
        )
        .exclude(referencia="")
        .values_list("referencia", flat=True)
        if _norm_ref(ref)
    }

    reclamados: set = set()
    resultados = []
    exactas = 0
    probables = 0
    ya_aprobados = 0
    sin_coincidencia = 0

    for mov in movimientos:
        ref_norm = _norm_ref(mov["referencia"])
        monto_b = mov["monto"]
        fecha_b = mov["fecha"]

        mejor_pago = None
        estado_match = "sin_coincidencia"
        motivo = "Sin pago pendiente coincidente"

        # 1) Coincidencia EXACTA: misma referencia normalizada y monto dentro de ±0.01
        if ref_norm:
            for p in pendientes:
                if p.id in reclamados:
                    continue
                p_ref = _norm_ref(p.referencia)
                if p_ref and p_ref == ref_norm and abs(p.monto_original - monto_b) <= Decimal("0.01"):
                    mejor_pago = p
                    estado_match = "exacta"
                    motivo = "Referencia y monto exactos"
                    break

        # 2) Coincidencia PROBABLE: referencia parcial/sufijo (>=6 chars) o mismo monto en ventana ±3 días
        if mejor_pago is None:
            for p in pendientes:
                if p.id in reclamados:
                    continue
                p_ref = _norm_ref(p.referencia)
                ref_parcial = (
                    bool(ref_norm and p_ref)
                    and len(min(ref_norm, p_ref, key=len)) >= 6
                    and (ref_norm.endswith(p_ref) or p_ref.endswith(ref_norm))
                )
                mismo_monto = abs(p.monto_original - monto_b) <= Decimal("0.01")
                fecha_cercana = fecha_b is not None and abs((p.fecha_pago - fecha_b).days) <= 3
                if ref_parcial and mismo_monto:
                    mejor_pago = p
                    estado_match = "probable"
                    motivo = "Referencia parcial y monto exacto"
                    break
                if ref_norm and p_ref and p_ref == ref_norm:
                    mejor_pago = p
                    estado_match = "probable"
                    motivo = "Misma referencia con diferencia de monto"
                    break
                if mismo_monto and fecha_cercana:
                    mejor_pago = p
                    estado_match = "probable"
                    motivo = "Mismo monto y fecha cercana (±3 días)"
                    break

        # 3) Ya aprobado previamente
        if mejor_pago is None and ref_norm and ref_norm in aprobados_refs:
            estado_match = "ya_aprobado"
            motivo = "Referencia ya conciliada en un pago aprobado"

        if mejor_pago is not None:
            reclamados.add(mejor_pago.id)

        if estado_match == "exacta":
            exactas += 1
        elif estado_match == "probable":
            probables += 1
        elif estado_match == "ya_aprobado":
            ya_aprobados += 1
        else:
            sin_coincidencia += 1

        resultados.append(
            {
                "fila": mov["fila"],
                "fecha_banco": fecha_b.isoformat() if fecha_b else None,
                "referencia_banco": mov["referencia"],
                "descripcion_banco": mov["descripcion"],
                "monto_banco": f"{monto_b:.2f}",
                "estado_match": estado_match,
                "motivo": motivo,
                "pago_id": str(mejor_pago.id) if mejor_pago else None,
                "inmueble_label": str(mejor_pago.inmueble) if mejor_pago else None,
                "monto_pago": f"{mejor_pago.monto_original:.2f}" if mejor_pago else None,
                "moneda_pago": mejor_pago.moneda_original if mejor_pago else None,
                "referencia_pago": mejor_pago.referencia if mejor_pago else None,
                "diferencia": f"{q2(monto_b - mejor_pago.monto_original):.2f}" if mejor_pago else None,
            }
        )

    return {
        "total_creditos_extracto": len(movimientos),
        "coincidencias_exactas": exactas,
        "coincidencias_probables": probables,
        "ya_aprobados": ya_aprobados,
        "sin_coincidencia": sin_coincidencia,
        "resultados": resultados,
    }
