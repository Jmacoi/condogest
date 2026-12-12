from django.conf import settings
from django.db import models

from apps.core.models import NoDeleteModel, TenantModel, TimeStampedModel


class TasaCambio(NoDeleteModel, TimeStampedModel):
    class Moneda(models.TextChoices):
        USD = "USD"
        EUR = "EUR"

    fecha = models.DateField()
    moneda = models.CharField(max_length=3, choices=Moneda.choices)
    tasa_ves = models.DecimalField(max_digits=10, decimal_places=4)
    fuente = models.CharField(max_length=30, default="BCV")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["fecha", "moneda", "fuente"], name="uniq_tasa_fecha_moneda_fuente")
        ]


class Periodo(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        BORRADOR = "borrador"
        EMITIDO = "emitido"
        CERRADO = "cerrado"

    anio = models.PositiveSmallIntegerField()
    mes = models.PositiveSmallIntegerField()
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.BORRADOR)
    fecha_emision = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["condominio", "anio", "mes"], name="uniq_periodo_condominio")
        ]


class Gasto(NoDeleteModel, TenantModel):
    class Reparto(models.TextChoices):
        ALICUOTA = "alicuota"
        CUOTA_FIJA = "cuota_fija"
        INDIVIDUAL = "individual"

    periodo = models.ForeignKey(Periodo, on_delete=models.PROTECT, related_name="gastos")
    categoria = models.CharField(max_length=80)
    descripcion = models.TextField(blank=True)
    proveedor = models.CharField(max_length=150, blank=True)
    monto_base = models.DecimalField(max_digits=12, decimal_places=2)
    tipo_reparto = models.CharField(max_length=12, choices=Reparto.choices)
    inmueble = models.ForeignKey(
        "condominios.Inmueble", null=True, blank=True, on_delete=models.PROTECT, related_name="gastos"
    )
    grupo_objetivo = models.ForeignKey(
        "condominios.GrupoInmueble", null=True, blank=True, on_delete=models.PROTECT, related_name="gastos"
    )
    archivo_factura_url = models.URLField(max_length=1000, null=True, blank=True)
    anulado = models.BooleanField(default=False)


class AvisoCobro(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        PENDIENTE = "pendiente"
        PARCIAL = "parcial"
        PAGADO = "pagado"
        ANULADO = "anulado"

    inmueble = models.ForeignKey("condominios.Inmueble", on_delete=models.PROTECT, related_name="avisos")
    periodo = models.ForeignKey(Periodo, on_delete=models.PROTECT, related_name="avisos")
    numero_recibo = models.CharField(max_length=30)
    monto_total_base = models.DecimalField(max_digits=12, decimal_places=2)
    monto_pagado_base = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.PENDIENTE)
    fecha_vencimiento = models.DateField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["condominio", "numero_recibo"], name="uniq_recibo_condominio"),
            models.UniqueConstraint(fields=["inmueble", "periodo"], name="uniq_aviso_inmueble_periodo"),
        ]


class DetalleAvisoCobro(NoDeleteModel, TimeStampedModel):
    aviso_cobro = models.ForeignKey(AvisoCobro, on_delete=models.PROTECT, related_name="detalles")
    gasto = models.ForeignKey(Gasto, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    concepto = models.CharField(max_length=200)
    monto_correspondiente_base = models.DecimalField(max_digits=12, decimal_places=2)


class PreferenciaDashboard(TimeStampedModel):
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="preferencias_dashboard"
    )
    condominio = models.ForeignKey(
        "condominios.Condominio", on_delete=models.CASCADE, related_name="preferencias_dashboard"
    )
    layout_json = models.JSONField(default=list)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["usuario", "condominio"], name="uniq_pref_dashboard_usuario_condo"
            )
        ]
