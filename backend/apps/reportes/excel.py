from decimal import Decimal
from io import BytesIO

from django.db.models import Q
from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

from apps.condominios.models import Inmueble
from apps.core.money import q2
from apps.finanzas.models import AvisoCobro, Gasto
from apps.pagos.models import Pago

_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")


def _sanitizar_celda(valor):
    """Neutraliza Excel Formula Injection en textos ingresados por usuarios."""
    if isinstance(valor, str) and valor and valor[0] in _FORMULA_PREFIXES:
        return f"'{valor}"
    return valor

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
NUM = "#,##0.00"
HEADER_FILL = PatternFill("solid", fgColor="0F172A")
ZEBRA_FILL = PatternFill("solid", fgColor="F8FAFC")
TOTAL_FILL = PatternFill("solid", fgColor="E2E8F0")
THIN_BORDER = Border(
    left=Side(style="thin", color="E2E8F0"),
    right=Side(style="thin", color="E2E8F0"),
    top=Side(style="thin", color="E2E8F0"),
    bottom=Side(style="thin", color="E2E8F0"),
)
TOTAL_BORDER = Border(
    top=Side(style="medium", color="0F172A"),
    bottom=Side(style="double", color="0F172A"),
)


def _libro(
    titulo,
    cabeceras,
    filas,
    col_suma,
    formatos=None,
    anchos=None,
    condominio=None,
    cols_suma_extra=None,
):
    """Hoja corporativa con tipos reales, estilos ejecutivos, autofiltro, =SUM(...) viva y pestaña Resumen."""
    wb = Workbook()
    ws = wb.active
    ws.title = titulo[:31]
    ws.append(cabeceras)
    ws.row_dimensions[1].height = 24
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF", size=10)
        c.fill = HEADER_FILL
        c.alignment = Alignment(horizontal="center", vertical="center")
        c.border = THIN_BORDER

    for idx, fila in enumerate(filas, start=2):
        ws.append([_sanitizar_celda(v) for v in fila])
        for col_idx in range(1, len(cabeceras) + 1):
            cell = ws.cell(row=idx, column=col_idx)
            cell.border = THIN_BORDER
            if idx % 2 == 1:
                cell.fill = ZEBRA_FILL

    ultima = len(filas) + 1
    for letra, fmt_ in (formatos or {}).items():
        for r in range(2, ultima + 1):
            ws[f"{letra}{r}"].number_format = fmt_

    total = ultima + 1
    ws[f"A{total}"] = "TOTAL"
    for col_idx in range(1, len(cabeceras) + 1):
        cell = ws.cell(row=total, column=col_idx)
        cell.fill = TOTAL_FILL
        cell.border = TOTAL_BORDER
        cell.font = Font(bold=True)

    cols_sum = [col_suma] + list(cols_suma_extra or [])
    for letra in cols_sum:
        ws[f"{letra}{total}"] = f"=SUM({letra}2:{letra}{ultima})" if filas else 0
        ws[f"{letra}{total}"].number_format = (formatos or {}).get(letra, NUM)
        ws[f"{letra}{total}"].font = Font(bold=True)

    for i, ancho in enumerate(anchos or [], start=1):
        ws.column_dimensions[chr(64 + i)].width = ancho
    ws.freeze_panes = "A2"
    ultima_col = chr(64 + len(cabeceras))
    ws.auto_filter.ref = f"A1:{ultima_col}{max(ultima, 1)}"

    if condominio is not None:
        ws_res = wb.create_sheet(title="Resumen")
        ws_res["A1"] = f"CondoGest — Reporte de {titulo}"
        ws_res["A1"].font = Font(bold=True, size=14, color="0F172A")
        meta = [
            ("Condominio", _sanitizar_celda(condominio.nombre)),
            ("RIF", _sanitizar_celda(condominio.rif)),
            ("Moneda Base", condominio.moneda_base),
            ("Fecha de Emisión", timezone.localdate().strftime("%d/%m/%Y")),
            ("Registros", len(filas)),
            ("Total", f"='{ws.title}'!{col_suma}{total}"),
        ]
        for row_idx, (k, v) in enumerate(meta, start=3):
            ws_res[f"A{row_idx}"] = k
            ws_res[f"A{row_idx}"].font = Font(bold=True, color="334155")
            ws_res[f"B{row_idx}"] = v
            if k == "Total":
                ws_res[f"B{row_idx}"].number_format = (formatos or {}).get(col_suma, NUM)
                ws_res[f"B{row_idx}"].font = Font(bold=True, color="0F172A")
        ws_res.column_dimensions["A"].width = 22
        ws_res.column_dimensions["B"].width = 40

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


def morosidad_xlsx(condominio):
    avisos = (
        AvisoCobro.objects.filter(condominio=condominio, estado__in=["pendiente", "parcial"])
        .select_related("inmueble__propietario", "periodo")
        .order_by("inmueble__torre_o_zona", "inmueble__identificador", "periodo__anio", "periodo__mes")
    )
    por_inmueble = {}
    for a in avisos:
        fila = por_inmueble.setdefault(
            a.inmueble_id,
            [
                str(a.inmueble),
                (a.inmueble.propietario.nombre_completo or a.inmueble.propietario.email)
                if a.inmueble.propietario_id
                else "Sin inquilino",
                0,
                a.fecha_vencimiento,
                q2(a.inmueble.deuda_inicial_base or Decimal("0.00")),
            ],
        )
        fila[2] += 1
        fila[4] = q2(fila[4] + (a.monto_total_base - a.monto_pagado_base))
    # Incluir inmuebles con deuda inicial o morosidad manual sin avisos pendientes
    inm_extra = (
        Inmueble.objects.filter(condominio=condominio)
        .filter(Q(moroso_manual=True) | Q(deuda_inicial_base__gt=0))
        .select_related("propietario")
        .order_by("torre_o_zona", "identificador")
    )
    for inm in inm_extra:
        if inm.id not in por_inmueble:
            por_inmueble[inm.id] = [
                str(inm),
                (inm.propietario.nombre_completo or inm.propietario.email) if inm.propietario_id else "Sin inquilino",
                0,
                timezone.localdate(),
                q2(inm.deuda_inicial_base or Decimal("0.00")),
            ]
    filas = list(por_inmueble.values())
    return _libro(
        "Morosidad",
        ["Inmueble", "Propietario", "Avisos pendientes", "Vencimiento más antiguo", f"Deuda ({condominio.moneda_base})"],
        filas,
        "E",
        {"D": "DD/MM/YYYY", "E": NUM},
        [22, 32, 18, 24, 18],
        condominio=condominio,
    )


def gastos_xlsx(condominio, periodo=None):
    qs = Gasto.objects.filter(condominio=condominio, anulado=False).select_related("periodo").order_by("periodo__anio", "periodo__mes", "categoria")
    if periodo is not None:
        qs = qs.filter(periodo=periodo)
    filas = [[f"{g.periodo.mes:02d}/{g.periodo.anio}", g.categoria, g.proveedor, g.get_tipo_reparto_display(), g.descripcion, g.monto_base] for g in qs]
    return _libro(
        "Gastos",
        ["Periodo", "Categoría", "Proveedor", "Reparto", "Descripción", f"Monto ({condominio.moneda_base})"],
        filas,
        "F",
        {"F": NUM},
        [10, 22, 26, 14, 40, 18],
        condominio=condominio,
    )


def pagos_xlsx(condominio):
    qs = Pago.objects.filter(condominio=condominio, estado="aprobado").select_related("inmueble").order_by("fecha_pago", "creado_en")
    filas = [[p.fecha_pago, str(p.inmueble), p.get_metodo_display(), p.referencia, p.moneda_original, p.monto_original, p.tasa_aplicada, p.monto_equivalente_base] for p in qs]
    return _libro(
        "Pagos conciliados",
        ["Fecha", "Inmueble", "Método", "Referencia", "Moneda", "Monto original", "Tasa", f"Equivalente ({condominio.moneda_base})"],
        filas,
        "H",
        {"A": "DD/MM/YYYY", "F": NUM, "G": "0.000000", "H": NUM},
        [12, 20, 20, 18, 9, 16, 12, 20],
        condominio=condominio,
    )


def inmuebles_xlsx(condominio):
    qs = (
        Inmueble.objects.filter(condominio=condominio)
        .select_related("propietario")
        .prefetch_related("avisos")
        .order_by("torre_o_zona", "identificador")
    )
    filas = []
    for inm in qs:
        deuda_avisos = sum(
            (a.monto_total_base - a.monto_pagado_base for a in inm.avisos.all() if a.estado in ("pendiente", "parcial")),
            Decimal("0.00"),
        )
        deuda = q2(deuda_avisos + (inm.deuda_inicial_base or Decimal("0.00")))
        es_moroso = bool(inm.moroso_manual or deuda > 0)
        filas.append([
            inm.torre_o_zona,
            inm.identificador,
            (inm.propietario.nombre_completo or "") if inm.propietario_id else "Sin inquilino",
            inm.propietario.email if inm.propietario_id else "",
            inm.alicuota,
            inm.saldo_a_favor_base,
            deuda,
            "Moroso" if es_moroso else "Solvente",
        ])
    return _libro(
        "Inmuebles",
        [
            "Torre / Zona",
            "Identificador",
            "Propietario",
            "Correo",
            "Alícuota (%)",
            f"Saldo a Favor ({condominio.moneda_base})",
            f"Deuda ({condominio.moneda_base})",
            "Estado",
        ],
        filas,
        "G",
        {"E": "0.00000", "F": NUM, "G": NUM},
        [18, 18, 28, 30, 14, 20, 18, 14],
        condominio=condominio,
        cols_suma_extra=["E", "F"],
    )
