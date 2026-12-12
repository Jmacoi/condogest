from decimal import Decimal

import pytest
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Moneda
from apps.core.models import ProtectedDeleteError
from apps.finanzas.models import Gasto, Periodo, TasaCambio
from apps.nomina.models import Empleado, PagoNomina
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_nomina_cifrado_pago_bcv_gasto_y_nodelete():
    hoy = timezone.localdate()
    TasaCambio.objects.create(fecha=hoy, moneda="USD", fuente="BCV", tasa_ves=Decimal("50.0000"))

    admin = Usuario.objects.create_user(email="nom_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="nom_res@ejemplo.ve", password="ClaveSegura#2026!")
    condo = Condominio.objects.create(nombre="Condo Nómina", rif="J-93000001-1", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    periodo = Periodo.objects.create(condominio=condo, anio=hoy.year, mes=hoy.month, estado=Periodo.Estado.BORRADOR)

    client = APIClient()

    # Residente no puede consultar nómina -> 403
    client.force_authenticate(user=residente)
    assert client.get("/api/nomina/empleados/", HTTP_X_CONDOMINIO_ID=str(condo.id)).status_code == 403

    # Admin crea empleado con datos sensibles cifrados
    client.force_authenticate(user=admin)
    r_emp = client.post(
        "/api/nomina/empleados/",
        {
            "nombre_completo": "Pedro Conserje",
            "documento_identidad": "V-15222333",
            "cargo": "conserje",
            "telefono": "0414-9998877",
            "datos_pago": "Banco Mercantil 0105-0000-1234",
            "salario_mensual_base": "200.00",
            "frecuencia_pago": "quincenal",
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_emp.status_code == 201, r_emp.data
    emp_id = r_emp.data["id"]

    # Verifica cifrado AES-256 en BD (valor crudo distinto al texto plano)
    uid_param = emp_id.replace("-", "") if connection.vendor == "sqlite" else str(emp_id)
    with connection.cursor() as cur:
        cur.execute(
            "SELECT documento_identidad, telefono, datos_pago FROM nomina_empleado WHERE id = %s",
            [uid_param],
        )
        row = cur.fetchone()
    assert row is not None
    assert "V-15222333" not in row[0]
    assert "0414-9998877" not in row[1]
    assert "Mercantil" not in row[2]

    # Lectura transparente vía ORM
    emp = Empleado.objects.get(pk=emp_id)
    assert emp.documento_identidad == "V-15222333"

    # Registrar pago en VES (5000 Bs / 50 = 100.00 USD) vinculado al periodo borrador
    r_pago = client.post(
        "/api/nomina/pagos/",
        {
            "empleado": emp_id,
            "fecha_pago": str(hoy),
            "concepto": "1ra Quincena Diciembre",
            "metodo": "pago_movil",
            "moneda_original": "VES",
            "monto_original": "5000.00",
            "referencia": "PM-998811",
            "periodo_id": str(periodo.id),
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_pago.status_code == 201, r_pago.data
    assert r_pago.data["monto_equivalente_base"] == "100.00"
    assert r_pago.data["gasto_asociado"] is not None

    gasto = Gasto.objects.get(pk=r_pago.data["gasto_asociado"])
    assert gasto.monto_base == Decimal("100.00")
    assert gasto.anulado is False

    # Bloqueo NoDeleteModel
    pago_obj = PagoNomina.objects.get(pk=r_pago.data["id"])
    with pytest.raises(ProtectedDeleteError):
        pago_obj.delete()

    # Anulación auditada también anula el gasto asociado en borrador
    r_anular = client.post(
        f"/api/nomina/pagos/{pago_obj.id}/anular/",
        {"motivo": "Error en monto"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_anular.status_code == 200
    assert r_anular.data["estado"] == "anulado"
    gasto.refresh_from_db()
    assert gasto.anulado is True
