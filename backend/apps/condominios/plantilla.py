from datetime import date
from io import BytesIO

from openpyxl import Workbook
from openpyxl.comments import Comment
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

from .importador import COLUMNAS

XLSX_CONTENT_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"

HEADER_FILL = PatternFill("solid", fgColor="0F172A")
ACCENT_FILL = PatternFill("solid", fgColor="ECFDF5")
SUBHEADER_FILL = PatternFill("solid", fgColor="F1F5F9")
THIN_BORDER = Border(
    left=Side(style="thin", color="CBD5E1"),
    right=Side(style="thin", color="CBD5E1"),
    top=Side(style="thin", color="CBD5E1"),
    bottom=Side(style="thin", color="CBD5E1"),
)

COMENTARIOS = {
    "torre_o_zona": "Opcional. Ej: Torre A, Edificio Norte, Sector 1.",
    "identificador": "Obligatorio. Código único por torre/zona. Ej: Apto 4-B, Casa 12, Local 3.",
    "alicuota": "Obligatorio. Número mayor a 0 y <= 100 (máx. 5 decimales). Ej: 2.50000.",
    "propietario_email": "Obligatorio. Correo válido del propietario. Si no existe, se crea automáticamente.",
    "propietario_nombre": "Opcional. Nombre y apellido del propietario.",
    "telefono": "Opcional. Teléfono WhatsApp del propietario. Ej: 04141234567.",
    "saldo_a_favor_inicial": "Opcional. Saldo a favor en moneda base (>= 0, máx. 2 decimales). Ej: 0.00.",
    "deuda_inicial_base": "Opcional. Deuda histórica previa en moneda base (>= 0, máx. 2 decimales). Ej: 0.00.",
}


def generar_plantilla_inmuebles_xlsx(condominio) -> bytes:
    """Genera una plantilla corporativa .xlsx lista para llenar y re-importar en /api/inmuebles/importar/."""
    wb = Workbook()

    # Hoja 1 (activa): Inmuebles — leída directamente por importador.py
    ws = wb.active
    ws.title = "Inmuebles"
    ws.append(COLUMNAS)
    ws.row_dimensions[1].height = 26

    anchos = [18, 20, 14, 30, 28, 22, 22, 18]
    for idx, col_name in enumerate(COLUMNAS, start=1):
        cell = ws.cell(row=1, column=idx)
        cell.font = Font(bold=True, color="FFFFFF", size=11)
        cell.fill = HEADER_FILL
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = THIN_BORDER
        if col_name in COMENTARIOS:
            cell.comment = Comment(COMENTARIOS[col_name], "CondoGest")
        ws.column_dimensions[chr(64 + idx)].width = anchos[idx - 1] if idx - 1 < len(anchos) else 20

    # Formatos pre-aplicados en filas de entrada (2..200)
    for r in range(2, 201):
        ws[f"C{r}"].number_format = "0.00000"
        ws[f"F{r}"].number_format = "#,##0.00"
        ws[f"G{r}"].number_format = "#,##0.00"

    # Validaciones nativas de Excel
    dv_alicuota = DataValidation(
        type="decimal",
        operator="between",
        formula1="0.00001",
        formula2="100",
        allow_blank=False,
    )
    dv_alicuota.errorTitle = "Alícuota inválida"
    dv_alicuota.error = "La alícuota debe ser un número mayor a 0 y menor o igual a 100."
    dv_alicuota.promptTitle = "Alícuota (%)"
    dv_alicuota.prompt = "Ingresa un valor entre 0.00001 y 100 (máx. 5 decimales)."
    ws.add_data_validation(dv_alicuota)
    dv_alicuota.add("C2:C200")

    dv_saldo = DataValidation(
        type="decimal",
        operator="greaterThanOrEqual",
        formula1="0",
        allow_blank=True,
    )
    dv_saldo.errorTitle = "Monto inválido"
    dv_saldo.error = "El valor debe ser mayor o igual a 0."
    ws.add_data_validation(dv_saldo)
    dv_saldo.add("F2:G200")

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = "A1:H200"

    # Hoja 2: Instrucciones
    ws_info = wb.create_sheet(title="Instrucciones")
    ws_info["A1"] = f"Plantilla de Carga Masiva de Inmuebles — {condominio.nombre}"
    ws_info["A1"].font = Font(bold=True, size=14, color="0F172A")
    ws_info["A2"] = f"RIF: {condominio.rif} | Moneda Base: {condominio.moneda_base} | Generada: {date.today().strftime('%d/%m/%Y')}"
    ws_info["A2"].font = Font(size=10, color="475569")

    ws_info["A4"] = "Columna"
    ws_info["B4"] = "Obligatoria"
    ws_info["C4"] = "Descripción y Ejemplo"
    for col in ("A", "B", "C"):
        c = ws_info[f"{col}4"]
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = HEADER_FILL
        c.alignment = Alignment(horizontal="center")

    guia = [
        ("torre_o_zona", "No", "Torre, edificio, bloque o sector. Ej: Torre A"),
        ("identificador", "Sí", "Identificador único dentro de la torre/zona. Ej: Apto 4-B"),
        ("alicuota", "Sí", "Porcentaje de alícuota (> 0 y <= 100, hasta 5 decimales). La suma total del condominio no puede exceder 100."),
        ("propietario_email", "Sí", "Correo electrónico válido del propietario. Si no existe en el sistema se creará automáticamente."),
        ("propietario_nombre", "No", "Nombre completo del propietario. Ej: María Fernández"),
        ("saldo_a_favor_inicial", "No", f"Saldo a favor inicial en {condominio.moneda_base} (>= 0, máx. 2 decimales). Dejar vacío o en 0 si no aplica."),
    ]
    for idx, fila in enumerate(guia, start=5):
        for j, val in enumerate(fila, start=1):
            cell = ws_info.cell(row=idx, column=j, value=val)
            cell.border = THIN_BORDER
            cell.alignment = Alignment(vertical="top", wrap_text=True)
            if idx % 2 == 1:
                cell.fill = SUBHEADER_FILL

    ws_info["A12"] = "Reglas importantes:"
    ws_info["A12"].font = Font(bold=True, color="065F46")
    reglas = [
        "1. No cambies los nombres de las columnas en la fila 1 de la pestaña 'Inmuebles'.",
        "2. La importación es atómica (todo o nada): si una fila tiene error, no se guarda ningún registro y el sistema indicará la fila exacta.",
        "3. Los propietarios nuevos se vinculan automáticamente al condominio con rol 'propietario'.",
    ]
    for idx, texto in enumerate(reglas, start=13):
        ws_info[f"A{idx}"] = texto
        ws_info[f"A{idx}"].fill = ACCENT_FILL

    ws_info.column_dimensions["A"].width = 24
    ws_info.column_dimensions["B"].width = 14
    ws_info.column_dimensions["C"].width = 72

    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
