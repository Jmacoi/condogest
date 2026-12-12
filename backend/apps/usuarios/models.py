from django.contrib.auth.base_user import AbstractBaseUser, BaseUserManager
from django.contrib.auth.models import PermissionsMixin
from django.db import models

from apps.core.crypto import EncryptedCharField
from apps.core.models import TenantModel, TimeStampedModel, UUIDModel


class UsuarioManager(BaseUserManager):
    use_in_migrations = True

    def _create(self, email, password, **extra):
        if not email:
            raise ValueError("El email es obligatorio")
        user = self.model(email=self.normalize_email(email), **extra)
        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_user(self, email, password=None, **extra):
        extra.setdefault("is_staff", False)
        extra.setdefault("is_superuser", False)
        return self._create(email, password, **extra)

    def create_superuser(self, email, password=None, **extra):
        extra.setdefault("is_staff", True)
        extra.setdefault("is_superuser", True)
        return self._create(email, password, **extra)


class Usuario(UUIDModel, AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(unique=True)
    nombre_completo = models.CharField(max_length=150, blank=True)
    telefono = EncryptedCharField(blank=True, default="")
    email_verificado = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = []
    objects = UsuarioManager()

    def __str__(self):
        return self.email


class Rol(models.TextChoices):
    SUPERADMIN = "superadmin"
    ADMINISTRADOR = "administrador"
    JUNTA = "junta"
    PROPIETARIO = "propietario"
    INQUILINO = "inquilino"


class MiembroCondominio(TimeStampedModel):
    usuario = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="membresias")
    condominio = models.ForeignKey(
        "condominios.Condominio", on_delete=models.PROTECT, related_name="miembros"
    )
    rol = models.CharField(max_length=20, choices=Rol.choices)
    activo = models.BooleanField(default=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["usuario", "condominio"], name="uniq_usuario_condominio")
        ]


class SolicitudAccesoResidente(TenantModel):
    class RolSolicitado(models.TextChoices):
        PROPIETARIO = "propietario", "Propietario"
        INQUILINO = "inquilino", "Inquilino"

    class Estado(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente"
        APROBADA = "aprobada", "Aprobada"
        RECHAZADA = "rechazada", "Rechazada"

    usuario = models.ForeignKey(Usuario, on_delete=models.PROTECT, related_name="solicitudes_acceso")
    inmueble = models.ForeignKey(
        "condominios.Inmueble", on_delete=models.PROTECT, related_name="solicitudes_acceso"
    )
    rol_solicitado = models.CharField(
        max_length=20, choices=RolSolicitado.choices, default=RolSolicitado.PROPIETARIO
    )
    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.PENDIENTE)
    revisado_por = models.ForeignKey(
        Usuario, null=True, blank=True, on_delete=models.PROTECT, related_name="solicitudes_revisadas"
    )
    motivo_rechazo = models.CharField(max_length=255, blank=True, default="")
    revisado_en = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-creado_en"]

    def __str__(self):
        return f"{self.usuario.email} -> {self.inmueble} ({self.estado})"
