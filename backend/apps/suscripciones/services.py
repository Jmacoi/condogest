from decimal import Decimal

from django.db import transaction

from apps.condominios.models import Inmueble
from apps.core.audit import registrar_auditoria
from apps.core.money import ServicioError

from .models import PlanSuscripcion, SuscripcionCondominio

PLANES_DEFAULT = [
    {
        "codigo": "starter",
        "nombre": "Emprendedor / Pequeño",
        "descripcion": "Ideal para edificios pequeños, casas o conjuntos de hasta 25 unidades.",
        "max_inmuebles": 25,
        "precio_mensual_base": Decimal("15.00"),
        "permite_notificacion_morosos": False,
        "permite_estadisticas_avanzadas": False,
        "permite_categorias_jerarquicas": False,
        "orden": 1,
    },
    {
        "codigo": "residencial",
        "nombre": "Residencial",
        "descripcion": "Para conjuntos residenciales medianos de hasta 80 apartamentos o casas.",
        "max_inmuebles": 80,
        "precio_mensual_base": Decimal("35.00"),
        "permite_notificacion_morosos": True,
        "permite_estadisticas_avanzadas": False,
        "permite_categorias_jerarquicas": True,
        "orden": 2,
    },
    {
        "codigo": "comercial",
        "nombre": "Torre / Comercial",
        "descripcion": "Torres, centros comerciales y urbanizaciones de hasta 200 locales o viviendas.",
        "max_inmuebles": 200,
        "precio_mensual_base": Decimal("70.00"),
        "permite_notificacion_morosos": True,
        "permite_estadisticas_avanzadas": True,
        "permite_categorias_jerarquicas": True,
        "orden": 3,
    },
    {
        "codigo": "enterprise",
        "nombre": "Administradora / Enterprise",
        "descripcion": "Unidades ilimitadas, múltiples edificios y soporte prioritario.",
        "max_inmuebles": 0,
        "precio_mensual_base": Decimal("120.00"),
        "permite_notificacion_morosos": True,
        "permite_estadisticas_avanzadas": True,
        "permite_categorias_jerarquicas": True,
        "orden": 4,
    },
]


def asegurar_planes_default() -> list[PlanSuscripcion]:
    planes = []
    for item in PLANES_DEFAULT:
        plan, _ = PlanSuscripcion.objects.get_or_create(codigo=item["codigo"], defaults=item)
        planes.append(plan)
    return planes


def obtener_suscripcion(condominio) -> SuscripcionCondominio:
    asegurar_planes_default()
    susc = SuscripcionCondominio.objects.select_related("plan").filter(condominio=condominio).first()
    if susc is not None:
        return susc
    plan_default = PlanSuscripcion.objects.get(codigo="residencial")
    return SuscripcionCondominio.objects.create(
        condominio=condominio, plan=plan_default, estado=SuscripcionCondominio.Estado.ACTIVA
    )


def limite_inmuebles_plan(suscripcion: SuscripcionCondominio) -> int:
    """Devuelve el límite máximo de inmuebles (0 = ilimitado)."""
    if suscripcion.max_inmuebles_override is not None:
        return suscripcion.max_inmuebles_override
    return suscripcion.plan.max_inmuebles


def verificar_cupo_inmuebles(condominio, nuevos: int = 1) -> None:
    susc = obtener_suscripcion(condominio)
    if susc.estado not in (SuscripcionCondominio.Estado.ACTIVA, SuscripcionCondominio.Estado.PRUEBA):
        raise ServicioError(
            f"La suscripción del condominio está en estado '{susc.get_estado_display()}'. "
            "Regulariza tu plan para registrar nuevos inmuebles."
        )
    limite = limite_inmuebles_plan(susc)
    if limite == 0:
        return
    actuales = Inmueble.objects.filter(condominio=condominio).count()
    if actuales + nuevos > limite:
        raise ServicioError(
            f"Límite de unidades alcanzado para el plan '{susc.plan.nombre}' "
            f"({actuales}/{limite} inmuebles). Actualiza tu plan para registrar {nuevos} unidad(es) adicional(es)."
        )


def verificar_feature(condominio, feature_attr: str) -> None:
    susc = obtener_suscripcion(condominio)
    if susc.estado not in (SuscripcionCondominio.Estado.ACTIVA, SuscripcionCondominio.Estado.PRUEBA):
        raise ServicioError("Tu suscripción no está activa.")
    if not getattr(susc.plan, feature_attr, False):
        raise ServicioError(
            f"Tu plan actual ('{susc.plan.nombre}') no incluye esta funcionalidad. Actualiza tu plan para habilitarla."
        )


@transaction.atomic
def cambiar_plan(condominio, plan_codigo: str, usuario) -> SuscripcionCondominio:
    asegurar_planes_default()
    nuevo_plan = PlanSuscripcion.objects.filter(codigo=plan_codigo, activo=True).first()
    if nuevo_plan is None:
        raise ServicioError("El plan seleccionado no existe o no está disponible.")

    susc = obtener_suscripcion(condominio)
    actuales = Inmueble.objects.filter(condominio=condominio).count()
    if nuevo_plan.max_inmuebles > 0 and actuales > nuevo_plan.max_inmuebles:
        raise ServicioError(
            f"No puedes cambiar al plan '{nuevo_plan.nombre}' (máx. {nuevo_plan.max_inmuebles} unidades) "
            f"porque el condominio ya tiene {actuales} inmuebles registrados."
        )

    antes = {"plan": susc.plan.codigo, "estado": susc.estado}
    susc.plan = nuevo_plan
    susc.estado = SuscripcionCondominio.Estado.ACTIVA
    susc.max_inmuebles_override = None
    susc.save(update_fields=["plan", "estado", "max_inmuebles_override", "actualizado_en"])
    registrar_auditoria(
        usuario, susc, "cambiar_plan", antes, {"plan": nuevo_plan.codigo, "estado": susc.estado}, condominio_id=condominio.id
    )
    return susc


@transaction.atomic
def activar_plan_y_limpiar_demo(condominio, plan_codigo: str, usuario) -> dict:
    """Activa un plan real y retira atómicamente el entorno demo sin violar NoDeleteModel."""
    if not getattr(usuario, "email_verificado", False):
        raise ServicioError(
            "Debes verificar tu correo electrónico antes de activar un plan real."
        )
    if not condominio.es_demo:
        raise ServicioError(
            "Solo se puede ejecutar la limpieza de demostración sobre un condominio en Modo Demo."
        )

    asegurar_planes_default()
    nuevo_plan = PlanSuscripcion.objects.filter(codigo=plan_codigo, activo=True).first()
    if nuevo_plan is None:
        raise ServicioError("El plan seleccionado no existe o no está disponible.")

    from apps.usuarios.models import MiembroCondominio

    susc = obtener_suscripcion(condominio)
    antes = {"plan": susc.plan.codigo, "estado": susc.estado, "condominio_activo": condominio.activo}

    susc.plan = nuevo_plan
    susc.estado = SuscripcionCondominio.Estado.ACTIVA
    susc.max_inmuebles_override = None
    susc.save(update_fields=["plan", "estado", "max_inmuebles_override", "actualizado_en"])

    condominio.activo = False
    condominio.save(update_fields=["activo", "actualizado_en"])

    MiembroCondominio.objects.filter(usuario=usuario, condominio=condominio).update(activo=False)

    registrar_auditoria(
        usuario,
        condominio,
        "activar_plan_limpiar_demo",
        antes,
        {"plan": nuevo_plan.codigo, "estado": susc.estado, "condominio_activo": False},
        condominio_id=condominio.id,
    )
    return {
        "plan": nuevo_plan,
        "requiere_onboarding": True,
        "demo_limpiado": True,
    }
