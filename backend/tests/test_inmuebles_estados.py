import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Moneda
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_inmueble_sin_inquilino_moroso_y_cambio_estado():
    admin = Usuario.objects.create_user(email="inm_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="inm_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    condo = Condominio.objects.create(nombre="Condo Estados", rif="J-90000001-1", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    client = APIClient()
    client.force_authenticate(user=admin)

    # Ocupado sin correo -> 400
    r_bad = client.post(
        "/api/inmuebles/",
        {"identificador": "Apto 1-A", "alicuota": "25.00000", "estado_ocupacion": "ocupado"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_bad.status_code == 400

    # Sin inquilino sin correo -> 201
    r_vacio = client.post(
        "/api/inmuebles/",
        {"identificador": "Apto 1-A", "alicuota": "25.00000", "estado_ocupacion": "sin_inquilino"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_vacio.status_code == 201, r_vacio.data
    assert r_vacio.data["estado_ocupacion"] == "sin_inquilino"
    assert r_vacio.data["propietario_email"] == ""
    assert r_vacio.data["es_moroso"] is False

    # Registrar como moroso con deuda inicial -> 201
    r_mor = client.post(
        "/api/inmuebles/",
        {
            "identificador": "Apto 2-B",
            "alicuota": "25.00000",
            "estado_ocupacion": "ocupado",
            "propietario_email": "dueno2b@ejemplo.ve",
            "propietario_nombre": "Carlos Ruiz",
            "deuda_inicial_base": "120.50",
            "moroso_manual": True,
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_mor.status_code == 201, r_mor.data
    assert r_mor.data["deuda_base"] == "120.50"
    assert r_mor.data["es_moroso"] is True
    inm_id = r_mor.data["id"]

    # Cambiar estado vía PATCH (solvente + sin inquilino)
    r_patch = client.patch(
        f"/api/inmuebles/{inm_id}/",
        {"estado_ocupacion": "sin_inquilino", "deuda_inicial_base": "0.00", "moroso_manual": False},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_patch.status_code == 200, r_patch.data
    assert r_patch.data["estado_ocupacion"] == "sin_inquilino"
    assert r_patch.data["deuda_base"] == "0.00"
    assert r_patch.data["es_moroso"] is False

    # Residente no puede editar -> 403
    client.force_authenticate(user=residente)
    r_forb = client.patch(
        f"/api/inmuebles/{inm_id}/",
        {"moroso_manual": True},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_forb.status_code == 403
