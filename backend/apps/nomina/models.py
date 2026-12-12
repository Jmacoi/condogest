from django.conf import settings
from django.db import models
from django.utils import timezone

from apps.core.crypto import EncryptedCharField, EncryptedTextField
from apps.core.models import NoDeleteModel, TenantModel
from apps.pagos.models import Pago


class Empleado(TenantModel):
    class Cargo(models.TextChoices):
        CONSERJE = "conserje", "Conserje"
        VIGILANCIA = "vigilancia", "Vigilancia / Seguridad"
        MANTENIMIENTO = "mantenimiento", "Mantenimiento"
        JARDINERIA = "jardineria", "Jardinería"
        ADMINISTRACION = "administracion", "Administración"
        OTRO = "otro", "Otro"

    class FrecuenciaPago(models.TextChoices):
        MENSUAL = "mensual", "Mensual"
        QUINCENAL = "quincenal", "Quincenal"
        SEMANAL = "semanal", "Semanal"

    nombre_completo = models.CharField(max_length=150)
    documento_identidad = EncryptedCharField(blank=True, default="")
    cargo = models.CharField(max_length=20, choices=Cargo.choices, default=Cargo.CONSERJE)
    telefono = EncryptedCharField(blank=True, default="")
    datos_pago = EncryptedTextField(blank=True, default="")
    salario_mensual_base = models.DecimalField(max_digits=12, decimal_places=2)
    frecuencia_pago = models.CharField(
        max_length=15, choices=FrecuenciaPago.choices, default=FrecuenciaPago.QUINCENAL
    )
    fecha_ingreso = models.DateField(default=timezone.localdate)
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ["-activo", "nombre_completo"]

    def __str__(self):
        return f"{self.nombre_completo} ({self.get_cargo_display()})"


class PagoNomina(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        PAGADO = "pagado", "Pagado"
        ANULADO = "anulado", "Anulado"

    empleado = models.ForeignKey(Empleado, on_delete=models.PROTECT, related_name="pagos")
    fecha_pago = models.DateField(default=timezone.localdate)
    concepto = models.CharField(max_length=180)
    metodo = models.CharField(max_length=25, choices=Pago.Metodo.choices, default=Pago.Metodo.PAGO_MOVIL)
    moneda_original = models.CharField(max_length=3, choices=Pago.MonedaOriginal.choices, default=Pago.MonedaOriginal.VES)
    monto_original = models.DecimalField(max_digits=14, decimal_places=2)
    tasa_aplicada = models.DecimalField(max_digits=14, decimal_places=6)
    monto_equivalente_base = models.DecimalField(max_digits=12, decimal_places=2)
    referencia = models.CharField(max_length=80, blank=True, default="")
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.PAGADO)
    motivo_anulacion = models.TextField(blank=True, default="")
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="pagos_nomina_registrados"
    )
    gasto_asociado = models.ForeignKey(
        "finanzas.Gasto", null=True, blank=True, on_delete=models.PROTECT, related_name="pagos_nomina"
    )

    class Meta:
        ordering = ["-fecha_pago", "-creado_en"]

    def __str__(self):
        return f"Nómina {self.empleado.nombre_completo} - {self.concepto}"
