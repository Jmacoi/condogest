from decimal import Decimal
import logging

from celery import shared_task

from .bcv import consultar_fuente_primaria, sincronizar_tasas_bcv

logger = logging.getLogger(__name__)


def descargar_tasas_bcv():
    """Compatibilidad: devuelve {'USD': Decimal, 'EUR': Decimal} desde la fuente primaria."""
    return consultar_fuente_primaria()


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=60,
    retry_jitter=True,
    max_retries=5,
    soft_time_limit=60,
    time_limit=90,
    acks_late=True,
)
def actualizar_tasas_bcv(self, fecha=None):
    return sincronizar_tasas_bcv(fecha=fecha, respetar_cooldown=False)


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=60,
    retry_jitter=True,
    max_retries=3,
    soft_time_limit=180,
    time_limit=240,
    acks_late=True,
)
def aplicar_mora_mensual_task(self):
    """Aplica recargos mensuales por mora en todos los condominios activos con tasa configurada."""
    from apps.condominios.models import Condominio
    from apps.core.models import PoliticaCobranza
    from apps.usuarios.models import MiembroCondominio, Rol
    from .services import aplicar_recargo_mora_condominio

    politicas = PoliticaCobranza.objects.select_related("condominio").filter(
        condominio__activo=True,
        tasa_mora_mensual_pct__gt=Decimal("0.00"),
    )
    resumen = {"condominios": 0, "avisos_aplicados": 0, "errores": 0}
    for pol in politicas:
        condo = pol.condominio
        admin_miembro = (
            MiembroCondominio.objects.select_related("usuario")
            .filter(condominio=condo, activo=True, rol__in=[Rol.SUPERADMIN, Rol.ADMINISTRADOR])
            .first()
        )
        actor = admin_miembro.usuario if admin_miembro else None
        try:
            r = aplicar_recargo_mora_condominio(condo, usuario=actor)
            resumen["condominios"] += 1
            resumen["avisos_aplicados"] += int(r.get("aplicados", 0))
        except Exception:
            resumen["errores"] += 1
            logger.exception("Error aplicando mora automática en condominio %s", condo.id)
    return resumen
