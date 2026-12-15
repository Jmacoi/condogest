from decimal import Decimal
from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.crypto import EncryptedCharField, EncryptedTextField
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

    class TipoCuota(models.TextChoices):
        ORDINARIA = "ordinaria", "Cuota Ordinaria"
        EXTRAORDINARIA = "extraordinaria", "Cuota Extraordinaria"

    anio = models.PositiveSmallIntegerField()
    mes = models.PositiveSmallIntegerField()
    tipo_cuota = models.CharField(max_length=16, choices=TipoCuota.choices, default=TipoCuota.ORDINARIA)
    titulo = models.CharField(max_length=120, blank=True, default="")
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.BORRADOR)
    fecha_emision = models.DateField(null=True, blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "anio", "mes"],
                condition=Q(tipo_cuota="ordinaria"),
                name="uniq_periodo_ordinario_condominio",
            )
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
    tipo_cuota = models.CharField(
        max_length=16, choices=Periodo.TipoCuota.choices, default=Periodo.TipoCuota.ORDINARIA
    )
    numero_recibo = models.CharField(max_length=30)
    monto_total_base = models.DecimalField(max_digits=12, decimal_places=2)
    monto_pagado_base = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    monto_recargo_mora_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    monto_descuento_pronto_pago_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    mora_aplicada_en = models.DateField(null=True, blank=True)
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


class MovimientoCuenta(NoDeleteModel, TenantModel):
    class Tipo(models.TextChoices):
        INGRESO = "ingreso", "Ingreso"
        EGRESO = "egreso", "Egreso"
        TRANSFERENCIA_ENTRADA = "transferencia_entrada", "Transferencia (Entrada)"
        TRANSFERENCIA_SALIDA = "transferencia_salida", "Transferencia (Salida)"
        AJUSTE = "ajuste", "Ajuste"

    class MonedaOriginal(models.TextChoices):
        VES = "VES", "VES"
        USD = "USD", "USD"
        EUR = "EUR", "EUR"

    class Estado(models.TextChoices):
        ACTIVO = "activo", "Activo"
        ANULADO = "anulado", "Anulado"

    cuenta = models.ForeignKey(
        "condominios.CuentaBancariaCondominio",
        on_delete=models.PROTECT,
        related_name="movimientos",
    )
    tipo = models.CharField(max_length=25, choices=Tipo.choices)
    moneda_original = models.CharField(max_length=3, choices=MonedaOriginal.choices)
    monto_original = models.DecimalField(max_digits=14, decimal_places=2)
    tasa_aplicada = models.DecimalField(max_digits=12, decimal_places=6, default=Decimal("1.000000"))
    monto_equivalente_base = models.DecimalField(max_digits=12, decimal_places=2)
    fecha = models.DateField()
    concepto = models.CharField(max_length=255)
    referencia = models.CharField(max_length=80, blank=True, default="")
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.ACTIVO)
    motivo_anulacion = models.CharField(max_length=255, blank=True, default="")
    pago = models.ForeignKey(
        "pagos.Pago", null=True, blank=True, on_delete=models.PROTECT, related_name="movimientos_cuenta"
    )
    gasto = models.ForeignKey(
        Gasto, null=True, blank=True, on_delete=models.PROTECT, related_name="movimientos_cuenta"
    )
    pago_nomina = models.ForeignKey(
        "nomina.PagoNomina", null=True, blank=True, on_delete=models.PROTECT, related_name="movimientos_cuenta"
    )
    movimiento_par = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    registrado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-fecha", "-creado_en"]
        indexes = [
            models.Index(fields=["condominio", "cuenta", "estado", "fecha"]),
        ]


class MovimientoFondoReserva(NoDeleteModel, TenantModel):
    class Tipo(models.TextChoices):
        APORTE = "aporte", "Aporte"
        RETIRO = "retiro", "Retiro"

    class Estado(models.TextChoices):
        ACTIVO = "activo", "Activo"
        ANULADO = "anulado", "Anulado"

    tipo = models.CharField(max_length=12, choices=Tipo.choices)
    monto_base = models.DecimalField(max_digits=12, decimal_places=2)
    fecha = models.DateField()
    concepto = models.CharField(max_length=255)
    comprobante_url = models.URLField(max_length=1000, null=True, blank=True)
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.ACTIVO)
    motivo_anulacion = models.CharField(max_length=255, blank=True, default="")
    cuenta = models.ForeignKey(
        "condominios.CuentaBancariaCondominio",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="movimientos_fondo_reserva",
    )
    pago = models.ForeignKey(
        "pagos.Pago",
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="movimientos_fondo_reserva",
    )
    registrado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-fecha", "-creado_en"]
        indexes = [
            models.Index(fields=["condominio", "estado", "fecha"]),
        ]


class Proveedor(TenantModel):
    nombre = models.CharField(max_length=150)
    rif_o_documento = EncryptedCharField(blank=True, default="")
    categoria = models.CharField(max_length=80, blank=True, default="")
    telefono = EncryptedCharField(blank=True, default="")
    email = models.EmailField(blank=True, default="")
    datos_pago = EncryptedTextField(blank=True, default="")
    activo = models.BooleanField(default=True)

    class Meta:
        ordering = ["-activo", "nombre"]
        indexes = [models.Index(fields=["condominio", "activo"])]

    def __str__(self):
        return self.nombre


class FacturaProveedor(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        PAGADA = "pagada", "Pagada"
        ANULADA = "anulada", "Anulada"

    proveedor = models.ForeignKey(Proveedor, on_delete=models.PROTECT, related_name="facturas")
    numero_factura = models.CharField(max_length=60)
    fecha_emision = models.DateField()
    fecha_vencimiento = models.DateField()
    concepto = models.CharField(max_length=255)
    moneda_original = models.CharField(
        max_length=3, choices=MovimientoCuenta.MonedaOriginal.choices, default=MovimientoCuenta.MonedaOriginal.USD
    )
    monto_original = models.DecimalField(max_digits=14, decimal_places=2)
    tasa_aplicada = models.DecimalField(max_digits=12, decimal_places=6, default=Decimal("1.000000"))
    monto_equivalente_base = models.DecimalField(max_digits=12, decimal_places=2)
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.PENDIENTE)
    fecha_pago = models.DateField(null=True, blank=True)
    referencia_pago = models.CharField(max_length=80, blank=True, default="")
    motivo_anulacion = models.CharField(max_length=255, blank=True, default="")
    archivo_factura_url = models.URLField(max_length=1000, null=True, blank=True)
    gasto = models.ForeignKey(
        Gasto, null=True, blank=True, on_delete=models.PROTECT, related_name="facturas_proveedor"
    )
    movimiento_cuenta = models.ForeignKey(
        MovimientoCuenta, null=True, blank=True, on_delete=models.PROTECT, related_name="facturas_proveedor"
    )
    registrado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["estado", "fecha_vencimiento", "-creado_en"]
        indexes = [
            models.Index(fields=["condominio", "estado", "fecha_vencimiento"]),
        ]


class ConvenioPago(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        ACTIVO = "activo", "Activo"
        CUMPLIDO = "cumplido", "Cumplido"
        INCUMPLIDO = "incumplido", "Incumplido"
        CANCELADO = "cancelado", "Cancelado"

    inmueble = models.ForeignKey("condominios.Inmueble", on_delete=models.PROTECT, related_name="convenios")
    deuda_acordada_base = models.DecimalField(max_digits=12, decimal_places=2)
    monto_inicial_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    num_cuotas = models.PositiveSmallIntegerField()
    frecuencia_dias = models.PositiveSmallIntegerField(default=30)
    fecha_inicio = models.DateField()
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.ACTIVO)
    observaciones = models.TextField(blank=True, default="")
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-creado_en"]
        indexes = [
            models.Index(fields=["condominio", "estado"]),
            models.Index(fields=["inmueble", "estado"]),
        ]


class CuotaConvenio(NoDeleteModel, TenantModel):
    class Estado(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        PARCIAL = "parcial", "Parcial"
        PAGADA = "pagada", "Pagada"

    convenio = models.ForeignKey(ConvenioPago, on_delete=models.PROTECT, related_name="cuotas")
    numero = models.PositiveSmallIntegerField()
    fecha_vencimiento = models.DateField()
    monto_base = models.DecimalField(max_digits=12, decimal_places=2)
    monto_pagado_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.PENDIENTE)
    fecha_pago = models.DateField(null=True, blank=True)

    class Meta:
        ordering = ["numero"]
        constraints = [
            models.UniqueConstraint(fields=["convenio", "numero"], name="uniq_cuota_convenio_numero"),
        ]


class PresupuestoAnual(NoDeleteModel, TenantModel):
    anio = models.PositiveSmallIntegerField()
    categoria = models.CharField(max_length=80)
    monto_presupuestado_base = models.DecimalField(max_digits=12, decimal_places=2)
    notas = models.CharField(max_length=255, blank=True, default="")
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-anio", "categoria"]
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "anio", "categoria"],
                name="uniq_presupuesto_condo_anio_cat",
            ),
        ]
