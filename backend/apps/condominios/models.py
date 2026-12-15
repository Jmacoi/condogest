from decimal import Decimal
import re
import secrets

from django.conf import settings
from django.db import models
from django.db.models import Q

from apps.core.crypto import EncryptedCharField, EncryptedTextField
from apps.core.models import NoDeleteModel, TenantModel, TimeStampedModel

_INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generar_codigo_invitacion(nombre: str = "") -> str:
    limpio = re.sub(r"[^A-Za-z0-9]", "", (nombre or "").upper())
    prefijo = (limpio[:4] or "COND").ljust(4, "X")
    sufijo = "".join(secrets.choice(_INVITE_ALPHABET) for _ in range(8))
    return f"{prefijo}-{sufijo}"


class Moneda(models.TextChoices):
    USD = "USD"
    EUR = "EUR"


class Condominio(TimeStampedModel):
    class Metodo(models.TextChoices):
        ALICUOTA = "alicuota"
        CUOTA_FIJA = "cuota_fija"
        MIXTO = "mixto"

    class TipoPropiedad(models.TextChoices):
        EDIFICIO = "edificio", "Edificio"
        CENTRO_COMERCIAL = "centro_comercial", "Centro Comercial"
        URBANIZACION = "urbanizacion", "Urbanización"
        TORRE = "torre", "Torre"
        CONDOMINIO = "condominio", "Condominio"
        MIXTO = "mixto", "Mixto"

    nombre = models.CharField(max_length=150)
    tipo_propiedad = models.CharField(
        max_length=20, choices=TipoPropiedad.choices, default=TipoPropiedad.CONDOMINIO
    )
    rif = models.CharField(max_length=20, unique=True)
    direccion = models.TextField(blank=True)
    moneda_base = models.CharField(max_length=3, choices=Moneda.choices, default=Moneda.USD)
    metodo_calculo = models.CharField(max_length=12, choices=Metodo.choices, default=Metodo.ALICUOTA)
    porcentaje_fondo_reserva = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    dia_vencimiento = models.PositiveSmallIntegerField(default=5)
    activo = models.BooleanField(default=True)
    es_demo = models.BooleanField(default=False)
    codigo_invitacion = models.CharField(max_length=24, unique=True, blank=True)
    registro_residentes_activo = models.BooleanField(default=True)

    def save(self, *args, **kwargs):
        if not self.codigo_invitacion:
            for _ in range(20):
                candidato = generar_codigo_invitacion(self.nombre)
                if not Condominio.objects.filter(codigo_invitacion=candidato).exclude(pk=self.pk).exists():
                    self.codigo_invitacion = candidato
                    break
        super().save(*args, **kwargs)

    def __str__(self):
        return self.nombre


class GrupoInmueble(TenantModel):
    class Tipo(models.TextChoices):
        EDIFICIO = "edificio", "Edificio"
        TORRE = "torre", "Torre"
        PISO = "piso", "Piso"
        ZONA = "zona", "Zona / Sector"
        MANZANA = "manzana", "Manzana"
        OTRO = "otro", "Otro"

    nombre = models.CharField(max_length=80)
    tipo = models.CharField(max_length=15, choices=Tipo.choices, default=Tipo.TORRE)
    padre = models.ForeignKey(
        "self", null=True, blank=True, on_delete=models.PROTECT, related_name="subgrupos"
    )
    orden = models.PositiveSmallIntegerField(default=0)

    class Meta:
        ordering = ["orden", "nombre"]
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "padre", "nombre"], name="uniq_grupo_condominio_padre_nombre"
            ),
            models.UniqueConstraint(
                fields=["condominio", "nombre"],
                condition=Q(padre__isnull=True),
                name="uniq_grupo_raiz_condominio_nombre",
            ),
        ]

    @property
    def ruta_completa(self) -> str:
        partes = [self.nombre]
        actual = self.padre
        vistos = {self.id}
        while actual is not None and actual.id not in vistos:
            vistos.add(actual.id)
            partes.append(actual.nombre)
            actual = actual.padre
        return " / ".join(reversed(partes))

    def __str__(self):
        return self.ruta_completa


class Inmueble(TenantModel):
    class TipoUnidad(models.TextChoices):
        APARTAMENTO = "apartamento", "Apartamento"
        CASA = "casa", "Casa"
        LOCAL_COMERCIAL = "local_comercial", "Local Comercial"
        OFICINA = "oficina", "Oficina"
        TOWNHOUSE = "townhouse", "Townhouse"
        ESTACIONAMIENTO = "estacionamiento", "Estacionamiento"
        DEPOSITO = "deposito", "Depósito"

    class EstadoOcupacion(models.TextChoices):
        OCUPADO = "ocupado", "Ocupado"
        ALQUILADO = "alquilado", "Alquilado"
        SIN_INQUILINO = "sin_inquilino", "Sin inquilino"

    torre_o_zona = models.CharField(max_length=50, blank=True)
    identificador = models.CharField(max_length=50)
    tipo_unidad = models.CharField(
        max_length=20, choices=TipoUnidad.choices, default=TipoUnidad.APARTAMENTO
    )
    estado_ocupacion = models.CharField(
        max_length=20, choices=EstadoOcupacion.choices, default=EstadoOcupacion.OCUPADO
    )
    grupo = models.ForeignKey(
        GrupoInmueble, null=True, blank=True, on_delete=models.PROTECT, related_name="inmuebles"
    )
    piso_o_nivel = models.CharField(max_length=30, blank=True, default="")
    alicuota = models.DecimalField(max_digits=8, decimal_places=5)
    propietario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="inmuebles_propios",
    )
    inquilino = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT,
        related_name="inmuebles_alquilados",
    )
    saldo_a_favor_base = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    deuda_inicial_base = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    moroso_manual = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["condominio", "torre_o_zona", "identificador"], name="uniq_inmueble_condominio"
            )
        ]

    def __str__(self):
        return f"{self.torre_o_zona} {self.identificador}".strip()


class CuentaBancariaCondominio(TenantModel):
    class TipoCuenta(models.TextChoices):
        PAGO_MOVIL = "pago_movil", "Pago Móvil"
        TRANSFERENCIA_VES = "transferencia_ves", "Transferencia Bancaria (Bs.)"
        ZELLE = "zelle", "Zelle (USD)"
        USDT = "usdt", "USDT (Cripto)"
        TRANSFERENCIA_EUR = "transferencia_eur", "Transferencia (EUR)"
        EFECTIVO_USD = "efectivo_usd", "Caja Chica / Efectivo (USD)"
        EFECTIVO_EUR = "efectivo_eur", "Caja Chica / Efectivo (EUR)"
        EFECTIVO_VES = "efectivo_ves", "Caja Chica / Efectivo (Bs.)"

    banco_o_plataforma = models.CharField(max_length=80)
    tipo = models.CharField(max_length=25, choices=TipoCuenta.choices)
    titular = models.CharField(max_length=120)
    titular_documento = EncryptedCharField(blank=True, default="")
    numero_o_dato = EncryptedCharField()
    nota_interna = EncryptedTextField(blank=True, default="")
    activa = models.BooleanField(default=True)

    class Meta:
        ordering = ["-activa", "banco_o_plataforma"]

    def __str__(self):
        return f"{self.banco_o_plataforma} ({self.get_tipo_display()})"


class HistorialTitularidad(NoDeleteModel, TenantModel):
    """Trazabilidad legal de cambios de propietario/inquilino en un inmueble con saldo de corte."""

    class TipoRol(models.TextChoices):
        PROPIETARIO = "propietario", "Propietario"
        INQUILINO = "inquilino", "Inquilino"

    inmueble = models.ForeignKey(Inmueble, on_delete=models.PROTECT, related_name="historial_titularidad")
    tipo_rol = models.CharField(max_length=15, choices=TipoRol.choices, default=TipoRol.PROPIETARIO)
    usuario_anterior = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
    )
    usuario_nuevo = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        null=True,
        blank=True,
        on_delete=models.PROTECT,
        related_name="+",
    )
    deuda_corte_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    saldo_a_favor_corte_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    motivo = models.CharField(max_length=255, blank=True, default="")
    registrado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-creado_en"]
        indexes = [models.Index(fields=["condominio", "inmueble", "-creado_en"])]
