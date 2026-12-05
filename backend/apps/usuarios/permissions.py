import uuid

from rest_framework.permissions import BasePermission

from .models import MiembroCondominio


class IsCondominioMember(BasePermission):
    """Lee X-Condominio-ID y valida que el usuario sea miembro activo. Fija request.condominio y request.rol."""

    message = "No pertenece al condominio indicado."
    roles = None  # lista opcional de roles permitidos (subclases)

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        raw = request.headers.get("X-Condominio-ID")
        try:
            condominio_id = uuid.UUID(raw or "")
        except ValueError:
            return False
        miembro = (
            MiembroCondominio.objects.select_related("condominio")
            .filter(usuario=user, condominio_id=condominio_id, activo=True, condominio__activo=True)
            .first()
        )
        if miembro is None:
            return False
        if self.roles and miembro.rol not in self.roles:
            return False
        request.condominio = miembro.condominio
        request.rol = miembro.rol
        return True
