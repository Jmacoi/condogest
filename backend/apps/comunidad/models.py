from datetime import time
from decimal import Decimal

from django.conf import settings
from django.db import models

from apps.core.models import NoDeleteModel, TenantModel, TimeStampedModel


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


class ReunionCondominio(TenantModel):
    class Tipo(models.TextChoices):
        ORDINARIA = "ordinaria", "Asamblea Ordinaria"
        EXTRAORDINARIA = "extraordinaria", "Asamblea Extraordinaria"
        JUNTA = "junta", "Reunión de Junta"

    class Estado(models.TextChoices):
        PROGRAMADA = "programada", "Programada"
        REALIZADA = "realizada", "Realizada"
        CANCELADA = "cancelada", "Cancelada"

    titulo = models.CharField(max_length=160)
    tipo = models.CharField(max_length=20, choices=Tipo.choices, default=Tipo.ORDINARIA)
    fecha_hora = models.DateTimeField()
    lugar_o_enlace = models.CharField(max_length=250)
    orden_del_dia = models.TextField(blank=True, default="")
    estado = models.CharField(max_length=20, choices=Estado.choices, default=Estado.PROGRAMADA)
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="reuniones_creadas",
    )
    notificada_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-fecha_hora"]

    def __str__(self):
        return f"{self.titulo} ({self.fecha_hora:%Y-%m-%d})"


class ConfirmacionAsistencia(TimeStampedModel):
    class Estado(models.TextChoices):
        ASISTIRA = "asistira", "Asistiré"
        NO_ASISTIRA = "no_asistira", "No asistiré"

    reunion = models.ForeignKey(
        ReunionCondominio, on_delete=models.CASCADE, related_name="confirmaciones"
    )
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="confirmaciones_reuniones",
    )
    estado = models.CharField(max_length=20, choices=Estado.choices)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["reunion", "usuario"], name="uniq_confirmacion_reunion_usuario"
            )
        ]


class TicketMantenimiento(TenantModel):
    class Prioridad(models.TextChoices):
        BAJA = "baja", "Baja"
        MEDIA = "media", "Media"
        ALTA = "alta", "Alta"
        URGENTE = "urgente", "Urgente"

    class Estado(models.TextChoices):
        ABIERTO = "abierto", "Abierto"
        EN_PROCESO = "en_proceso", "En proceso"
        RESUELTO = "resuelto", "Resuelto"
        CERRADO = "cerrado", "Cerrado"

    inmueble = models.ForeignKey(
        "condominios.Inmueble",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="tickets_mantenimiento",
    )
    reportado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="tickets_reportados",
    )
    titulo = models.CharField(max_length=150)
    descripcion = models.TextField()
    ubicacion = models.CharField(max_length=120, blank=True, default="")
    prioridad = models.CharField(max_length=12, choices=Prioridad.choices, default=Prioridad.MEDIA)
    estado = models.CharField(max_length=16, choices=Estado.choices, default=Estado.ABIERTO)
    foto_url = models.URLField(max_length=1000, null=True, blank=True)
    costo_estimado_base = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    proveedor = models.ForeignKey(
        "finanzas.Proveedor",
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name="tickets_mantenimiento",
    )
    respuesta_admin = models.TextField(blank=True, default="")
    resuelto_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado_en"]
        indexes = [models.Index(fields=["condominio", "estado", "prioridad"])]

    def __str__(self):
        return f"[{self.estado}] {self.titulo}"


class DocumentoCondominio(TenantModel):
    class Categoria(models.TextChoices):
        ACTA_ASAMBLEA = "acta_asamblea", "Acta de Asamblea"
        REGLAMENTO = "reglamento", "Reglamento"
        PRESUPUESTO = "presupuesto", "Presupuesto"
        COMUNICADO = "comunicado", "Comunicado Oficial"
        OTRO = "otro", "Otro Documento"

    titulo = models.CharField(max_length=160)
    categoria = models.CharField(max_length=20, choices=Categoria.choices, default=Categoria.COMUNICADO)
    descripcion = models.TextField(blank=True, default="")
    archivo_url = models.URLField(max_length=1000)
    publicado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="documentos_publicados",
    )
    notificar_residentes = models.BooleanField(default=False)

    class Meta:
        ordering = ["-creado_en"]
        indexes = [models.Index(fields=["condominio", "categoria"])]

    def __str__(self):
        return f"[{self.categoria}] {self.titulo}"


class AreaComun(TenantModel):
    nombre = models.CharField(max_length=120)
    descripcion = models.TextField(blank=True, default="")
    capacidad = models.PositiveSmallIntegerField(default=20)
    requiere_solvencia = models.BooleanField(default=True)
    costo_reserva_base = models.DecimalField(max_digits=12, decimal_places=2, default=Decimal("0.00"))
    horario_inicio = models.TimeField(default=time(8, 0))
    horario_fin = models.TimeField(default=time(22, 0))
    activa = models.BooleanField(default=True)

    class Meta:
        ordering = ["-activa", "nombre"]
        indexes = [models.Index(fields=["condominio", "activa"])]

    def __str__(self):
        return self.nombre


class ReservaAreaComun(TenantModel):
    class Estado(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        APROBADA = "aprobada", "Aprobada"
        RECHAZADA = "rechazada", "Rechazada"
        CANCELADA = "cancelada", "Cancelada"

    area = models.ForeignKey(AreaComun, on_delete=models.PROTECT, related_name="reservas")
    inmueble = models.ForeignKey(
        "condominios.Inmueble", on_delete=models.PROTECT, related_name="reservas_areas"
    )
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="reservas_areas"
    )
    fecha = models.DateField()
    hora_inicio = models.TimeField()
    hora_fin = models.TimeField()
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.PENDIENTE)
    nota = models.CharField(max_length=255, blank=True, default="")
    motivo_rechazo = models.CharField(max_length=255, blank=True, default="")
    revisado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        ordering = ["-fecha", "hora_inicio"]
        indexes = [models.Index(fields=["condominio", "area", "fecha", "estado"])]


class VotacionCondominio(TenantModel):
    class ModoConteo(models.TextChoices):
        POR_UNIDAD = "por_unidad", "Por unidad (1 inmueble = 1 voto)"
        POR_ALICUOTA = "por_alicuota", "Ponderado por alícuota (%)"

    class Estado(models.TextChoices):
        ABIERTA = "abierta", "Abierta"
        CERRADA = "cerrada", "Cerrada"

    titulo = models.CharField(max_length=160)
    descripcion = models.TextField(blank=True, default="")
    reunion = models.ForeignKey(
        ReunionCondominio, null=True, blank=True, on_delete=models.SET_NULL, related_name="votaciones"
    )
    modo_conteo = models.CharField(max_length=16, choices=ModoConteo.choices, default=ModoConteo.POR_UNIDAD)
    opciones = models.JSONField(default=list)
    fecha_cierre = models.DateTimeField()
    estado = models.CharField(max_length=12, choices=Estado.choices, default=Estado.ABIERTA)
    creado_por = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")

    class Meta:
        ordering = ["-creado_en"]
        indexes = [models.Index(fields=["condominio", "estado"])]

    def __str__(self):
        return self.titulo


class VotoResidente(NoDeleteModel, TenantModel):
    votacion = models.ForeignKey(VotacionCondominio, on_delete=models.PROTECT, related_name="votos")
    inmueble = models.ForeignKey("condominios.Inmueble", on_delete=models.PROTECT, related_name="votos")
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="votos_emitidos"
    )
    opcion = models.CharField(max_length=160)
    alicuota_snapshot = models.DecimalField(max_digits=8, decimal_places=5)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["votacion", "inmueble"], name="uniq_voto_votacion_inmueble")
        ]
