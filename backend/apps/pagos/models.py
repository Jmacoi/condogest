from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from apps.core.models import NoDeleteModel, TenantModel, TimeStampedModel


class Pago(NoDeleteModel, TenantModel):
    class Metodo(models.TextChoices):
        PAGO_MOVIL = "pago_movil"
        TRANSFERENCIA_VES = "transferencia_ves"
        ZELLE = "zelle"
        EFECTIVO_USD = "efectivo_usd"
        USDT = "usdt"
        EFECTIVO_EUR = "efectivo_eur"
        TRANSFERENCIA_EUR = "transferencia_eur"

    class MonedaOriginal(models.TextChoices):
        VES = "VES"
        USD = "USD"
        EUR = "EUR"

    class Estado(models.TextChoices):
        POR_VALIDAR = "por_validar"
        APROBADO = "aprobado"
        RECHAZADO = "rechazado"
        ANULADO = "anulado"

    inmueble = models.ForeignKey("condominios.Inmueble", on_delete=models.PROTECT, related_name="pagos")
    usuario_reporta = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    fecha_pago = models.DateField()
    metodo = models.CharField(max_length=20, choices=Metodo.choices)
    referencia = models.CharField(max_length=60, blank=True)
    moneda_original = models.CharField(max_length=3, choices=MonedaOriginal.choices)
    monto_original = models.DecimalField(max_digits=14, decimal_places=2)
    tasa_aplicada = models.DecimalField(max_digits=12, decimal_places=6)
    monto_equivalente_base = models.DecimalField(max_digits=12, decimal_places=2)
    comprobante_img_url = models.URLField(max_length=1000, null=True, blank=True)
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.POR_VALIDAR)
    validado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    motivo_rechazo = models.TextField(null=True, blank=True)
    motivo_anulacion = models.TextField(null=True, blank=True)
    idempotency_key = models.UUIDField(null=True, blank=True)
    lote_id = models.UUIDField(null=True, blank=True, db_index=True)
    deuda_inicial_aplicada_base = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )
    excedente_saldo_favor_base = models.DecimalField(
        max_digits=12, decimal_places=2, default=Decimal("0.00")
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "idempotency_key"],
                condition=Q(idempotency_key__isnull=False),
                name="uniq_pago_idempotency_condo",
            ),
            models.UniqueConstraint(
                fields=["condominio", "metodo", "referencia"],
                condition=Q(referencia__gt="")
                & Q(lote_id__isnull=True)
                & ~Q(estado__in=["rechazado", "anulado"]),
                name="uniq_pago_referencia_activa",
            ),
            models.UniqueConstraint(
                fields=["condominio", "lote_id", "inmueble"],
                condition=Q(lote_id__isnull=False) & ~Q(estado__in=["rechazado", "anulado"]),
                name="uniq_pago_lote_inmueble_activo",
            ),
        ]


class AplicacionPago(NoDeleteModel, TimeStampedModel):
    pago = models.ForeignKey(Pago, on_delete=models.PROTECT, related_name="aplicaciones")
    aviso_cobro = models.ForeignKey(
        "finanzas.AvisoCobro", on_delete=models.PROTECT, related_name="aplicaciones"
    )
    monto_aplicado_base = models.DecimalField(max_digits=12, decimal_places=2)
    fecha_aplicacion = models.DateTimeField(default=timezone.now)
