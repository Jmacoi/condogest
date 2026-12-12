from decimal import Decimal
import uuid

from django.conf import settings
from django.db import models

from apps.core.crypto import EncryptedCharField


class ProtectedDeleteError(Exception):
    """Se intentó un DELETE físico sobre un registro inmutable."""


class NoDeleteQuerySet(models.QuerySet):
    def delete(self):
        raise ProtectedDeleteError("DELETE físico prohibido. Use estados de anulación.")


class UUIDModel(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    class Meta:
        abstract = True


class TimeStampedModel(UUIDModel):
    creado_en = models.DateTimeField(auto_now_add=True)
    actualizado_en = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class NoDeleteModel(models.Model):
    """Registros financieros: nunca se borran físicamente."""

    objects = NoDeleteQuerySet.as_manager()

    class Meta:
        abstract = True

    def delete(self, *args, **kwargs):
        raise ProtectedDeleteError("DELETE físico prohibido. Use estados de anulación.")


class TenantModel(TimeStampedModel):
    """Base de toda tabla transaccional: lleva condominio_id obligatorio."""

    condominio = models.ForeignKey(
        "condominios.Condominio",
        on_delete=models.PROTECT,
        related_name="%(app_label)s_%(class)s_set",
    )

    class Meta:
        abstract = True


class AuditLog(NoDeleteModel, UUIDModel):
    condominio = models.ForeignKey(
        "condominios.Condominio", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    tabla_afectada = models.CharField(max_length=100)
    registro_id = models.UUIDField()
    accion = models.CharField(max_length=50)
    datos_anteriores = models.JSONField(null=True, blank=True)
    datos_nuevos = models.JSONField(null=True, blank=True)
    fecha_hora = models.DateTimeField(auto_now_add=True)

    class Meta:
        indexes = [models.Index(fields=["tabla_afectada", "registro_id"])]


class PoliticaCobranza(TimeStampedModel):
    condominio = models.OneToOneField(
        "condominios.Condominio", on_delete=models.CASCADE, related_name="politica_cobranza"
    )
    activo = models.BooleanField(default=True)
    dias_previos_recordatorio = models.PositiveSmallIntegerField(default=3)
    dias_gracia_morosidad = models.PositiveSmallIntegerField(default=5)
    frecuencia_recordatorio_dias = models.PositiveSmallIntegerField(default=7)
    adjuntar_pdf_aviso = models.BooleanField(default=True)
    mensaje_personalizado = models.TextField(blank=True, default="")
    tasa_mora_mensual_pct = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    descuento_pronto_pago_pct = models.DecimalField(max_digits=5, decimal_places=2, default=Decimal("0.00"))
    dias_pronto_pago = models.PositiveSmallIntegerField(default=0)


class HistorialNotificacion(NoDeleteModel, TenantModel):
    class Tipo(models.TextChoices):
        AVISO_EMITIDO = "aviso_emitido", "Aviso Emitido"
        RECORDATORIO_PREVIO = "recordatorio_previo", "Recordatorio Previo"
        MOROSIDAD = "morosidad", "Notificación de Morosidad"
        PAGO_APROBADO = "pago_aprobado", "Pago Aprobado"
        PAGO_RECHAZADO = "pago_rechazado", "Pago Rechazado"

    class Estado(models.TextChoices):
        ENVIADO = "enviado", "Enviado"
        FALLIDO = "fallido", "Fallido"

    inmueble = models.ForeignKey(
        "condominios.Inmueble", null=True, blank=True, on_delete=models.PROTECT, related_name="notificaciones"
    )
    aviso_cobro = models.ForeignKey(
        "finanzas.AvisoCobro", null=True, blank=True, on_delete=models.PROTECT, related_name="notificaciones"
    )
    tipo = models.CharField(max_length=25, choices=Tipo.choices)
    destinatario_email = models.EmailField()
    adjunto_pdf = models.BooleanField(default=False)
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.ENVIADO)
    detalle_error = models.TextField(blank=True, default="")

    class Meta:
        ordering = ["-creado_en"]
        indexes = [models.Index(fields=["condominio", "inmueble", "tipo", "creado_en"])]


class ConfiguracionCorreo(TimeStampedModel):
    class Proveedor(models.TextChoices):
        SISTEMA = "sistema", "Correo del Sistema (Resend / Global)"
        RESEND = "resend", "Resend API propio"
        SMTP = "smtp", "Servidor SMTP propio"

    condominio = models.OneToOneField(
        "condominios.Condominio", on_delete=models.CASCADE, related_name="configuracion_correo"
    )
    proveedor = models.CharField(
        max_length=15, choices=Proveedor.choices, default=Proveedor.SISTEMA
    )
    nombre_remitente = models.CharField(max_length=120, blank=True, default="")
    correo_respuesta = models.EmailField(blank=True, default="")
    remitente_personalizado = models.CharField(max_length=160, blank=True, default="")
    api_key_cifrada = EncryptedCharField(blank=True, default="")
    smtp_host = models.CharField(max_length=150, blank=True, default="")
    smtp_port = models.PositiveSmallIntegerField(default=587)
    smtp_user = models.CharField(max_length=150, blank=True, default="")
    smtp_password_cifrada = EncryptedCharField(blank=True, default="")
    smtp_use_tls = models.BooleanField(default=True)
    enviar_aviso_al_emitir = models.BooleanField(default=True)
    enviar_recibo_al_aprobar = models.BooleanField(default=True)
    notificar_pago_rechazado = models.BooleanField(default=True)
    adjuntar_pdf = models.BooleanField(default=True)

    def __str__(self):
        return f"Correo {self.condominio} ({self.proveedor})"
