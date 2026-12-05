import uuid

from django.conf import settings
from django.db import models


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
