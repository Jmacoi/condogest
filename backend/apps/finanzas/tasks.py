from celery import shared_task

from .bcv import consultar_fuente_primaria, sincronizar_tasas_bcv


def descargar_tasas_bcv():
    """Compatibilidad: devuelve {'USD': Decimal, 'EUR': Decimal} desde la fuente primaria."""
    return consultar_fuente_primaria()


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=60, max_retries=5)
def actualizar_tasas_bcv(self, fecha=None):
    return sincronizar_tasas_bcv(fecha=fecha, respetar_cooldown=False)
