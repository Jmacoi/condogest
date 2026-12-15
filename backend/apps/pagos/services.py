import calendar
from datetime import date as _date
from decimal import Decimal
import uuid

from django.db import transaction

from apps.condominios.models import CuentaBancariaCondominio, Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.models import PoliticaCobranza
from apps.core.money import ServicioError, q2
from apps.core.notificaciones import encolar_tarea
from apps.core.tasks import notificar_pago_aprobado_task, notificar_pago_rechazado_task
from apps.finanzas.models import AvisoCobro, DetalleAvisoCobro, MovimientoCuenta, MovimientoFondoReserva
from apps.finanzas.services import convertir_moneda, factor_conversion
from apps.finanzas.tesoreria import calcular_saldo_fondo_reserva, moneda_de_cuenta
from apps.usuarios.models import MiembroCondominio, Rol

from .models import AplicacionPago, Pago

ROLES_VALIDADORES = {Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA}

# Mapeo directo entre Pago.Metodo y CuentaBancariaCondominio.TipoCuenta
METODO_A_TIPO_CUENTA: dict[str, str] = {
    Pago.Metodo.PAGO_MOVIL: CuentaBancariaCondominio.TipoCuenta.PAGO_MOVIL,
    Pago.Metodo.TRANSFERENCIA_VES: CuentaBancariaCondominio.TipoCuenta.TRANSFERENCIA_VES,
    Pago.Metodo.ZELLE: CuentaBancariaCondominio.TipoCuenta.ZELLE,
    Pago.Metodo.EFECTIVO_USD: CuentaBancariaCondominio.TipoCuenta.EFECTIVO_USD,
    Pago.Metodo.USDT: CuentaBancariaCondominio.TipoCuenta.USDT,
    Pago.Metodo.EFECTIVO_EUR: CuentaBancariaCondominio.TipoCuenta.EFECTIVO_EUR,
    Pago.Metodo.TRANSFERENCIA_EUR: CuentaBancariaCondominio.TipoCuenta.TRANSFERENCIA_EUR,
}


def reportar_pago(inmueble, usuario, fecha_pago, metodo, moneda_original, monto_original, **extra):
    """Crea un pago `por_validar` calculando tasa y equivalente en moneda base a la tasa BCV de `fecha_pago`."""
    base = inmueble.condominio.moneda_base
    monto_original = Decimal(monto_original)
    if monto_original <= 0:
        raise ServicioError("El monto debe ser mayor que cero.")
    return Pago.objects.create(
        condominio=inmueble.condominio,
        inmueble=inmueble,
        usuario_reporta=usuario,
        fecha_pago=fecha_pago,
        metodo=metodo,
        moneda_original=moneda_original,
        monto_original=monto_original,
        tasa_aplicada=factor_conversion(moneda_original, base, fecha_pago).quantize(Decimal("0.000001")),
        monto_equivalente_base=convertir_moneda(monto_original, moneda_original, base, fecha_pago),
        **extra,
    )


@transaction.atomic
def reportar_pagos_lote(
    *,
    condominio,
    usuario,
    items: list[dict],
    compartir_referencia: bool = False,
    comprobante_img_url: str | None = None,
) -> list[Pago]:
    """Registra múltiples pagos en una sola operación atómica.

    - Si `compartir_referencia=True` (1 comprobante para varios inmuebles), todos los pagos
      reciben el mismo `lote_id` y se valida que la referencia no esté activa en otro pago/lote.
    - Si `compartir_referencia=False` (múltiples pagos independientes en un solo envío),
      cada pago conserva validación individual de referencia única.
    """
    if not items:
        raise ServicioError("Debes incluir al menos un pago en el envío.")
    if len(items) > 30:
        raise ServicioError("Puedes registrar un máximo de 30 pagos por envío.")

    lote_uuid = uuid.uuid4() if (compartir_referencia and len(items) > 1) else None

    if lote_uuid is not None:
        inmueble_ids = [item["inmueble"].id for item in items]
        if len(inmueble_ids) != len(set(inmueble_ids)):
            raise ServicioError("No puedes repetir el mismo inmueble dentro de un pago compartido.")
        ref = (items[0].get("referencia") or "").strip()
        metodo = items[0]["metodo"]
        if ref:
            duplicado = (
                Pago.objects.filter(condominio=condominio, metodo=metodo, referencia=ref)
                .exclude(estado__in=[Pago.Estado.RECHAZADO, Pago.Estado.ANULADO])
                .exists()
            )
            if duplicado:
                raise ServicioError(
                    "Ya existe un pago activo o aprobado con esa misma referencia y método de pago."
                )

    creados: list[Pago] = []
    for item in items:
        pago = reportar_pago(
            inmueble=item["inmueble"],
            usuario=usuario,
            fecha_pago=item["fecha_pago"],
            metodo=item["metodo"],
            moneda_original=item["moneda_original"],
            monto_original=item["monto_original"],
            referencia=(item.get("referencia") or "").strip(),
            comprobante_img_url=item.get("comprobante_img_url") or comprobante_img_url,
            idempotency_key=item.get("idempotency_key"),
            lote_id=lote_uuid,
        )
        creados.append(pago)
    return creados


@transaction.atomic
def registrar_pago_directo(
    *,
    inmueble,
    usuario_admin,
    fecha_pago,
    metodo,
    moneda_original,
    monto_original,
    referencia: str = "",
    comprobante_img_url: str | None = None,
    cuenta_id=None,
    notificar: bool = True,
) -> Pago:
    """Registra y aprueba un pago en 1 solo paso (taquilla / efectivo / banco directo), sin cooldown."""
    pago = reportar_pago(
        inmueble=inmueble,
        usuario=usuario_admin,
        fecha_pago=fecha_pago,
        metodo=metodo,
        moneda_original=moneda_original,
        monto_original=monto_original,
        referencia=(referencia or "").strip(),
        comprobante_img_url=comprobante_img_url,
    )
    return aprobar_pago(pago.id, usuario_admin, notificar=notificar, cuenta_id=cuenta_id)


def _validar_permiso(pago, usuario):
    ok = MiembroCondominio.objects.filter(
        usuario=usuario, condominio_id=pago.condominio_id, activo=True, rol__in=ROLES_VALIDADORES
    ).exists()
    if not ok:
        raise ServicioError("El usuario no tiene rol para validar pagos en este condominio.")


def _resolver_cuenta_destino(pago: Pago, cuenta_id=None) -> CuentaBancariaCondominio | None:
    """Resuelve la cuenta bancaria destino (explícita o automática por método/moneda)."""
    if cuenta_id:
        cuenta = (
            CuentaBancariaCondominio.objects.select_for_update()
            .filter(condominio_id=pago.condominio_id, pk=cuenta_id)
            .first()
        )
        if cuenta is None:
            raise ServicioError("La cuenta bancaria seleccionada no pertenece a este condominio.")
        return cuenta

    tipo_esperado = METODO_A_TIPO_CUENTA.get(pago.metodo)
    if tipo_esperado:
        cuenta = (
            CuentaBancariaCondominio.objects.select_for_update()
            .filter(condominio_id=pago.condominio_id, activa=True, tipo=tipo_esperado)
            .order_by("creado_en")
            .first()
        )
        if cuenta is not None:
            return cuenta

    # Respaldo: primera cuenta activa que opere en la misma moneda original del pago
    activas = list(
        CuentaBancariaCondominio.objects.select_for_update()
        .filter(condominio_id=pago.condominio_id, activa=True)
        .order_by("creado_en")
    )
    for cta in activas:
        if moneda_de_cuenta(cta) == pago.moneda_original:
            return cta
    return activas[0] if activas else None


@transaction.atomic
def aprobar_pago(pago_id, usuario_validador, notificar: bool = True, cuenta_id=None):
    pago = Pago.objects.select_for_update().select_related("condominio").get(pk=pago_id)
    if pago.estado != Pago.Estado.POR_VALIDAR:
        raise ServicioError(f"El pago está en estado '{pago.estado}' y no puede aprobarse.")
    _validar_permiso(pago, usuario_validador)

    inmueble = Inmueble.objects.select_for_update().get(pk=pago.inmueble_id)
    condominio = pago.condominio
    restante = q2(pago.monto_equivalente_base)
    saldo_antes = inmueble.saldo_a_favor_base
    deuda_inicial_antes = q2(inmueble.deuda_inicial_base or Decimal("0.00"))

    # 1. FIFO estricto: cancelar deuda histórica inicial ANTES de avisos nuevos
    deuda_inicial_aplicada = Decimal("0.00")
    inm_update_fields: list[str] = []
    if restante > Decimal("0.00") and deuda_inicial_antes > Decimal("0.00"):
        deuda_inicial_aplicada = min(deuda_inicial_antes, restante)
        inmueble.deuda_inicial_base = q2(deuda_inicial_antes - deuda_inicial_aplicada)
        restante = q2(restante - deuda_inicial_aplicada)
        inm_update_fields.append("deuda_inicial_base")

    avisos = list(
        AvisoCobro.objects.select_for_update(of=("self",))
        .select_related("periodo")
        .filter(inmueble=inmueble, estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
        .order_by("periodo__anio", "periodo__mes", "fecha_vencimiento", "numero_recibo")
    )

    politica = PoliticaCobranza.objects.filter(condominio_id=pago.condominio_id).first()
    desc_pct = Decimal(politica.descuento_pronto_pago_pct) if politica else Decimal("0.00")
    dias_pp = int(politica.dias_pronto_pago or 0) if politica else 0
    sin_deuda_historica = deuda_inicial_antes == Decimal("0.00")

    aplicados = []
    aporte_fondo_reserva = Decimal("0.00")
    avisos_tocados = 0

    for aviso in avisos:
        if restante <= Decimal("0.00"):
            break

        # Descuento automático por pronto pago solo si no existía deuda histórica previa
        if (
            sin_deuda_historica
            and desc_pct > Decimal("0.00")
            and dias_pp > 0
            and aviso.estado == AvisoCobro.Estado.PENDIENTE
            and aviso.monto_pagado_base == Decimal("0.00")
            and aviso.monto_descuento_pronto_pago_base == Decimal("0.00")
            and aviso.monto_recargo_mora_base == Decimal("0.00")
        ):
            ultimo_dia = calendar.monthrange(aviso.periodo.anio, aviso.periodo.mes)[1]
            fecha_limite = _date(aviso.periodo.anio, aviso.periodo.mes, min(dias_pp, ultimo_dia))
            if pago.fecha_pago <= fecha_limite:
                descuento = q2(aviso.monto_total_base * desc_pct / Decimal("100"))
                neto_con_desc = q2(aviso.monto_total_base - descuento)
                if descuento > Decimal("0.00") and restante >= neto_con_desc:
                    DetalleAvisoCobro.objects.create(
                        aviso_cobro=aviso,
                        concepto=f"Descuento pronto pago ({desc_pct}%)",
                        monto_correspondiente_base=-descuento,
                    )
                    aviso.monto_descuento_pronto_pago_base = descuento
                    aviso.monto_total_base = neto_con_desc
                    aviso.save(
                        update_fields=[
                            "monto_descuento_pronto_pago_base",
                            "monto_total_base",
                            "actualizado_en",
                        ]
                    )

        deuda = aviso.monto_total_base - aviso.monto_pagado_base
        if deuda <= Decimal("0.00"):
            continue
        monto = min(deuda, restante)
        AplicacionPago.objects.create(pago=pago, aviso_cobro=aviso, monto_aplicado_base=monto)
        aviso.monto_pagado_base = q2(aviso.monto_pagado_base + monto)
        aviso.estado = (
            AvisoCobro.Estado.PAGADO if aviso.monto_pagado_base >= aviso.monto_total_base else AvisoCobro.Estado.PARCIAL
        )
        aviso.save(update_fields=["monto_pagado_base", "estado", "actualizado_en"])
        restante = q2(restante - monto)
        avisos_tocados += 1
        aplicados.append({"aviso": aviso.numero_recibo, "monto": monto})

        # Porción proporcional de Fondo de Reserva cobrada en este aviso
        fr_aviso = sum(
            (
                d.monto_correspondiente_base
                for d in aviso.detalles.filter(concepto__iexact="Fondo de reserva")
            ),
            Decimal("0.00"),
        )
        if fr_aviso > Decimal("0.00") and aviso.monto_total_base > Decimal("0.00"):
            aporte_fondo_reserva = q2(aporte_fondo_reserva + q2(monto * fr_aviso / aviso.monto_total_base))

    # Si no hubo avisos con línea explícita de Fondo de Reserva pero el condominio tiene % configurado
    # (ej. abono a deuda inicial o pago adelantado), asignar la porción equivalente al % del condominio.
    pct_fr = Decimal(condominio.porcentaje_fondo_reserva or Decimal("0.00"))
    if aporte_fondo_reserva == Decimal("0.00") and pct_fr > Decimal("0.00") and avisos_tocados == 0:
        aporte_fondo_reserva = q2(pago.monto_equivalente_base * pct_fr / (Decimal("100") + pct_fr))

    excedente = restante
    if excedente > Decimal("0.00"):
        inmueble.saldo_a_favor_base = q2(inmueble.saldo_a_favor_base + excedente)
        inm_update_fields.append("saldo_a_favor_base")

    # Si ya no tiene deuda pendiente tras aplicar el pago, limpiar moroso_manual automáticamente
    if inmueble.moroso_manual and (inmueble.deuda_inicial_base or Decimal("0.00")) <= Decimal("0.00"):
        quedan_avisos = AvisoCobro.objects.filter(
            inmueble=inmueble, estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL]
        ).exists()
        if not quedan_avisos:
            inmueble.moroso_manual = False
            inm_update_fields.append("moroso_manual")

    if inm_update_fields:
        inmueble.save(update_fields=[*inm_update_fields, "actualizado_en"])

    pago.estado = Pago.Estado.APROBADO
    pago.validado_por = usuario_validador
    pago.deuda_inicial_aplicada_base = deuda_inicial_aplicada
    pago.excedente_saldo_favor_base = excedente
    pago.save(
        update_fields=[
            "estado",
            "validado_por",
            "deuda_inicial_aplicada_base",
            "excedente_saldo_favor_base",
            "actualizado_en",
        ]
    )

    # 2. Integración automática con Tesorería (Libro de Bancos) respetando moneda de la cuenta
    cuenta = _resolver_cuenta_destino(pago, cuenta_id=cuenta_id)
    mov_cuenta_id = None
    if cuenta is not None:
        moneda_cta = moneda_de_cuenta(cuenta)
        if moneda_cta == pago.moneda_original:
            mov_moneda = pago.moneda_original
            mov_monto_orig = pago.monto_original
            mov_tasa = pago.tasa_aplicada
        else:
            mov_moneda = moneda_cta
            mov_monto_orig = convertir_moneda(pago.monto_original, pago.moneda_original, moneda_cta, pago.fecha_pago)
            mov_tasa = factor_conversion(moneda_cta, condominio.moneda_base, pago.fecha_pago).quantize(
                Decimal("0.000001")
            )
        mov = MovimientoCuenta.objects.create(
            condominio_id=pago.condominio_id,
            cuenta=cuenta,
            tipo=MovimientoCuenta.Tipo.INGRESO,
            moneda_original=mov_moneda,
            monto_original=mov_monto_orig,
            tasa_aplicada=mov_tasa,
            monto_equivalente_base=pago.monto_equivalente_base,
            fecha=pago.fecha_pago,
            concepto=f"Pago aprobado - {inmueble}",
            referencia=pago.referencia or "",
            pago=pago,
            registrado_por=usuario_validador,
        )
        mov_cuenta_id = str(mov.id)

    # 3. Integración automática con Fondo de Reserva
    mov_fr_id = None
    if aporte_fondo_reserva > Decimal("0.00"):
        mov_fr = MovimientoFondoReserva.objects.create(
            condominio_id=pago.condominio_id,
            tipo=MovimientoFondoReserva.Tipo.APORTE,
            monto_base=aporte_fondo_reserva,
            fecha=pago.fecha_pago,
            concepto=f"Aporte Fondo de Reserva — Pago {inmueble}",
            cuenta=cuenta,
            pago=pago,
            registrado_por=usuario_validador,
        )
        mov_fr_id = str(mov_fr.id)

    registrar_auditoria(
        usuario_validador,
        pago,
        "aprobar",
        {"estado": "por_validar", "saldo_a_favor_base": saldo_antes, "deuda_inicial_base": deuda_inicial_antes},
        {
            "estado": "aprobado",
            "aplicaciones": aplicados,
            "deuda_inicial_aplicada": deuda_inicial_aplicada,
            "excedente_a_saldo": excedente,
            "saldo_a_favor_base": inmueble.saldo_a_favor_base,
            "movimiento_cuenta_id": mov_cuenta_id,
            "aporte_fondo_reserva_base": aporte_fondo_reserva,
            "movimiento_fondo_reserva_id": mov_fr_id,
        },
    )
    if notificar:
        encolar_tarea(notificar_pago_aprobado_task, str(pago.id))
    return pago


@transaction.atomic
def reversar_pago(pago_id, usuario_validador, motivo: str):
    """Revierte atómicamente un pago APROBADO sin borrar registros (NoDeleteModel):
    - Reabre los avisos cubiertos por sus AplicacionPago.
    - Restaura deuda_inicial_base aplicada y descuenta excedente de saldo_a_favor_base.
    - Anula los MovimientoCuenta y MovimientoFondoReserva asociados.
    """
    if not motivo or not motivo.strip():
        raise ServicioError("El motivo del reverso es obligatorio.")

    pago = Pago.objects.select_for_update().select_related("condominio").get(pk=pago_id)
    if pago.estado != Pago.Estado.APROBADO:
        raise ServicioError(f"Solo se pueden reversar pagos aprobados (estado actual: '{pago.estado}').")
    _validar_permiso(pago, usuario_validador)

    inmueble = Inmueble.objects.select_for_update().get(pk=pago.inmueble_id)
    motivo_limpio = motivo.strip()[:255]

    # Validar que el excedente acreditado a saldo a favor siga disponible
    excedente = q2(pago.excedente_saldo_favor_base or Decimal("0.00"))
    if excedente > Decimal("0.00") and inmueble.saldo_a_favor_base < excedente:
        raise ServicioError(
            "No se puede reversar este pago porque el saldo a favor generado ya fue consumido en avisos posteriores."
        )

    # Validar que revertir el aporte al Fondo de Reserva no lo deje negativo
    movs_fr = list(
        MovimientoFondoReserva.objects.select_for_update().filter(
            condominio_id=pago.condominio_id,
            pago=pago,
            estado=MovimientoFondoReserva.Estado.ACTIVO,
        )
    )
    total_fr_reversar = sum(
        (m.monto_base for m in movs_fr if m.tipo == MovimientoFondoReserva.Tipo.APORTE),
        Decimal("0.00"),
    )
    if total_fr_reversar > Decimal("0.00"):
        saldo_fr = calcular_saldo_fondo_reserva(pago.condominio)["saldo_base"]
        if saldo_fr - total_fr_reversar < Decimal("0.00"):
            raise ServicioError(
                "No se puede reversar este pago porque el aporte al Fondo de Reserva ya fue retirado."
            )

    # 1. Revertir AplicacionPago en avisos
    aplicaciones = list(AplicacionPago.objects.select_related("aviso_cobro").filter(pago=pago))
    avisos_revertidos = []
    for ap in aplicaciones:
        aviso = AvisoCobro.objects.select_for_update().get(pk=ap.aviso_cobro_id)
        aviso.monto_pagado_base = max(Decimal("0.00"), q2(aviso.monto_pagado_base - ap.monto_aplicado_base))
        if aviso.estado != AvisoCobro.Estado.ANULADO:
            if aviso.monto_pagado_base <= Decimal("0.00"):
                aviso.estado = AvisoCobro.Estado.PENDIENTE
            elif aviso.monto_pagado_base < aviso.monto_total_base:
                aviso.estado = AvisoCobro.Estado.PARCIAL
            else:
                aviso.estado = AvisoCobro.Estado.PAGADO
        aviso.save(update_fields=["monto_pagado_base", "estado", "actualizado_en"])
        avisos_revertidos.append({"aviso": aviso.numero_recibo, "monto": ap.monto_aplicado_base})

    # 2. Restaurar deuda inicial y saldo a favor del inmueble
    deuda_inicial_ap = q2(pago.deuda_inicial_aplicada_base or Decimal("0.00"))
    inm_fields: list[str] = []
    if deuda_inicial_ap > Decimal("0.00"):
        inmueble.deuda_inicial_base = q2((inmueble.deuda_inicial_base or Decimal("0.00")) + deuda_inicial_ap)
        inmueble.moroso_manual = True
        inm_fields.extend(["deuda_inicial_base", "moroso_manual"])
    if excedente > Decimal("0.00"):
        inmueble.saldo_a_favor_base = q2(inmueble.saldo_a_favor_base - excedente)
        inm_fields.append("saldo_a_favor_base")
    if inm_fields:
        inmueble.save(update_fields=[*inm_fields, "actualizado_en"])

    # 3. Anular movimientos de Tesorería y Fondo de Reserva ligados a este pago
    movs_cta = list(
        MovimientoCuenta.objects.select_for_update().filter(
            condominio_id=pago.condominio_id,
            pago=pago,
            estado=MovimientoCuenta.Estado.ACTIVO,
        )
    )
    for m in movs_cta:
        m.estado = MovimientoCuenta.Estado.ANULADO
        m.motivo_anulacion = f"Reverso de pago: {motivo_limpio}"[:255]
        m.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    for mfr in movs_fr:
        mfr.estado = MovimientoFondoReserva.Estado.ANULADO
        mfr.motivo_anulacion = f"Reverso de pago: {motivo_limpio}"[:255]
        mfr.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    # 4. Marcar pago como ANULADO
    pago.estado = Pago.Estado.ANULADO
    pago.motivo_anulacion = motivo_limpio
    pago.save(update_fields=["estado", "motivo_anulacion", "actualizado_en"])

    registrar_auditoria(
        usuario_validador,
        pago,
        "reversar_pago",
        {"estado": "aprobado"},
        {
            "estado": "anulado",
            "motivo": motivo_limpio,
            "avisos_revertidos": avisos_revertidos,
            "deuda_inicial_restaurada": deuda_inicial_ap,
            "saldo_a_favor_descontado": excedente,
            "movimientos_tesoreria_anulados": len(movs_cta),
            "movimientos_fondo_anulados": len(movs_fr),
        },
    )
    return pago


@transaction.atomic
def rechazar_pago(pago_id, usuario_validador, motivo):
    if not motivo or not motivo.strip():
        raise ServicioError("El motivo de rechazo es obligatorio.")
    pago = Pago.objects.select_for_update().get(pk=pago_id)
    if pago.estado != Pago.Estado.POR_VALIDAR:
        raise ServicioError(f"El pago está en estado '{pago.estado}' y no puede rechazarse.")
    _validar_permiso(pago, usuario_validador)
    pago.estado = Pago.Estado.RECHAZADO
    pago.validado_por = usuario_validador
    pago.motivo_rechazo = motivo
    pago.save(update_fields=["estado", "validado_por", "motivo_rechazo", "actualizado_en"])
    registrar_auditoria(
        usuario_validador,
        pago,
        "rechazar",
        {"estado": "por_validar"},
        {"estado": "rechazado", "motivo": motivo},
    )
    encolar_tarea(notificar_pago_rechazado_task, str(pago.id))
    return pago
