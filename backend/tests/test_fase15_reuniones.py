from datetime import timedelta

import pytest
from django.core import mail
from django.utils import timezone
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Moneda
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_reuniones_convocatoria_correo_y_confirmacion():
    mail.outbox.clear()
    admin = Usuario.objects.create_user(email="reu_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    vecino1 = Usuario.objects.create_user(email="reu_v1@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Vecino 1")
    vecino2 = Usuario.objects.create_user(email="reu_v2@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Vecino 2")
    ajeno = Usuario.objects.create_user(email="reu_ajeno@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Ajeno")

    condo1 = Condominio.objects.create(nombre="Condo Asamblea", rif="J-92000001-1", moneda_base=Moneda.USD)
    condo2 = Condominio.objects.create(nombre="Otro Condo", rif="J-92000001-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo1, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino1, condominio=condo1, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=vecino2, condominio=condo1, rol=Rol.INQUILINO, activo=True)
    MiembroCondominio.objects.create(usuario=ajeno, condominio=condo2, rol=Rol.PROPIETARIO, activo=True)

    fecha_futura = (timezone.now() + timedelta(days=5)).isoformat()
    client = APIClient()

    # Residente NO puede crear reuniones -> 403
    client.force_authenticate(user=vecino1)
    r_forb = client.post(
        "/api/reuniones/",
        {"titulo": "Intento", "fecha_hora": fecha_futura, "lugar_o_enlace": "Salón"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo1.id),
    )
    assert r_forb.status_code == 403

    # Admin crea reunión y notifica inmediatamente
    client.force_authenticate(user=admin)
    r_create = client.post(
        "/api/reuniones/",
        {
            "titulo": "Asamblea General de Propietarios",
            "tipo": "ordinaria",
            "fecha_hora": fecha_futura,
            "lugar_o_enlace": "Salón de Fiestas PB",
            "orden_del_dia": "1. Presupuesto 2027\n2. Pintura de fachada",
            "notificar_ahora": True,
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo1.id),
    )
    assert r_create.status_code == 201, r_create.data
    reunion_id = r_create.data["id"]
    assert r_create.data["notificada_en"] is not None

    # Correo enviado individualmente solo a los miembros de condo1 (sin exponer correos entre vecinos ni a condo2)
    assert len(mail.outbox) == 3
    assert all(len(m.to) == 1 for m in mail.outbox)
    destinatarios = {m.to[0] for m in mail.outbox}
    assert {"reu_admin@ejemplo.ve", "reu_v1@ejemplo.ve", "reu_v2@ejemplo.ve"} == destinatarios
    assert "reu_ajeno@ejemplo.ve" not in destinatarios

    # Vecino 1 confirma asistencia y luego cambia a no_asistira (idempotente)
    client.force_authenticate(user=vecino1)
    r_conf1 = client.post(
        f"/api/reuniones/{reunion_id}/confirmar/",
        {"estado": "asistira"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo1.id),
    )
    assert r_conf1.status_code == 200
    assert r_conf1.data["total_asistira"] == 1
    assert r_conf1.data["mi_confirmacion"] == "asistira"

    r_conf2 = client.post(
        f"/api/reuniones/{reunion_id}/confirmar/",
        {"estado": "no_asistira"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo1.id),
    )
    assert r_conf2.status_code == 200
    assert r_conf2.data["total_asistira"] == 0
    assert r_conf2.data["total_no_asistira"] == 1
    assert r_conf2.data["mi_confirmacion"] == "no_asistira"

    # Residente NO puede disparar notificación -> 403
    r_notif_forb = client.post(
        f"/api/reuniones/{reunion_id}/notificar/",
        HTTP_X_CONDOMINIO_ID=str(condo1.id),
    )
    assert r_notif_forb.status_code == 403
