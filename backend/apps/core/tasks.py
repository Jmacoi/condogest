from celery import shared_task

from apps.finanzas.models import AvisoCobro
from apps.pagos.models import Pago

from .notificaciones import (
    notificar_aviso_emitido,
    notificar_pago_aprobado,
    notificar_pago_rechazado,
)


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=30, max_retries=3)
def notificar_avisos_periodo_task(self, periodo_id: str) -> dict:
    avisos = (
        AvisoCobro.objects.filter(periodo_id=periodo_id)
        .exclude(estado=AvisoCobro.Estado.ANULADO)
        .select_related("condominio", "inmueble__propietario", "inmueble__inquilino", "periodo")
    )
    enviados = 0
    for aviso in avisos:
        enviados += notificar_aviso_emitido(aviso)
    return {"periodo_id": str(periodo_id), "enviados": enviados}


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=30, max_retries=3)
def notificar_pago_aprobado_task(self, pago_id: str) -> dict:
    pago = (
        Pago.objects.select_related("condominio", "inmueble__propietario", "inmueble__inquilino", "usuario_reporta")
        .prefetch_related("aplicaciones__aviso_cobro__periodo")
        .get(pk=pago_id)
    )
    enviados = notificar_pago_aprobado(pago)
    return {"pago_id": str(pago_id), "enviados": enviados}


@shared_task(bind=True, autoretry_for=(Exception,), retry_backoff=30, max_retries=3)
def notificar_pago_rechazado_task(self, pago_id: str) -> dict:
    pago = Pago.objects.select_related(
        "condominio", "inmueble__propietario", "inmueble__inquilino", "usuario_reporta"
    ).get(pk=pago_id)
    enviados = notificar_pago_rechazado(pago)
    return {"pago_id": str(pago_id), "enviados": enviados}

