from django.db import models
from django.utils import timezone

from apps.core.models import TimeStampedModel


class PlanSuscripcion(TimeStampedModel):
    codigo = models.CharField(max_length=30, unique=True)
    nombre = models.CharField(max_length=80)
    descripcion = models.TextField(blank=True, default="")
    max_inmuebles = models.PositiveIntegerField(
        help_text="0 significa ilimitado."
    )
    precio_mensual_base = models.DecimalField(max_digits=10, decimal_places=2)
    permite_notificacion_morosos = models.BooleanField(default=False)
    permite_estadisticas_avanzadas = models.BooleanField(default=False)
    permite_categorias_jerarquicas = models.BooleanField(default=False)
    activo = models.BooleanField(default=True)
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["orden", "precio_mensual_base"]

    def __str__(self):
        return f"{self.nombre} ({'Ilimitado' if self.max_inmuebles == 0 else f'hasta {self.max_inmuebles}'})"


class SuscripcionCondominio(TimeStampedModel):
    class Estado(models.TextChoices):
        PRUEBA = "prueba", "Prueba"
        ACTIVA = "activa", "Activa"
        VENCIDA = "vencida", "Vencida"
        SUSPENDIDA = "suspendida", "Suspendida"

    condominio = models.OneToOneField(
        "condominios.Condominio", on_delete=models.CASCADE, related_name="suscripcion"
    )
    plan = models.ForeignKey(PlanSuscripcion, on_delete=models.PROTECT, related_name="suscripciones")
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.ACTIVA)
    fecha_inicio = models.DateField(default=timezone.localdate)
    fecha_fin = models.DateField(null=True, blank=True)
    max_inmuebles_override = models.PositiveIntegerField(null=True, blank=True)

    def __str__(self):
        return f"{self.condominio} -> {self.plan.codigo} ({self.estado})"
