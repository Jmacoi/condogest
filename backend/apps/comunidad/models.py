from django.conf import settings
from django.db import models

from apps.core.models import TenantModel


class Sugerencia(TenantModel):
    class Categoria(models.TextChoices):
        SUGERENCIA = "sugerencia", "Sugerencia"
        QUEJA = "queja", "Queja / Reclamo"
        MANTENIMIENTO = "mantenimiento", "Reporte de Mantenimiento"
        SOLICITUD = "solicitud", "Solicitud Administrativa"

    class Estado(models.TextChoices):
        ABIERTA = "abierta", "Abierta"
        EN_REVISION = "en_revision", "En revisión"
        RESPONDIDA = "respondida", "Respondida"
        CERRADA = "cerrada", "Cerrada"

    autor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="sugerencias_enviadas",
    )
    inmueble = models.ForeignKey(
        "condominios.Inmueble",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="sugerencias",
    )
    categoria = models.CharField(
        max_length=20, choices=Categoria.choices, default=Categoria.SUGERENCIA
    )
    asunto = models.CharField(max_length=150)
    descripcion = models.TextField()
    estado = models.CharField(
        max_length=20, choices=Estado.choices, default=Estado.ABIERTA
    )
    respuesta_admin = models.TextField(blank=True, default="")
    respondido_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="sugerencias_respondidas",
    )
    respondido_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return f"[{self.categoria}] {self.asunto}"
