import logging

from celery import shared_task

from apps.condominios.models import Condominio
from apps.core.models import HistorialNotificacion
from apps.finanzas.models import AvisoCobro
from apps.pagos.models import Pago

from .notificaciones import (
    ejecutar_cobranza_condominio,
    notificar_aviso_emitido,
    notificar_pago_aprobado,
    notificar_pago_rechazado,
    obtener_politica_cobranza,
)

logger = logging.getLogger(__name__)


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=30,
    retry_jitter=True,
    max_retries=3,
    soft_time_limit=120,
    time_limit=180,
    acks_late=True,
)
def notificar_avisos_periodo_task(self, periodo_id: str) -> dict:
    avisos = list(
        AvisoCobro.objects.filter(periodo_id=periodo_id)
        .exclude(estado=AvisoCobro.Estado.ANULADO)
        .select_related("condominio", "inmueble__propietario", "inmueble__inquilino", "periodo")
        .prefetch_related("detalles")
    )
    ya_enviados = set(
        HistorialNotificacion.objects.filter(
            aviso_cobro_id__in=[a.id for a in avisos],
            tipo=HistorialNotificacion.Tipo.AVISO_EMITIDO,
            estado=HistorialNotificacion.Estado.ENVIADO,
        ).values_list("aviso_cobro_id", flat=True)
    )
    adjuntar_pdf = True
    if avisos:
        politica = obtener_politica_cobranza(avisos[0].condominio)
        adjuntar_pdf = politica.adjuntar_pdf_aviso
    enviados = 0
    errores = 0
    for aviso in avisos:
        if aviso.id in ya_enviados:
            continue
        try:
            enviados += notificar_aviso_emitido(aviso, adjuntar_pdf=adjuntar_pdf)
        except Exception:
            errores += 1
            logger.exception("Error notificando aviso %s del periodo %s", aviso.id, periodo_id)
    return {"periodo_id": str(periodo_id), "enviados": enviados, "errores": errores}


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=30,
    retry_jitter=True,
    max_retries=3,
    soft_time_limit=60,
    time_limit=90,
    acks_late=True,
)
def notificar_pago_aprobado_task(self, pago_id: str) -> dict:
    pago = (
        Pago.objects.select_related("condominio", "inmueble__propietario", "inmueble__inquilino", "usuario_reporta")
        .prefetch_related("aplicaciones__aviso_cobro__periodo")
        .get(pk=pago_id)
    )
    enviados = notificar_pago_aprobado(pago)
    return {"pago_id": str(pago_id), "enviados": enviados}


@shared_task(
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=30,
    retry_jitter=True,
    max_retries=3,
    soft_time_limit=60,
    time_limit=90,
    acks_late=True,
)
def notificar_pago_rechazado_task(self, pago_id: str) -> dict:
    pago = Pago.objects.select_related(
        "condominio", "inmueble__propietario", "inmueble__inquilino", "usuario_reporta"
    ).get(pk=pago_id)
    enviados = notificar_pago_rechazado(pago)
    return {"pago_id": str(pago_id), "enviados": enviados}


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
def notificar_morosos_diario_task(self) -> dict:
    resumen = {"condominios": 0, "enviados": 0, "omitidos_antispam": 0, "errores": 0}
    for condo in Condominio.objects.filter(activo=True):
        r = ejecutar_cobranza_condominio(condo, forzar=False)
        resumen["condominios"] += 1
        resumen["enviados"] += r["enviados"]
        resumen["omitidos_antispam"] += r["omitidos_antispam"]
        resumen["errores"] += r["errores"]
    return resumen
