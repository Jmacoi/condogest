from datetime import date
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum

from apps.condominios.models import Condominio, CuentaBancariaCondominio
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2

from .models import FacturaProveedor, MovimientoCuenta, MovimientoFondoReserva
from .services import convertir_moneda, factor_conversion

MONEDA_POR_TIPO_CUENTA: dict[str, str] = {
    CuentaBancariaCondominio.TipoCuenta.PAGO_MOVIL: "VES",
    CuentaBancariaCondominio.TipoCuenta.TRANSFERENCIA_VES: "VES",
    CuentaBancariaCondominio.TipoCuenta.EFECTIVO_VES: "VES",
    CuentaBancariaCondominio.TipoCuenta.ZELLE: "USD",
    CuentaBancariaCondominio.TipoCuenta.USDT: "USD",
    CuentaBancariaCondominio.TipoCuenta.EFECTIVO_USD: "USD",
    CuentaBancariaCondominio.TipoCuenta.TRANSFERENCIA_EUR: "EUR",
    CuentaBancariaCondominio.TipoCuenta.EFECTIVO_EUR: "EUR",
}

TIPOS_ENTRADA = (
    MovimientoCuenta.Tipo.INGRESO,
    MovimientoCuenta.Tipo.TRANSFERENCIA_ENTRADA,
    MovimientoCuenta.Tipo.AJUSTE,
)
TIPOS_SALIDA = (
    MovimientoCuenta.Tipo.EGRESO,
    MovimientoCuenta.Tipo.TRANSFERENCIA_SALIDA,
)


def moneda_de_cuenta(cuenta: CuentaBancariaCondominio) -> str:
    return MONEDA_POR_TIPO_CUENTA.get(cuenta.tipo, "USD")


def calcular_saldo_cuenta(cuenta: CuentaBancariaCondominio) -> dict[str, Decimal]:
    qs = MovimientoCuenta.objects.filter(
        condominio_id=cuenta.condominio_id,
        cuenta_id=cuenta.id,
        estado=MovimientoCuenta.Estado.ACTIVO,
    )
    in_agg = qs.filter(tipo__in=TIPOS_ENTRADA).aggregate(
        base=Sum("monto_equivalente_base"),
        orig=Sum("monto_original"),
    )
    out_agg = qs.filter(tipo__in=TIPOS_SALIDA).aggregate(
        base=Sum("monto_equivalente_base"),
        orig=Sum("monto_original"),
    )
    in_base = q2(in_agg["base"] or Decimal("0.00"))
    out_base = q2(out_agg["base"] or Decimal("0.00"))
    in_orig = q2(in_agg["orig"] or Decimal("0.00"))
    out_orig = q2(out_agg["orig"] or Decimal("0.00"))
    return {
        "saldo_base": q2(in_base - out_base),
        "saldo_original": q2(in_orig - out_orig),
        "ingresos_base": in_base,
        "egresos_base": out_base,
    }


def calcular_saldo_fondo_reserva(condominio: Condominio) -> dict[str, Decimal]:
    qs = MovimientoFondoReserva.objects.filter(
        condominio=condominio,
        estado=MovimientoFondoReserva.Estado.ACTIVO,
    )
    aportes = q2(qs.filter(tipo=MovimientoFondoReserva.Tipo.APORTE).aggregate(s=Sum("monto_base"))["s"] or Decimal("0.00"))
    retiros = q2(qs.filter(tipo=MovimientoFondoReserva.Tipo.RETIRO).aggregate(s=Sum("monto_base"))["s"] or Decimal("0.00"))
    return {
        "saldo_base": q2(aportes - retiros),
        "aportes_base": aportes,
        "retiros_base": retiros,
    }


def obtener_resumen_tesoreria(condominio: Condominio) -> dict:
    """Resumen consolidado de tesorería en 1 sola consulta agregada (sin N+1 por cuenta)."""
    cuentas = list(
        CuentaBancariaCondominio.objects.filter(condominio=condominio).order_by("-activa", "banco_o_plataforma")
    )
    agregados = (
        MovimientoCuenta.objects.filter(
            condominio=condominio,
            estado=MovimientoCuenta.Estado.ACTIVO,
        )
        .values("cuenta_id", "tipo")
        .annotate(
            base=Sum("monto_equivalente_base"),
            orig=Sum("monto_original"),
        )
    )
    totales_por_cuenta: dict = {}
    for row in agregados:
        bucket = totales_por_cuenta.setdefault(
            row["cuenta_id"],
            {
                "in_base": Decimal("0.00"),
                "out_base": Decimal("0.00"),
                "in_orig": Decimal("0.00"),
                "out_orig": Decimal("0.00"),
            },
        )
        base_val = q2(row["base"] or Decimal("0.00"))
        orig_val = q2(row["orig"] or Decimal("0.00"))
        if row["tipo"] in TIPOS_ENTRADA:
            bucket["in_base"] = q2(bucket["in_base"] + base_val)
            bucket["in_orig"] = q2(bucket["in_orig"] + orig_val)
        elif row["tipo"] in TIPOS_SALIDA:
            bucket["out_base"] = q2(bucket["out_base"] + base_val)
            bucket["out_orig"] = q2(bucket["out_orig"] + orig_val)

    cuentas_data = []
    total_cuentas_base = Decimal("0.00")
    total_ingresos_base = Decimal("0.00")
    total_egresos_base = Decimal("0.00")

    for cta in cuentas:
        b = totales_por_cuenta.get(cta.id)
        in_base = b["in_base"] if b else Decimal("0.00")
        out_base = b["out_base"] if b else Decimal("0.00")
        in_orig = b["in_orig"] if b else Decimal("0.00")
        out_orig = b["out_orig"] if b else Decimal("0.00")
        saldo_base = q2(in_base - out_base)
        saldo_orig = q2(in_orig - out_orig)

        total_cuentas_base = q2(total_cuentas_base + saldo_base)
        total_ingresos_base = q2(total_ingresos_base + in_base)
        total_egresos_base = q2(total_egresos_base + out_base)
        cuentas_data.append(
            {
                "id": str(cta.id),
                "banco_o_plataforma": cta.banco_o_plataforma,
                "tipo": cta.tipo,
                "tipo_label": cta.get_tipo_display(),
                "moneda_cuenta": moneda_de_cuenta(cta),
                "titular": cta.titular,
                "activa": cta.activa,
                "saldo_base": f"{saldo_base:.2f}",
                "saldo_original": f"{saldo_orig:.2f}",
                "ingresos_base": f"{in_base:.2f}",
                "egresos_base": f"{out_base:.2f}",
            }
        )

    fondo = calcular_saldo_fondo_reserva(condominio)
    return {
        "moneda_base": condominio.moneda_base,
        "total_cuentas_base": f"{total_cuentas_base:.2f}",
        "total_ingresos_base": f"{total_ingresos_base:.2f}",
        "total_egresos_base": f"{total_egresos_base:.2f}",
        "fondo_reserva": {
            "saldo_base": f"{fondo['saldo_base']:.2f}",
            "aportes_base": f"{fondo['aportes_base']:.2f}",
            "retiros_base": f"{fondo['retiros_base']:.2f}",
        },
        "cuentas": cuentas_data,
    }


def _resolver_tasa_y_equivalente(
    *,
    monto_original: Decimal,
    moneda_original: str,
    moneda_base: str,
    fecha_mov: date,
    tasa_manual: Decimal | None = None,
) -> tuple[Decimal, Decimal]:
    if moneda_original == moneda_base:
        return Decimal("1.000000"), q2(monto_original)
    if tasa_manual is not None and tasa_manual > 0:
        tasa = Decimal(tasa_manual).quantize(Decimal("0.000001"))
        return tasa, q2(monto_original * tasa)
    factor = factor_conversion(moneda_original, moneda_base, fecha_mov)
    tasa = factor.quantize(Decimal("0.000001"))
    return tasa, q2(monto_original * factor)


@transaction.atomic
def registrar_movimiento_cuenta(
    *,
    condominio: Condominio,
    cuenta: CuentaBancariaCondominio,
    tipo: str,
    moneda_original: str,
    monto_original: Decimal,
    fecha_mov: date,
    concepto: str,
    usuario,
    referencia: str = "",
    cuenta_destino: CuentaBancariaCondominio | None = None,
    tasa_manual: Decimal | None = None,
    pago=None,
    gasto=None,
    pago_nomina=None,
) -> MovimientoCuenta:
    if cuenta.condominio_id != condominio.id:
        raise ServicioError("La cuenta bancaria no pertenece al condominio activo.")

    monto_orig = q2(Decimal(monto_original))
    if tipo == MovimientoCuenta.Tipo.AJUSTE:
        if monto_orig == Decimal("0.00"):
            raise ServicioError("El monto del ajuste no puede ser 0.00.")
    elif monto_orig <= Decimal("0.00"):
        raise ServicioError("El monto debe ser mayor a 0.00.")

    tasa, monto_base = _resolver_tasa_y_equivalente(
        monto_original=monto_orig,
        moneda_original=moneda_original,
        moneda_base=condominio.moneda_base,
        fecha_mov=fecha_mov,
        tasa_manual=tasa_manual,
    )

    if tipo == "transferencia":
        if cuenta_destino is None:
            raise ServicioError("Debes seleccionar una cuenta de destino para la transferencia.")
        if cuenta_destino.condominio_id != condominio.id:
            raise ServicioError("La cuenta de destino no pertenece al condominio activo.")
        if cuenta_destino.id == cuenta.id:
            raise ServicioError("La cuenta de origen y destino deben ser diferentes.")

        # Bloqueo ordenado por ID para evitar deadlocks en PostgreSQL
        ids_ordenados = sorted([cuenta.id, cuenta_destino.id])
        list(CuentaBancariaCondominio.objects.select_for_update().filter(id__in=ids_ordenados))

        # Convertir montos originales a la moneda propia de cada cuenta para no mezclar divisas en saldo_original
        moneda_orig_cta = moneda_de_cuenta(cuenta)
        if moneda_orig_cta == moneda_original:
            salida_moneda, salida_monto, salida_tasa = moneda_original, monto_orig, tasa
        else:
            salida_moneda = moneda_orig_cta
            salida_monto = convertir_moneda(monto_orig, moneda_original, moneda_orig_cta, fecha_mov)
            salida_tasa = factor_conversion(moneda_orig_cta, condominio.moneda_base, fecha_mov).quantize(
                Decimal("0.000001")
            )

        moneda_dest_cta = moneda_de_cuenta(cuenta_destino)
        if moneda_dest_cta == moneda_original:
            entrada_moneda, entrada_monto, entrada_tasa = moneda_original, monto_orig, tasa
        else:
            entrada_moneda = moneda_dest_cta
            entrada_monto = convertir_moneda(monto_orig, moneda_original, moneda_dest_cta, fecha_mov)
            entrada_tasa = factor_conversion(moneda_dest_cta, condominio.moneda_base, fecha_mov).quantize(
                Decimal("0.000001")
            )

        salida = MovimientoCuenta.objects.create(
            condominio=condominio,
            cuenta=cuenta,
            tipo=MovimientoCuenta.Tipo.TRANSFERENCIA_SALIDA,
            moneda_original=salida_moneda,
            monto_original=salida_monto,
            tasa_aplicada=salida_tasa,
            monto_equivalente_base=monto_base,
            fecha=fecha_mov,
            concepto=concepto.strip(),
            referencia=referencia.strip(),
            registrado_por=usuario,
        )
        entrada = MovimientoCuenta.objects.create(
            condominio=condominio,
            cuenta=cuenta_destino,
            tipo=MovimientoCuenta.Tipo.TRANSFERENCIA_ENTRADA,
            moneda_original=entrada_moneda,
            monto_original=entrada_monto,
            tasa_aplicada=entrada_tasa,
            monto_equivalente_base=monto_base,
            fecha=fecha_mov,
            concepto=concepto.strip(),
            referencia=referencia.strip(),
            movimiento_par=salida,
            registrado_por=usuario,
        )
        salida.movimiento_par = entrada
        salida.save(update_fields=["movimiento_par", "actualizado_en"])

        registrar_auditoria(
            usuario=usuario,
            instancia=salida,
            accion="transferencia_tesoreria",
            despues={
                "origen": str(cuenta),
                "destino": str(cuenta_destino),
                "monto_base": monto_base,
                "concepto": concepto.strip(),
            },
        )
        return salida

    CuentaBancariaCondominio.objects.select_for_update().get(pk=cuenta.id)
    moneda_cta = moneda_de_cuenta(cuenta)
    if moneda_cta == moneda_original:
        mov_moneda, mov_monto, mov_tasa = moneda_original, monto_orig, tasa
    else:
        mov_moneda = moneda_cta
        mov_monto = convertir_moneda(monto_orig, moneda_original, moneda_cta, fecha_mov)
        mov_tasa = factor_conversion(moneda_cta, condominio.moneda_base, fecha_mov).quantize(Decimal("0.000001"))

    mov = MovimientoCuenta.objects.create(
        condominio=condominio,
        cuenta=cuenta,
        tipo=tipo,
        moneda_original=mov_moneda,
        monto_original=mov_monto,
        tasa_aplicada=mov_tasa,
        monto_equivalente_base=monto_base,
        fecha=fecha_mov,
        concepto=concepto.strip(),
        referencia=referencia.strip(),
        pago=pago,
        gasto=gasto,
        pago_nomina=pago_nomina,
        registrado_por=usuario,
    )
    registrar_auditoria(
        usuario=usuario,
        instancia=mov,
        accion=f"movimiento_{tipo}",
        despues={
            "cuenta": str(cuenta),
            "monto_original": monto_orig,
            "moneda": moneda_original,
            "monto_base": monto_base,
            "concepto": concepto.strip(),
        },
    )
    return mov


@transaction.atomic
def anular_movimiento_cuenta(
    *,
    movimiento_id,
    condominio: Condominio,
    usuario,
    motivo: str,
) -> MovimientoCuenta:
    if not motivo or not motivo.strip():
        raise ServicioError("El motivo de anulación es obligatorio.")
    mov = (
        MovimientoCuenta.objects.select_for_update()
        .filter(condominio=condominio, pk=movimiento_id)
        .first()
    )
    if mov is None:
        raise ServicioError("Movimiento no encontrado en este condominio.")
    if mov.estado == MovimientoCuenta.Estado.ANULADO:
        raise ServicioError("Este movimiento ya fue anulado.")

    if mov.pago_id and mov.pago.estado == "aprobado":
        raise ServicioError(
            "Este movimiento proviene de un pago aprobado. Debes reversar el pago desde Bandeja de Conciliación."
        )
    if mov.facturas_proveedor.filter(estado=FacturaProveedor.Estado.PAGADA).exists():
        raise ServicioError(
            "Este movimiento corresponde a una factura de proveedor pagada y no puede anularse directamente."
        )

    mov.estado = MovimientoCuenta.Estado.ANULADO
    mov.motivo_anulacion = motivo.strip()[:255]
    mov.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    if mov.movimiento_par_id:
        par = (
            MovimientoCuenta.objects.select_for_update()
            .filter(condominio=condominio, pk=mov.movimiento_par_id)
            .first()
        )
        if par and par.estado != MovimientoCuenta.Estado.ANULADO:
            par.estado = MovimientoCuenta.Estado.ANULADO
            par.motivo_anulacion = motivo.strip()[:255]
            par.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    registrar_auditoria(
        usuario=usuario,
        instancia=mov,
        accion="anular_movimiento_cuenta",
        antes={"estado": "activo"},
        despues={"estado": "anulado", "motivo": mov.motivo_anulacion},
    )
    return mov


@transaction.atomic
def registrar_movimiento_fondo_reserva(
    *,
    condominio: Condominio,
    tipo: str,
    monto_base: Decimal,
    fecha_mov: date,
    concepto: str,
    usuario,
    cuenta: CuentaBancariaCondominio | None = None,
    comprobante_url: str | None = None,
) -> MovimientoFondoReserva:
    Condominio.objects.select_for_update().get(pk=condominio.id)
    monto = q2(Decimal(monto_base))
    if monto <= Decimal("0.00"):
        raise ServicioError("El monto debe ser mayor a 0.00.")

    if cuenta is not None and cuenta.condominio_id != condominio.id:
        raise ServicioError("La cuenta bancaria no pertenece al condominio activo.")

    saldo_actual = calcular_saldo_fondo_reserva(condominio)["saldo_base"]
    if tipo == MovimientoFondoReserva.Tipo.RETIRO and monto > saldo_actual:
        raise ServicioError(
            f"Saldo insuficiente en el Fondo de Reserva (disponible: {saldo_actual:.2f} {condominio.moneda_base})."
        )

    mov = MovimientoFondoReserva.objects.create(
        condominio=condominio,
        tipo=tipo,
        monto_base=monto,
        fecha=fecha_mov,
        concepto=concepto.strip(),
        comprobante_url=comprobante_url or None,
        cuenta=cuenta,
        registrado_por=usuario,
    )

    mov_cta_id = None
    if cuenta is not None:
        tipo_cta = (
            MovimientoCuenta.Tipo.INGRESO
            if tipo == MovimientoFondoReserva.Tipo.APORTE
            else MovimientoCuenta.Tipo.EGRESO
        )
        mov_cta = registrar_movimiento_cuenta(
            condominio=condominio,
            cuenta=cuenta,
            tipo=tipo_cta,
            moneda_original=condominio.moneda_base,
            monto_original=monto,
            fecha_mov=fecha_mov,
            concepto=f"Fondo de Reserva ({tipo}) — {concepto.strip()}",
            usuario=usuario,
        )
        mov_cta_id = str(mov_cta.id)

    registrar_auditoria(
        usuario=usuario,
        instancia=mov,
        accion=f"fondo_reserva_{tipo}",
        despues={
            "monto_base": monto,
            "concepto": concepto.strip(),
            "movimiento_cuenta_id": mov_cta_id,
        },
    )
    return mov


@transaction.atomic
def anular_movimiento_fondo_reserva(
    *,
    movimiento_id,
    condominio: Condominio,
    usuario,
    motivo: str,
) -> MovimientoFondoReserva:
    if not motivo or not motivo.strip():
        raise ServicioError("El motivo de anulación es obligatorio.")
    Condominio.objects.select_for_update().get(pk=condominio.id)
    mov = (
        MovimientoFondoReserva.objects.select_for_update()
        .filter(condominio=condominio, pk=movimiento_id)
        .first()
    )
    if mov is None:
        raise ServicioError("Movimiento del Fondo de Reserva no encontrado.")
    if mov.estado == MovimientoFondoReserva.Estado.ANULADO:
        raise ServicioError("Este movimiento ya fue anulado.")

    if mov.tipo == MovimientoFondoReserva.Tipo.APORTE:
        saldo_actual = calcular_saldo_fondo_reserva(condominio)["saldo_base"]
        if saldo_actual - mov.monto_base < Decimal("0.00"):
            raise ServicioError(
                "No se puede anular este aporte porque el saldo del Fondo de Reserva quedaría negativo."
            )

    mov.estado = MovimientoFondoReserva.Estado.ANULADO
    mov.motivo_anulacion = motivo.strip()[:255]
    mov.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    registrar_auditoria(
        usuario=usuario,
        instancia=mov,
        accion="anular_fondo_reserva",
        antes={"estado": "activo"},
        despues={"estado": "anulado", "motivo": mov.motivo_anulacion},
    )
    return mov
