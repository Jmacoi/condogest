from datetime import date
from decimal import Decimal
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago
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

    # Sin inquilino sin correo -> 201 (solvente automáticamente porque deuda = 0)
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

    # Registrar con deuda inicial -> moroso automáticamente (sin bandera manual)
    r_mor = client.post(
        "/api/inmuebles/",
        {
            "identificador": "Apto 2-B",
            "alicuota": "25.00000",
            "estado_ocupacion": "ocupado",
            "propietario_email": "dueno2b@ejemplo.ve",
            "propietario_nombre": "Carlos Ruiz",
            "deuda_inicial_base": "120.50",
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_mor.status_code == 201, r_mor.data
    assert r_mor.data["deuda_base"] == "120.50"
    assert r_mor.data["es_moroso"] is True
    inm_id = r_mor.data["id"]

    # Al aprobar un pago que cubre la deuda inicial completa, cambia a Solvente automáticamente
    inm_obj = Inmueble.objects.get(id=inm_id)
    pago = Pago.objects.create(
        condominio=condo,
        inmueble=inm_obj,
        usuario_reporta=admin,
        monto_original=Decimal("120.50"),
        moneda_original=Pago.MonedaOriginal.USD,
        tasa_aplicada=Decimal("1.000000"),
        monto_equivalente_base=Decimal("120.50"),
        metodo=Pago.Metodo.ZELLE,
        referencia="AUTO-SOLV-001",
        fecha_pago=date.today(),
    )
    aprobar_pago(pago_id=pago.id, usuario_validador=admin, notificar=False)

    r_after = client.get("/api/inmuebles/", HTTP_X_CONDOMINIO_ID=str(condo.id))
    assert r_after.status_code == 200
    apto_2b = next(i for i in r_after.data if i["id"] == inm_id)
    assert apto_2b["deuda_base"] == "0.00"
    assert apto_2b["es_moroso"] is False

    # Incluso si alguien envía moroso_manual=True con deuda 0, sigue siendo Solvente
    r_patch = client.patch(
        f"/api/inmuebles/{inm_id}/",
        {"estado_ocupacion": "sin_inquilino", "deuda_inicial_base": "0.00", "moroso_manual": True},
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
        {"deuda_inicial_base": "50.00"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_forb.status_code == 403
