"""Servicios de Convenios de Pago en Cuotas y Presupuesto Anual vs Ejecutado."""

from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import Sum
from django.utils import timezone

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError, q2

from .models import ConvenioPago, CuotaConvenio, Gasto, PresupuestoAnual
from .services import calcular_deuda_inmueble


@transaction.atomic
def crear_convenio_pago(
    *,
    inmueble: Inmueble,
    usuario,
    num_cuotas: int,
    fecha_inicio: date | None = None,
    deuda_acordada_base: Decimal | None = None,
    monto_inicial_base: Decimal = Decimal("0.00"),
    frecuencia_dias: int = 30,
    observaciones: str = "",
) -> ConvenioPago:
    inmueble_locked = Inmueble.objects.select_for_update().get(pk=inmueble.pk)
    if ConvenioPago.objects.filter(
        condominio=inmueble_locked.condominio,
        inmueble=inmueble_locked,
        estado=ConvenioPago.Estado.ACTIVO,
    ).exists():
        raise ServicioError("Este inmueble ya tiene un convenio de pago activo.")

    if num_cuotas < 1 or num_cuotas > 60:
        raise ServicioError("El número de cuotas debe estar entre 1 y 60.")
    if frecuencia_dias < 7 or frecuencia_dias > 90:
        raise ServicioError("La frecuencia entre cuotas debe estar entre 7 y 90 días.")

    if deuda_acordada_base is None:
        deuda_acordada_base = calcular_deuda_inmueble(inmueble_locked)
    deuda_acordada_base = q2(deuda_acordada_base)
    monto_inicial_base = q2(monto_inicial_base or Decimal("0.00"))

    if deuda_acordada_base <= Decimal("0.00"):
        raise ServicioError("El monto acordado del convenio debe ser mayor a cero.")
    if monto_inicial_base < Decimal("0.00"):
        raise ServicioError("El abono inicial no puede ser negativo.")
    if monto_inicial_base >= deuda_acordada_base:
        raise ServicioError("El abono inicial debe ser menor a la deuda acordada.")

    inicio = fecha_inicio or timezone.localdate()
    saldo_financiar = q2(deuda_acordada_base - monto_inicial_base)

    convenio = ConvenioPago.objects.create(
        condominio=inmueble_locked.condominio,
        inmueble=inmueble_locked,
        deuda_acordada_base=deuda_acordada_base,
        monto_inicial_base=monto_inicial_base,
        num_cuotas=num_cuotas,
        frecuencia_dias=frecuencia_dias,
        fecha_inicio=inicio,
        estado=ConvenioPago.Estado.ACTIVO,
        observaciones=(observaciones or "").strip(),
        creado_por=usuario,
    )

    cuota_base = q2(saldo_financiar / Decimal(num_cuotas))
    acumulado = Decimal("0.00")
    cuotas_a_crear = []
    for i in range(1, num_cuotas + 1):
        if i == num_cuotas:
            monto_cuota = q2(saldo_financiar - acumulado)
        else:
            monto_cuota = cuota_base
            acumulado = q2(acumulado + monto_cuota)
        cuotas_a_crear.append(
            CuotaConvenio(
                condominio=inmueble_locked.condominio,
                convenio=convenio,
                numero=i,
                fecha_vencimiento=inicio + timedelta(days=frecuencia_dias * i),
                monto_base=monto_cuota,
                monto_pagado_base=Decimal("0.00"),
                estado=CuotaConvenio.Estado.PENDIENTE,
            )
        )
    CuotaConvenio.objects.bulk_create(cuotas_a_crear)

    registrar_auditoria(
        usuario,
        convenio,
        "crear_convenio_pago",
        despues={
            "inmueble": str(inmueble_locked),
            "deuda_acordada_base": str(deuda_acordada_base),
            "monto_inicial_base": str(monto_inicial_base),
            "num_cuotas": num_cuotas,
            "frecuencia_dias": frecuencia_dias,
        },
    )
    return convenio


@transaction.atomic
def registrar_abono_convenio(
    *,
    convenio: ConvenioPago,
    usuario,
    monto_base: Decimal,
    fecha_pago: date | None = None,
    metodo: str | None = None,
    referencia: str = "",
    cuenta_id: str | None = None,
    registrar_pago_contable: bool = True,
) -> dict:
    convenio = ConvenioPago.objects.select_for_update().select_related("inmueble", "condominio").get(pk=convenio.pk)
    if convenio.estado != ConvenioPago.Estado.ACTIVO:
        raise ServicioError("Solo se pueden registrar abonos en convenios activos.")

    monto_base = q2(monto_base)
    if monto_base <= Decimal("0.00"):
        raise ServicioError("El monto del abono debe ser mayor a cero.")

    fecha = fecha_pago or timezone.localdate()
    cuotas = list(
        CuotaConvenio.objects.select_for_update()
        .filter(convenio=convenio)
        .exclude(estado=CuotaConvenio.Estado.PAGADA)
        .order_by("numero")
    )
    if not cuotas:
        raise ServicioError("El convenio no tiene cuotas pendientes.")

    restante = monto_base
    cuotas_afectadas = []
    for cuota in cuotas:
        if restante <= Decimal("0.00"):
            break
        pendiente_cuota = q2(cuota.monto_base - cuota.monto_pagado_base)
        aplicado = min(restante, pendiente_cuota)
        cuota.monto_pagado_base = q2(cuota.monto_pagado_base + aplicado)
        if cuota.monto_pagado_base >= cuota.monto_base:
            cuota.estado = CuotaConvenio.Estado.PAGADA
            cuota.fecha_pago = fecha
        else:
            cuota.estado = CuotaConvenio.Estado.PARCIAL
        cuota.save(update_fields=["monto_pagado_base", "estado", "fecha_pago", "actualizado_en"])
        restante = q2(restante - aplicado)
        cuotas_afectadas.append({"numero": cuota.numero, "aplicado_base": str(aplicado), "estado": cuota.estado})

    pendientes_restantes = CuotaConvenio.objects.filter(convenio=convenio).exclude(
        estado=CuotaConvenio.Estado.PAGADA
    ).count()
    if pendientes_restantes == 0:
        convenio.estado = ConvenioPago.Estado.CUMPLIDO
        convenio.save(update_fields=["estado", "actualizado_en"])

    pago_id = None
    if registrar_pago_contable and metodo:
        from apps.pagos.services import registrar_pago_directo

        pago = registrar_pago_directo(
            inmueble=convenio.inmueble,
            usuario_admin=usuario,
            fecha_pago=fecha,
            metodo=metodo,
            moneda_original=convenio.condominio.moneda_base,
            monto_original=monto_base,
            referencia=referencia,
            cuenta_id=cuenta_id,
        )
        pago_id = str(pago.id)

    registrar_auditoria(
        usuario,
        convenio,
        "abonar_convenio_pago",
        despues={
            "monto_base": str(monto_base),
            "cuotas_afectadas": cuotas_afectadas,
            "estado_convenio": convenio.estado,
            "pago_id": pago_id,
        },
    )
    return {
        "convenio": convenio,
        "cuotas_afectadas": cuotas_afectadas,
        "pago_id": pago_id,
        "excedente_no_aplicado_base": str(restante),
    }


@transaction.atomic
def cambiar_estado_convenio(*, convenio: ConvenioPago, nuevo_estado: str, usuario, motivo: str = "") -> ConvenioPago:
    convenio = ConvenioPago.objects.select_for_update().get(pk=convenio.pk)
    if convenio.estado != ConvenioPago.Estado.ACTIVO:
        raise ServicioError("Solo se puede cambiar el estado de convenios activos.")
    if nuevo_estado not in (ConvenioPago.Estado.INCUMPLIDO, ConvenioPago.Estado.CANCELADO):
        raise ServicioError("Estado destino inválido. Usa 'incumplido' o 'cancelado'.")
    convenio.estado = nuevo_estado
    if motivo.strip():
        sep = "\n" if convenio.observaciones else ""
        convenio.observaciones = f"{convenio.observaciones}{sep}[{nuevo_estado.upper()}] {motivo.strip()}"
    convenio.save(update_fields=["estado", "observaciones", "actualizado_en"])

    registrar_auditoria(
        usuario,
        convenio,
        f"convenio_{nuevo_estado}",
        despues={"motivo": motivo.strip()},
    )
    return convenio


@transaction.atomic
def guardar_presupuesto_linea(
    *,
    condominio,
    usuario,
    anio: int,
    categoria: str,
    monto_presupuestado_base: Decimal,
    notas: str = "",
) -> PresupuestoAnual:
    cat = (categoria or "").strip()
    if not cat:
        raise ServicioError("La categoría del presupuesto es obligatoria.")
    if anio < 2000 or anio > 2100:
        raise ServicioError("El año del presupuesto es inválido.")
    monto = q2(monto_presupuestado_base)
    if monto < Decimal("0.00"):
        raise ServicioError("El monto presupuestado no puede ser negativo.")

    item, creado = PresupuestoAnual.objects.update_or_create(
        condominio=condominio,
        anio=anio,
        categoria=cat,
        defaults={
            "monto_presupuestado_base": monto,
            "notas": (notas or "").strip(),
            "creado_por": usuario,
        },
    )
    registrar_auditoria(
        usuario,
        item,
        "crear_presupuesto" if creado else "actualizar_presupuesto",
        despues={"anio": anio, "categoria": cat, "monto_presupuestado_base": str(monto)},
    )
    return item


def obtener_comparativo_presupuesto(condominio, anio: int) -> dict:
    presupuestos = list(
        PresupuestoAnual.objects.filter(condominio=condominio, anio=anio).order_by("categoria")
    )
    gastos_agg = list(
        Gasto.objects.filter(
            condominio=condominio,
            anulado=False,
            periodo__anio=anio,
        )
        .values("categoria")
        .annotate(ejecutado=Sum("monto_base"))
    )

    por_clave: dict[str, dict] = {}
    for p in presupuestos:
        key = p.categoria.strip().lower()
        por_clave[key] = {
            "id": str(p.id),
            "categoria": p.categoria,
            "presupuestado_base": q2(p.monto_presupuestado_base),
            "ejecutado_base": Decimal("0.00"),
            "notas": p.notas,
        }

    for g in gastos_agg:
        cat_name = (g["categoria"] or "Sin categoría").strip() or "Sin categoría"
        key = cat_name.lower()
        ejec = q2(g["ejecutado"] or Decimal("0.00"))
        if key in por_clave:
            por_clave[key]["ejecutado_base"] = q2(por_clave[key]["ejecutado_base"] + ejec)
        else:
            por_clave[key] = {
                "id": None,
                "categoria": cat_name,
                "presupuestado_base": Decimal("0.00"),
                "ejecutado_base": ejec,
                "notas": "",
            }

    items = []
    total_presup = Decimal("0.00")
    total_ejec = Decimal("0.00")
    excedidas = 0

    for row in sorted(por_clave.values(), key=lambda x: x["categoria"].lower()):
        pres = row["presupuestado_base"]
        ejec = row["ejecutado_base"]
        diff = q2(pres - ejec)
        if pres > Decimal("0.00"):
            pct = q2((ejec / pres) * Decimal("100"))
        elif ejec > Decimal("0.00"):
            pct = Decimal("100.00")
        else:
            pct = Decimal("0.00")
        excedido = ejec > pres
        if excedido:
            excedidas += 1
        total_presup = q2(total_presup + pres)
        total_ejec = q2(total_ejec + ejec)
        items.append(
            {
                "id": row["id"],
                "categoria": row["categoria"],
                "presupuestado_base": f"{pres:.2f}",
                "ejecutado_base": f"{ejec:.2f}",
                "diferencia_base": f"{diff:.2f}",
                "porcentaje_ejecucion": f"{pct:.2f}",
                "alerta_excedido": excedido,
                "notas": row["notas"],
            }
        )

    diff_total = q2(total_presup - total_ejec)
    pct_total = (
        q2((total_ejec / total_presup) * Decimal("100"))
        if total_presup > Decimal("0.00")
        else (Decimal("100.00") if total_ejec > Decimal("0.00") else Decimal("0.00"))
    )

    return {
        "anio": anio,
        "moneda_base": condominio.moneda_base,
        "total_presupuestado_base": f"{total_presup:.2f}",
        "total_ejecutado_base": f"{total_ejec:.2f}",
        "diferencia_total_base": f"{diff_total:.2f}",
        "porcentaje_ejecucion_total": f"{pct_total:.2f}",
        "categorias_excedidas": excedidas,
        "items": items,
    }
