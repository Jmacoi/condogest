from django.conf import settings
from django.db import models

from apps.core.models import TenantModel, TimeStampedModel


class Moneda(models.TextChoices):
    USD = "USD"
    EUR = "EUR"


class Condominio(TimeStampedModel):
    class Metodo(models.TextChoices):
        ALICUOTA = "alicuota"
        CUOTA_FIJA = "cuota_fija"
        MIXTO = "mixto"

    nombre = models.CharField(max_length=150)
    rif = models.CharField(max_length=20, unique=True)
    direccion = models.TextField(blank=True)
    moneda_base = models.CharField(max_length=3, choices=Moneda.choices, default=Moneda.USD)
    metodo_calculo = models.CharField(max_length=12, choices=Metodo.choices, default=Metodo.ALICUOTA)
    porcentaje_fondo_reserva = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    dia_vencimiento = models.PositiveSmallIntegerField(default=5)
    activo = models.BooleanField(default=True)

    def __str__(self):
        return self.nombre


class Inmueble(TenantModel):
    torre_o_zona = models.CharField(max_length=50, blank=True)
    identificador = models.CharField(max_length=50)
    alicuota = models.DecimalField(max_digits=8, decimal_places=5)
    propietario = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="inmuebles_propios"
    )
    inquilino = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
        related_name="inmuebles_alquilados",
    )
    saldo_a_favor_base = models.DecimalField(max_digits=12, decimal_places=2, default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "torre_o_zona", "identificador"], name="uniq_inmueble_condominio"
            )
        ]

    def __str__(self):
        return f"{self.torre_o_zona} {self.identificador}".strip()
