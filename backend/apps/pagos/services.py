from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2
from apps.core.notificaciones import encolar_tarea
from apps.core.tasks import notificar_pago_aprobado_task, notificar_pago_rechazado_task
from apps.finanzas.models import AvisoCobro
from apps.finanzas.services import convertir_moneda, factor_conversion
from apps.usuarios.models import MiembroCondominio, Rol

from .models import AplicacionPago, Pago

ROLES_VALIDADORES = {Rol.SUPERADMIN, Rol.ADMINISTRADOR, Rol.JUNTA}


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


def _validar_permiso(pago, usuario):
    ok = MiembroCondominio.objects.filter(
        usuario=usuario, condominio_id=pago.condominio_id, activo=True, rol__in=ROLES_VALIDADORES
    ).exists()
    if not ok:
        raise ServicioError("El usuario no tiene rol para validar pagos en este condominio.")


@transaction.atomic
def aprobar_pago(pago_id, usuario_validador, notificar: bool = True, cuenta_id=None):
    pago = Pago.objects.select_for_update().get(pk=pago_id)
    if pago.estado != Pago.Estado.POR_VALIDAR:
        raise ServicioError(f"El pago está en estado '{pago.estado}' y no puede aprobarse.")
    _validar_permiso(pago, usuario_validador)

    inmueble = Inmueble.objects.select_for_update().get(pk=pago.inmueble_id)
    restante = q2(pago.monto_equivalente_base)
    saldo_antes = inmueble.saldo_a_favor_base

    avisos = (
        AvisoCobro.objects.select_for_update(of=("self",))
        .select_related("periodo")
        .filter(inmueble=inmueble, estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
        .order_by("periodo__anio", "periodo__mes", "fecha_vencimiento", "numero_recibo")
    )

    from apps.core.models import PoliticaCobranza
    from apps.finanzas.models import DetalleAvisoCobro
    import calendar
    from datetime import date as _date

    politica = PoliticaCobranza.objects.filter(condominio_id=pago.condominio_id).first()
    desc_pct = Decimal(politica.descuento_pronto_pago_pct) if politica else Decimal("0.00")
    dias_pp = int(politica.dias_pronto_pago or 0) if politica else 0

    aplicados = []
    for aviso in avisos:
        if restante <= 0:
            break

        # Fase 23: Descuento automático por pronto pago (si se paga completo dentro del plazo)
        if (
            desc_pct > Decimal("0.00")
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
        if deuda <= 0:
            continue
        monto = min(deuda, restante)
        AplicacionPago.objects.create(pago=pago, aviso_cobro=aviso, monto_aplicado_base=monto)
        aviso.monto_pagado_base += monto
        aviso.estado = (
            AvisoCobro.Estado.PAGADO if aviso.monto_pagado_base >= aviso.monto_total_base else AvisoCobro.Estado.PARCIAL
        )
        aviso.save(update_fields=["monto_pagado_base", "estado", "actualizado_en"])
        restante -= monto
        aplicados.append({"aviso": aviso.numero_recibo, "monto": monto})

    deuda_inicial_aplicada = Decimal("0.00")
    inm_update_fields = []
    if restante > 0 and (inmueble.deuda_inicial_base or Decimal("0.00")) > 0:
        deuda_inicial_aplicada = min(inmueble.deuda_inicial_base, restante)
        inmueble.deuda_inicial_base = q2(inmueble.deuda_inicial_base - deuda_inicial_aplicada)
        restante = q2(restante - deuda_inicial_aplicada)
        inm_update_fields.append("deuda_inicial_base")

    if restante > 0:
        inmueble.saldo_a_favor_base = q2(inmueble.saldo_a_favor_base + restante)
        inm_update_fields.append("saldo_a_favor_base")

    # Si ya no tiene deuda pendiente tras aplicar el pago, limpiar moroso_manual automáticamente
    if inmueble.moroso_manual and (inmueble.deuda_inicial_base or Decimal("0.00")) <= 0:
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
    pago.save(update_fields=["estado", "validado_por", "actualizado_en"])

    # Fase 21: Integración automática con Libro de Bancos (si se indicó cuenta bancaria destino)
    if cuenta_id:
        from apps.condominios.models import CuentaBancariaCondominio
        from apps.finanzas.models import MovimientoCuenta

        cuenta = CuentaBancariaCondominio.objects.select_for_update().filter(
            condominio_id=pago.condominio_id, pk=cuenta_id
        ).first()
        if cuenta is None:
            raise ServicioError("La cuenta bancaria seleccionada no pertenece a este condominio.")
        MovimientoCuenta.objects.create(
            condominio_id=pago.condominio_id,
            cuenta=cuenta,
            tipo=MovimientoCuenta.Tipo.INGRESO,
            moneda_original=pago.moneda_original,
            monto_original=pago.monto_original,
            tasa_aplicada=pago.tasa_aplicada,
            monto_equivalente_base=pago.monto_equivalente_base,
            fecha=pago.fecha_pago,
            concepto=f"Pago aprobado - {inmueble}",
            referencia=pago.referencia or "",
            pago=pago,
            registrado_por=usuario_validador,
        )

    registrar_auditoria(
        usuario_validador, pago, "aprobar", {"estado": "por_validar", "saldo_a_favor_base": saldo_antes},
        {
            "estado": "aprobado",
            "aplicaciones": aplicados,
            "deuda_inicial_aplicada": deuda_inicial_aplicada,
            "excedente_a_saldo": restante,
            "saldo_a_favor_base": inmueble.saldo_a_favor_base,
        },
    )
    if notificar:
        encolar_tarea(notificar_pago_aprobado_task, str(pago.id))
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
    registrar_auditoria(usuario_validador, pago, "rechazar", {"estado": "por_validar"},
                        {"estado": "rechazado", "motivo": motivo})
    encolar_tarea(notificar_pago_rechazado_task, str(pago.id))
    return pago
