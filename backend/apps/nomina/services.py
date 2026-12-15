from decimal import Decimal
from html import escape

from django.db import transaction

from apps.condominios.models import CuentaBancariaCondominio
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError
from apps.finanzas.models import Gasto, MovimientoCuenta, Periodo
from apps.finanzas.services import convertir_moneda, factor_conversion
from apps.finanzas.tesoreria import registrar_movimiento_cuenta

from .models import Empleado, PagoNomina


@transaction.atomic
def registrar_pago_nomina(
    *,
    condominio,
    empleado: Empleado,
    usuario,
    fecha_pago,
    concepto: str,
    metodo: str,
    moneda_original: str,
    monto_original,
    referencia: str = "",
    periodo_id=None,
    cuenta_id=None,
) -> PagoNomina:
    if empleado.condominio_id != condominio.id:
        raise ServicioError("El empleado no pertenece a este condominio.")
    monto_dec = Decimal(monto_original)
    if monto_dec <= Decimal("0"):
        raise ServicioError("El monto del pago debe ser mayor que cero.")

    base = condominio.moneda_base
    tasa = factor_conversion(moneda_original, base, fecha_pago).quantize(Decimal("0.000001"))
    equivalente = convertir_moneda(monto_dec, moneda_original, base, fecha_pago)

    gasto = None
    if periodo_id:
        periodo = Periodo.objects.select_for_update().filter(condominio=condominio, pk=periodo_id).first()
        if periodo is None:
            raise ServicioError("El periodo seleccionado no existe en este condominio.")
        if periodo.estado != Periodo.Estado.BORRADOR:
            raise ServicioError("Solo puedes cargar el pago como gasto en un periodo en borrador.")
        gasto = Gasto.objects.create(
            condominio=condominio,
            periodo=periodo,
            categoria=f"Nómina — {empleado.get_cargo_display()}",
            proveedor=empleado.nombre_completo,
            descripcion=f"{concepto} (Ref: {referencia or 'S/R'})",
            monto_base=equivalente,
            tipo_reparto=Gasto.Reparto.ALICUOTA,
        )

    pago = PagoNomina.objects.create(
        condominio=condominio,
        empleado=empleado,
        fecha_pago=fecha_pago,
        concepto=concepto.strip(),
        metodo=metodo,
        moneda_original=moneda_original,
        monto_original=monto_dec,
        tasa_aplicada=tasa,
        monto_equivalente_base=equivalente,
        referencia=referencia.strip(),
        estado=PagoNomina.Estado.PAGADO,
        registrado_por=usuario,
        gasto_asociado=gasto,
    )

    mov_cta = None
    if cuenta_id:
        cuenta = (
            CuentaBancariaCondominio.objects.select_for_update()
            .filter(condominio=condominio, pk=cuenta_id)
            .first()
        )
        if cuenta is None:
            raise ServicioError("La cuenta bancaria seleccionada no pertenece a este condominio.")
        mov_cta = registrar_movimiento_cuenta(
            condominio=condominio,
            cuenta=cuenta,
            tipo=MovimientoCuenta.Tipo.EGRESO,
            moneda_original=moneda_original,
            monto_original=monto_dec,
            fecha_mov=fecha_pago,
            concepto=f"Nómina: {empleado.nombre_completo} — {concepto.strip()}",
            referencia=referencia.strip(),
            usuario=usuario,
            gasto=gasto,
            pago_nomina=pago,
        )

    registrar_auditoria(
        usuario,
        pago,
        "registrar_pago_nomina",
        None,
        {
            "empleado": str(empleado.id),
            "monto_equivalente_base": str(equivalente),
            "gasto_asociado": str(gasto.id) if gasto else None,
            "movimiento_cuenta_id": str(mov_cta.id) if mov_cta else None,
        },
        condominio_id=condominio.id,
    )
    return pago


@transaction.atomic
def anular_pago_nomina(pago_id, condominio, usuario, motivo: str = "") -> PagoNomina:
    pago = PagoNomina.objects.select_for_update(of=("self",)).select_related("gasto_asociado__periodo").get(
        pk=pago_id, condominio=condominio
    )
    if pago.estado == PagoNomina.Estado.ANULADO:
        raise ServicioError("Este pago de nómina ya está anulado.")

    antes = {"estado": pago.estado}
    pago.estado = PagoNomina.Estado.ANULADO
    pago.motivo_anulacion = (motivo or "Anulado desde panel administrativo").strip()
    pago.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    if pago.gasto_asociado_id and not pago.gasto_asociado.anulado:
        if pago.gasto_asociado.periodo.estado == Periodo.Estado.BORRADOR:
            pago.gasto_asociado.anulado = True
            pago.gasto_asociado.save(update_fields=["anulado", "actualizado_en"])

    movs_cta = list(
        MovimientoCuenta.objects.select_for_update().filter(
            condominio=condominio,
            pago_nomina=pago,
            estado=MovimientoCuenta.Estado.ACTIVO,
        )
    )
    for m in movs_cta:
        m.estado = MovimientoCuenta.Estado.ANULADO
        m.motivo_anulacion = f"Anulación nómina: {pago.motivo_anulacion}"[:255]
        m.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    registrar_auditoria(
        usuario,
        pago,
        "anular_pago_nomina",
        antes,
        {
            "estado": pago.estado,
            "motivo_anulacion": pago.motivo_anulacion,
            "movimientos_tesoreria_anulados": len(movs_cta),
        },
        condominio_id=condominio.id,
    )
    return pago


def generar_recibo_nomina_pdf(pago: PagoNomina) -> bytes:
    from weasyprint import HTML

    condo = pago.condominio
    emp = pago.empleado
    html = (
        "<!DOCTYPE html><html lang='es'><head><meta charset='utf-8'>"
        "<style>body{font-family:Arial,sans-serif;color:#1e293b;padding:32px;}"
        ".header{border-bottom:2px solid #065f46;padding-bottom:12px;margin-bottom:20px;}"
        ".grid{width:100%;border-collapse:collapse;margin-top:16px;}"
        ".grid td,.grid th{border:1px solid #cbd5e1;padding:10px;text-align:left;font-size:13px;}"
        ".total{font-size:18px;font-weight:bold;color:#065f46;}</style></head><body>"
        "<div class='header'>"
        f"<h2 style='margin:0;color:#065f46;'>{escape(condo.nombre)}</h2>"
        f"<p style='margin:4px 0 0;font-size:12px;color:#475569;'>RIF: {escape(condo.rif)} • Recibo de Pago de Nómina</p>"
        "</div>"
        f"<p><strong>Empleado:</strong> {escape(emp.nombre_completo)} ({escape(emp.get_cargo_display())})</p>"
        f"<p><strong>Documento:</strong> {escape(emp.documento_identidad or 'N/A')}</p>"
        f"<p><strong>Fecha de Pago:</strong> {pago.fecha_pago}</p>"
        f"<p><strong>Concepto:</strong> {escape(pago.concepto)}</p>"
        "<table class='grid'><tr><th>Moneda Original</th><th>Monto Original</th><th>Factor BCV</th>"
        f"<th>Equivalente ({escape(condo.moneda_base)})</th></tr>"
        f"<tr><td>{escape(pago.moneda_original)}</td><td>{pago.monto_original:.2f}</td>"
        f"<td>{pago.tasa_aplicada}</td><td class='total'>{pago.monto_equivalente_base:.2f}</td></tr></table>"
        f"<p style='margin-top:16px;font-size:12px;'>Método: {escape(pago.get_metodo_display())} • "
        f"Referencia: {escape(pago.referencia or 'S/R')} • Estado: {escape(pago.get_estado_display())}</p>"
        "</body></html>"
    )
    return HTML(string=html).write_pdf()
