from django.conf import settings
from django.db import models

from apps.core.models import TenantModel, TimeStampedModel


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
