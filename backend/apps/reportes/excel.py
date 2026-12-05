from io import BytesIO

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill

from apps.finanzas.models import AvisoCobro, Gasto
from apps.pagos.models import Pago

XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
NUM = "#,##0.00"
HEADER_FILL = PatternFill("solid", fgColor="1E3A8A")


def _libro(titulo, cabeceras, filas, col_suma, formatos=None, anchos=None):
    """Hoja con cabecera, filas con tipos reales (Decimal/fecha) y fila final =SUM(...) viva."""
    wb = Workbook()
    ws = wb.active
    ws.title = titulo[:31]
    ws.append(cabeceras)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HEADER_FILL
        c.alignment = Alignment(horizontal="center")
    for fila in filas:
        ws.append(fila)
    ultima = len(filas) + 1
    for letra, fmt_ in (formatos or {}).items():
        for r in range(2, ultima + 1):
            ws[f"{letra}{r}"].number_format = fmt_
    total = ultima + 1
    ws[f"A{total}"] = "TOTAL"
    ws[f"A{total}"].font = Font(bold=True)
    ws[f"{col_suma}{total}"] = f"=SUM({col_suma}2:{col_suma}{ultima})" if filas else 0
    ws[f"{col_suma}{total}"].number_format = NUM
    ws[f"{col_suma}{total}"].font = Font(bold=True)
    for i, ancho in enumerate(anchos or [], start=1):
        ws.column_dimensions[chr(64 + i)].width = ancho
    ws.freeze_panes = "A2"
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
        fila = por_inmueble.setdefault(a.inmueble_id, [str(a.inmueble), a.inmueble.propietario.nombre_completo or a.inmueble.propietario.email, 0, a.fecha_vencimiento, 0])
        fila[2] += 1
        fila[4] += a.monto_total_base - a.monto_pagado_base
    filas = list(por_inmueble.values())
    return _libro("Morosidad", ["Inmueble", "Propietario", "Avisos pendientes", "Vencimiento más antiguo", f"Deuda ({condominio.moneda_base})"],
                  filas, "E", {"D": "DD/MM/YYYY", "E": NUM}, [22, 32, 18, 24, 18])


def gastos_xlsx(condominio, periodo=None):
    qs = Gasto.objects.filter(condominio=condominio, anulado=False).select_related("periodo").order_by("periodo__anio", "periodo__mes", "categoria")
    if periodo is not None:
        qs = qs.filter(periodo=periodo)
    filas = [[f"{g.periodo.mes:02d}/{g.periodo.anio}", g.categoria, g.proveedor, g.get_tipo_reparto_display(), g.descripcion, g.monto_base] for g in qs]
    return _libro("Gastos", ["Periodo", "Categoría", "Proveedor", "Reparto", "Descripción", f"Monto ({condominio.moneda_base})"],
                  filas, "F", {"F": NUM}, [10, 22, 26, 14, 40, 18])


def pagos_xlsx(condominio):
    qs = Pago.objects.filter(condominio=condominio, estado="aprobado").select_related("inmueble").order_by("fecha_pago", "creado_en")
    filas = [[p.fecha_pago, str(p.inmueble), p.get_metodo_display(), p.referencia, p.moneda_original, p.monto_original, p.tasa_aplicada, p.monto_equivalente_base] for p in qs]
    return _libro("Pagos conciliados", ["Fecha", "Inmueble", "Método", "Referencia", "Moneda", "Monto original", "Tasa", f"Equivalente ({condominio.moneda_base})"],
                  filas, "H", {"A": "DD/MM/YYYY", "F": NUM, "G": "0.000000", "H": NUM}, [12, 20, 20, 18, 9, 16, 12, 20])

