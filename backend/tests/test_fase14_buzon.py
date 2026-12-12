from decimal import Decimal

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_buzon_sugerencias_creacion_aislamiento_y_respuesta():
    mail.outbox.clear()
    admin = Usuario.objects.create_user(email="buz_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res_a = Usuario.objects.create_user(email="buz_a@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Vecino A")
    res_b = Usuario.objects.create_user(email="buz_b@ejemplo.ve", password="ClaveSegura#2026!", nombre_completo="Vecino B")

    condo_1 = Condominio.objects.create(nombre="Condo Uno", rif="J-91000001-1", moneda_base=Moneda.USD)
    condo_2 = Condominio.objects.create(nombre="Condo Dos", rif="J-91000001-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo_1, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo_2, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res_a, condominio=condo_1, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=res_b, condominio=condo_1, rol=Rol.PROPIETARIO, activo=True)

    Inmueble.objects.create(
        condominio=condo_1, torre_o_zona="Torre A", identificador="1-A", alicuota=Decimal("50.00000"), propietario=res_a
    )

    client = APIClient()

    # Vecino A crea una sugerencia
    client.force_authenticate(user=res_a)
    r_create = client.post(
        "/api/sugerencias/",
        {
            "categoria": "mantenimiento",
            "asunto": "Bombillo dañado en pasillo",
            "descripcion": "El bombillo del piso 1 lleva dos días sin encender.",
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_1.id),
    )
    assert r_create.status_code == 201, r_create.data
    sug_id = r_create.data["id"]
    assert r_create.data["inmueble_label"] == "Torre A 1-A"
    assert r_create.data["estado"] == "abierta"

    # Vecino B NO ve la sugerencia de Vecino A
    client.force_authenticate(user=res_b)
    r_b = client.get("/api/sugerencias/", HTTP_X_CONDOMINIO_ID=str(condo_1.id))
    assert r_b.status_code == 200
    assert r_b.data == []

    # Vecino B NO puede responder -> 403
    r_forb = client.patch(
        f"/api/sugerencias/{sug_id}/responder/",
        {"estado": "respondida", "respuesta_admin": "Intruso"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_1.id),
    )
    assert r_forb.status_code == 403

    # Admin en Condo 2 NO ve sugerencias de Condo 1 (aislamiento multi-tenant)
    client.force_authenticate(user=admin)
    r_c2 = client.get("/api/sugerencias/", HTTP_X_CONDOMINIO_ID=str(condo_2.id))
    assert r_c2.status_code == 200
    assert r_c2.data == []

    # Admin en Condo 1 ve la sugerencia y responde -> 200 + correo enviado
    r_c1 = client.get("/api/sugerencias/?categoria=mantenimiento", HTTP_X_CONDOMINIO_ID=str(condo_1.id))
    assert r_c1.status_code == 200
    assert len(r_c1.data) == 1

    r_resp = client.patch(
        f"/api/sugerencias/{sug_id}/responder/",
        {"estado": "respondida", "respuesta_admin": "Mantenimiento lo reemplazará hoy a las 4 PM."},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_1.id),
    )
    assert r_resp.status_code == 200, r_resp.data
    assert r_resp.data["estado"] == "respondida"
    assert "4 PM" in r_resp.data["respuesta_admin"]
    assert len(mail.outbox) == 1
    assert "buz_a@ejemplo.ve" in mail.outbox[0].to
