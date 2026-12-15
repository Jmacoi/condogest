import calendar
from datetime import date
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from apps.condominios.models import GrupoInmueble, Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2, repartir
from apps.core.notificaciones import encolar_tarea
from apps.core.tasks import notificar_avisos_periodo_task

from .models import AvisoCobro, DetalleAvisoCobro, Gasto, Periodo, TasaCambio

MONEDAS = {"VES", "USD", "EUR"}


# ---------------------------------------------------------------- Tasas ----
def obtener_tasa_ves(moneda, fecha):
    """Bs por 1 unidad de `moneda` (BCV). Usa la tasa más reciente <= fecha (fines de semana/feriados)."""
    if moneda == "VES":
        return Decimal("1")
    tasa = (
        TasaCambio.objects.filter(moneda=moneda, fuente="BCV", fecha__lte=fecha)
        .order_by("-fecha")
        .first()
    )
    if tasa is None:
        raise ServicioError(f"No hay tasa BCV de {moneda} disponible para {fecha}.")
    return tasa.tasa_ves


def factor_conversion(moneda_origen, moneda_destino, fecha):
    if moneda_origen not in MONEDAS or moneda_destino not in MONEDAS:
        raise ServicioError("Moneda no soportada.")
    if moneda_origen == moneda_destino:
        return Decimal("1")
    # VES->USD/EUR: 1/tasa | USD/EUR->VES: tasa | EUR<->USD: tasa_eur/tasa_usd (cruzada BCV)
    return obtener_tasa_ves(moneda_origen, fecha) / obtener_tasa_ves(moneda_destino, fecha)


def convertir_moneda(monto, moneda_origen, moneda_destino, fecha):
    return q2(Decimal(monto) * factor_conversion(moneda_origen, moneda_destino, fecha))


def calcular_deuda_inmueble(inmueble) -> Decimal:
    """Deuda total oficial del inmueble: avisos pendientes/parciales + deuda_inicial_base."""
    avisos = inmueble.avisos.filter(estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL])
    deuda_avisos = sum((a.monto_total_base - a.monto_pagado_base for a in avisos), Decimal("0.00"))
    return q2(deuda_avisos + (inmueble.deuda_inicial_base or Decimal("0.00")))


def es_inmueble_moroso(inmueble) -> bool:
    return calcular_deuda_inmueble(inmueble) > Decimal("0.00")


# ------------------------------------------------------------- Avisos ------
def _fecha_vencimiento(periodo, dia):
    ultimo = calendar.monthrange(periodo.anio, periodo.mes)[1]
    return date(periodo.anio, periodo.mes, min(dia, ultimo))


def _ids_grupo_y_descendientes(condominio_id, grupo_id):
    """Devuelve el conjunto de IDs del grupo y todos sus subgrupos en el condominio."""
    grupos = list(GrupoInmueble.objects.filter(condominio_id=condominio_id).values_list("id", "padre_id"))
    hijos_por_padre = {}
    for gid, pid in grupos:
        hijos_por_padre.setdefault(pid, []).append(gid)
    resultado = set()
    pila = [grupo_id]
    while pila:
        actual = pila.pop()
        if actual in resultado:
            continue
        resultado.add(actual)
        pila.extend(hijos_por_padre.get(actual, []))
    return resultado


def _aportes_gasto(gasto, inmuebles):
    """Devuelve {inmueble_id: monto} con centavos exactos para un gasto (soporta grupo_objetivo jerárquico)."""
    if gasto.tipo_reparto == Gasto.Reparto.INDIVIDUAL:
        if gasto.inmueble_id is None:
            raise ServicioError("Gasto individual sin inmueble asignado.")
        return {gasto.inmueble_id: q2(gasto.monto_base)}

    objetivo = inmuebles
    if gasto.grupo_objetivo_id is not None:
        ids_grupos = _ids_grupo_y_descendientes(gasto.condominio_id, gasto.grupo_objetivo_id)
        objetivo = [i for i in inmuebles if i.grupo_id in ids_grupos]
        if not objetivo:
            raise ServicioError(f"El grupo '{gasto.grupo_objetivo}' no tiene inmuebles asignados.")

    if gasto.tipo_reparto == Gasto.Reparto.ALICUOTA:
        pesos = [i.alicuota for i in objetivo]
        suma = sum(pesos)
        if gasto.grupo_objetivo_id is None:
            if abs(suma - Decimal("100")) > Decimal("0.001"):
                raise ServicioError(
                    f"Las alícuotas suman {suma} y deben sumar 100 (±0.001) para repartir por alícuota."
                )
        elif suma <= Decimal("0"):
            raise ServicioError("Las alícuotas del grupo objetivo deben ser mayores a 0.")
    else:  # cuota_fija: partes iguales
        pesos = [Decimal("1")] * len(objetivo)
    partes = repartir(gasto.monto_base, pesos)
    return {i.id: m for i, m in zip(objetivo, partes)}


@transaction.atomic
def generar_avisos_periodo(periodo_id, usuario, notificar: bool = True):
    periodo = Periodo.objects.select_for_update().select_related("condominio").get(pk=periodo_id)
    condominio = periodo.condominio
    if periodo.estado != Periodo.Estado.BORRADOR:
        raise ServicioError("Solo se pueden emitir avisos de un periodo en borrador.")

    gastos = list(
        Gasto.objects.filter(periodo=periodo, anulado=False).select_related("inmueble", "grupo_objetivo")
    )
    if not gastos:
        raise ServicioError("El periodo no tiene gastos activos.")
    inmuebles = list(
        Inmueble.objects.select_for_update().filter(condominio=condominio).order_by("torre_o_zona", "identificador")
    )
    if not inmuebles:
        raise ServicioError("El condominio no tiene inmuebles.")

    lineas = {i.id: [] for i in inmuebles}  # inmueble_id -> [(gasto, concepto, monto)]
    for g in gastos:
        for inmueble_id, monto in _aportes_gasto(g, inmuebles).items():
            if monto:
                lineas[inmueble_id].append((g, g.categoria, monto))

    vencimiento = _fecha_vencimiento(periodo, condominio.dia_vencimiento)
    avisos = []
    secuencia = 0
    for inmueble in inmuebles:
        items = lineas[inmueble.id]
        if not items:
            continue
        subtotal = sum(m for _, _, m in items)
        fondo = q2(subtotal * condominio.porcentaje_fondo_reserva / Decimal("100"))
        total = subtotal + fondo
        secuencia += 1
        if periodo.tipo_cuota == Periodo.TipoCuota.EXTRAORDINARIA:
            num_recibo = f"E{periodo.anio}{periodo.mes:02d}-{str(periodo.id)[:4].upper()}-{secuencia:04d}"
        else:
            num_recibo = f"{periodo.anio}{periodo.mes:02d}-{secuencia:04d}"
        aviso = AvisoCobro.objects.create(
            condominio=condominio,
            inmueble=inmueble,
            periodo=periodo,
            tipo_cuota=periodo.tipo_cuota,
            numero_recibo=num_recibo,
            monto_total_base=total,
            fecha_vencimiento=vencimiento,
        )
        DetalleAvisoCobro.objects.bulk_create(
            [
                DetalleAvisoCobro(aviso_cobro=aviso, gasto=g, concepto=c, monto_correspondiente_base=m)
                for g, c, m in items
            ]
            + (
                [DetalleAvisoCobro(aviso_cobro=aviso, concepto="Fondo de reserva", monto_correspondiente_base=fondo)]
                if fondo
                else []
            )
        )
        # Descuento automático del saldo a favor
        if inmueble.saldo_a_favor_base > 0:
            descuento = min(inmueble.saldo_a_favor_base, total)
            antes = {"saldo_a_favor_base": inmueble.saldo_a_favor_base}
            inmueble.saldo_a_favor_base -= descuento
            inmueble.save(update_fields=["saldo_a_favor_base", "actualizado_en"])
            aviso.monto_pagado_base = descuento
            aviso.estado = AvisoCobro.Estado.PAGADO if descuento == total else AvisoCobro.Estado.PARCIAL
            aviso.save(update_fields=["monto_pagado_base", "estado", "actualizado_en"])
            registrar_auditoria(
                usuario, inmueble, "aplicar_saldo_a_favor", antes,
                {"saldo_a_favor_base": inmueble.saldo_a_favor_base, "aviso": aviso.numero_recibo, "descuento": descuento},
            )
        avisos.append(aviso)

    periodo.estado = Periodo.Estado.EMITIDO
    periodo.fecha_emision = timezone.localdate()
    periodo.save(update_fields=["estado", "fecha_emision", "actualizado_en"])
    registrar_auditoria(
        usuario, periodo, "emitir_avisos", {"estado": "borrador"},
        {"estado": "emitido", "avisos": len(avisos), "total_base": sum(a.monto_total_base for a in avisos)},
    )
    if notificar:
        encolar_tarea(notificar_avisos_periodo_task, str(periodo.id))
    return avisos


# ---------------------------------------------------------- Anulaciones ----
@transaction.atomic
def anular_gasto(gasto_id, usuario, motivo=""):
    gasto = Gasto.objects.select_for_update().select_related("periodo").get(pk=gasto_id)
    if gasto.anulado:
        raise ServicioError("El gasto ya está anulado.")
    if gasto.periodo.estado != Periodo.Estado.BORRADOR:
        raise ServicioError("No se puede anular un gasto de un periodo ya emitido; use una nota de crédito/débito.")
    gasto.anulado = True
    gasto.save(update_fields=["anulado", "actualizado_en"])
    registrar_auditoria(usuario, gasto, "anular", {"anulado": False}, {"anulado": True, "motivo": motivo})
    return gasto


@transaction.atomic
def anular_aviso(aviso_id, usuario, motivo=""):
    aviso = AvisoCobro.objects.select_for_update().get(pk=aviso_id)
    if aviso.estado == AvisoCobro.Estado.ANULADO:
        raise ServicioError("El aviso ya está anulado.")
    if aviso.monto_pagado_base > 0:
        raise ServicioError("El aviso tiene pagos aplicados; no se puede anular.")
    antes = {"estado": aviso.estado}
    aviso.estado = AvisoCobro.Estado.ANULADO
    aviso.save(update_fields=["estado", "actualizado_en"])
    registrar_auditoria(usuario, aviso, "anular", antes, {"estado": "anulado", "motivo": motivo})
    return aviso


# ---------------------------------------------- Recargo de Mora Recurrente ----
@transaction.atomic
def aplicar_recargo_mora_condominio(condominio, usuario, fecha_ref=None) -> dict:
    """Aplica recargo mensual por mora de forma idempotente por ciclo de 30 días.

    Un aviso vencido (pasados `dias_gracia_morosidad`) recibe recargo si:
    - nunca se le ha aplicado mora (`mora_aplicada_en is None`), o
    - han pasado al menos 30 días desde la última aplicación (`mora_aplicada_en <= hoy - 30 días`).
    """
    from datetime import timedelta
    from django.db.models import Q
    from apps.core.notificaciones import obtener_politica_cobranza

    hoy = fecha_ref or timezone.localdate()
    politica = obtener_politica_cobranza(condominio)
    tasa_pct = Decimal(politica.tasa_mora_mensual_pct or Decimal("0.00"))
    if tasa_pct <= Decimal("0.00"):
        return {"aplicados": 0, "total_recargo_base": "0.00", "tasa_mora_mensual_pct": "0.00"}

    fecha_corte = hoy - timedelta(days=int(politica.dias_gracia_morosidad or 0))
    limite_ciclo_mensual = hoy - timedelta(days=30)
    avisos = (
        AvisoCobro.objects.select_for_update(of=("self",))
        .filter(
            condominio=condominio,
            estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL],
            fecha_vencimiento__lt=fecha_corte,
        )
        .filter(Q(mora_aplicada_en__isnull=True) | Q(mora_aplicada_en__lte=limite_ciclo_mensual))
        .order_by("fecha_vencimiento", "numero_recibo")
    )

    aplicados = 0
    total_recargo = Decimal("0.00")
    for aviso in avisos:
        saldo = q2(aviso.monto_total_base - aviso.monto_pagado_base)
        if saldo <= Decimal("0.00"):
            continue
        recargo = q2(saldo * tasa_pct / Decimal("100"))
        if recargo <= Decimal("0.00"):
            continue

        antes_total = aviso.monto_total_base
        DetalleAvisoCobro.objects.create(
            aviso_cobro=aviso,
            concepto=f"Recargo por mora ({tasa_pct}% — {hoy.strftime('%m/%Y')})",
            monto_correspondiente_base=recargo,
        )
        aviso.monto_recargo_mora_base = q2(aviso.monto_recargo_mora_base + recargo)
        aviso.monto_total_base = q2(aviso.monto_total_base + recargo)
        aviso.mora_aplicada_en = hoy
        aviso.save(
            update_fields=[
                "monto_recargo_mora_base",
                "monto_total_base",
                "mora_aplicada_en",
                "actualizado_en",
            ]
        )
        if usuario is not None:
            registrar_auditoria(
                usuario=usuario,
                instancia=aviso,
                accion="aplicar_mora",
                antes={"monto_total_base": antes_total},
                despues={"monto_total_base": aviso.monto_total_base, "recargo_mora": recargo},
            )
        aplicados += 1
        total_recargo = q2(total_recargo + recargo)

    return {
        "aplicados": aplicados,
        "total_recargo_base": f"{total_recargo:.2f}",
        "tasa_mora_mensual_pct": f"{tasa_pct:.2f}",
    }


@transaction.atomic
def cerrar_periodo(periodo_id, usuario) -> dict:
    """Cierra contablemente un periodo EMITIDO impidiendo cambios posteriores y registrando resumen en auditoría."""
    from django.db.models import Sum

    periodo = Periodo.objects.select_for_update().select_related("condominio").get(pk=periodo_id)
    if periodo.estado != Periodo.Estado.EMITIDO:
        raise ServicioError(
            f"Solo se pueden cerrar periodos emitidos (estado actual: '{periodo.estado}')."
        )

    avisos_qs = AvisoCobro.objects.filter(periodo=periodo).exclude(estado=AvisoCobro.Estado.ANULADO)
    tot = avisos_qs.aggregate(
        facturado=Sum("monto_total_base"),
        recaudado=Sum("monto_pagado_base"),
    )
    facturado = q2(tot["facturado"] or Decimal("0.00"))
    recaudado = q2(tot["recaudado"] or Decimal("0.00"))
    pendiente = q2(facturado - recaudado)
    pagados_cnt = avisos_qs.filter(estado=AvisoCobro.Estado.PAGADO).count()
    pendientes_cnt = avisos_qs.filter(
        estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL]
    ).count()

    periodo.estado = Periodo.Estado.CERRADO
    periodo.save(update_fields=["estado", "actualizado_en"])

    resumen = {
        "estado": "cerrado",
        "facturado_base": f"{facturado:.2f}",
        "recaudado_base": f"{recaudado:.2f}",
        "pendiente_base": f"{pendiente:.2f}",
        "avisos_pagados": pagados_cnt,
        "avisos_pendientes": pendientes_cnt,
    }
    registrar_auditoria(
        usuario=usuario,
        instancia=periodo,
        accion="cerrar_periodo",
        antes={"estado": "emitido"},
        despues=resumen,
    )
    return {"periodo": periodo, **resumen}


@transaction.atomic
def clonar_gastos_periodo(periodo_destino_id, usuario, periodo_origen_id=None) -> dict:
    """Clona los gastos comunes activos (alícuota/cuota_fija) del periodo anterior hacia un borrador."""
    destino = Periodo.objects.select_for_update().select_related("condominio").get(pk=periodo_destino_id)
    if destino.estado != Periodo.Estado.BORRADOR:
        raise ServicioError("Solo puedes clonar gastos hacia un periodo en estado borrador.")

    if periodo_origen_id:
        origen = Periodo.objects.filter(condominio=destino.condominio, pk=periodo_origen_id).first()
        if origen is None or origen.id == destino.id:
            raise ServicioError("El periodo de origen seleccionado no es válido.")
    else:
        origen = (
            Periodo.objects.filter(
                condominio=destino.condominio,
                tipo_cuota=Periodo.TipoCuota.ORDINARIA,
            )
            .exclude(pk=destino.id)
            .filter(gastos__anulado=False)
            .distinct()
            .order_by("-anio", "-mes")
            .first()
        )
        if origen is None:
            raise ServicioError("No existe un periodo anterior con gastos activos para clonar.")

    gastos_origen = list(
        Gasto.objects.filter(periodo=origen, anulado=False)
        .exclude(tipo_reparto=Gasto.Reparto.INDIVIDUAL)
        .order_by("categoria", "creado_en")
    )
    if not gastos_origen:
        raise ServicioError("El periodo de origen no tiene gastos comunes activos para clonar.")

    creados = []
    for g in gastos_origen:
        creados.append(
            Gasto.objects.create(
                condominio=destino.condominio,
                periodo=destino,
                categoria=g.categoria,
                descripcion=g.descripcion,
                proveedor=g.proveedor,
                monto_base=g.monto_base,
                tipo_reparto=g.tipo_reparto,
                grupo_objetivo=g.grupo_objetivo,
            )
        )

    total_clonado = q2(sum((g.monto_base for g in creados), Decimal("0.00")))
    registrar_auditoria(
        usuario=usuario,
        instancia=destino,
        accion="clonar_gastos_periodo",
        despues={
            "origen": f"{origen.mes:02d}/{origen.anio}",
            "cantidad": len(creados),
            "total_base": f"{total_clonado:.2f}",
        },
    )
    return {
        "origen_label": f"{origen.mes:02d}/{origen.anio}",
        "clonados": len(creados),
        "total_clonado_base": f"{total_clonado:.2f}",
    }
