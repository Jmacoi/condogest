from datetime import date, timedelta

from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import connection
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, CuentaBancariaCondominio, Moneda
from apps.core.models import ProtectedDeleteError
from apps.finanzas.models import FacturaProveedor, Gasto, MovimientoCuenta, Periodo
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_proveedor_cifrado_pago_atomico_y_validacion_archivos():
    admin = Usuario.objects.create_user(email="prov_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="prov_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    otro_admin = Usuario.objects.create_user(email="prov_otro@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Prov", rif="J-94000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Prov B", rif="J-94000002-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro_admin, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)

    cta = CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Zelle Condominio",
        tipo=CuentaBancariaCondominio.TipoCuenta.ZELLE,
        titular="Condo Prov",
        numero_o_dato="pagos@condoprov.ve",
    )
    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=12)

    client = APIClient()
    client.force_authenticate(user=admin)
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # 1. Crear proveedor y verificar cifrado AES-256 en columna cruda de BD
    r_prov = client.post(
        "/api/proveedores/",
        {
            "nombre": "Ascensores Caracas C.A.",
            "rif_o_documento": "J-40123456-9",
            "categoria": "Ascensores",
            "telefono": "+58 412 8889900",
            "email": "cobros@ascensores.ve",
            "datos_pago": "Zelle: ascensores@banco.com / Cuenta 0134-0001",
        },
        format="json",
        **hdr,
    )
    assert r_prov.status_code == 201, r_prov.data
    prov_id = r_prov.data["id"]

    with connection.cursor() as cursor:
        cursor.execute(
            "SELECT rif_o_documento, telefono, datos_pago FROM finanzas_proveedor WHERE id = %s",
            [prov_id.replace("-", "") if connection.vendor == "sqlite" else prov_id],
        )
        raw_rif, raw_tel, raw_datos = cursor.fetchone()
    assert raw_rif != "J-40123456-9" and "40123456" not in raw_rif
    assert raw_tel != "+58 412 8889900" and "8889900" not in raw_tel
    assert "0134-0001" not in raw_datos

    # 2. Rechazar archivo peligroso (.html) -> 400
    bad_file = SimpleUploadedFile("malicioso.html", b"<html><script>alert(1)</script></html>", content_type="text/html")
    r_bad_file = client.post(
        "/api/facturas-proveedores/",
        {
            "proveedor": prov_id,
            "numero_factura": "FAC-BAD-1",
            "fecha_emision": str(date.today()),
            "fecha_vencimiento": str(date.today() + timedelta(days=5)),
            "concepto": "Intento HTML",
            "moneda_original": "USD",
            "monto_original": "80.00",
            "archivo_factura": bad_file,
        },
        format="multipart",
        **hdr,
    )
    assert r_bad_file.status_code == 400

    # 3. Aceptar PDF válido -> 201
    good_pdf = SimpleUploadedFile("factura.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", content_type="application/pdf")
    r_fac = client.post(
        "/api/facturas-proveedores/",
        {
            "proveedor": prov_id,
            "numero_factura": "FAC-2026-001",
            "fecha_emision": str(date.today()),
            "fecha_vencimiento": str(date.today() + timedelta(days=5)),
            "concepto": "Mantenimiento mensual ascensores",
            "moneda_original": "USD",
            "monto_original": "250.00",
            "archivo_factura": good_pdf,
        },
        format="multipart",
        **hdr,
    )
    assert r_fac.status_code == 201, r_fac.data
    fac_id = r_fac.data["id"]
    assert r_fac.data["archivo_factura_url"]

    # 4. Pagar factura genera Gasto + MovimientoCuenta atómicamente
    r_pay = client.post(
        f"/api/facturas-proveedores/{fac_id}/pagar/",
        {
            "fecha_pago": str(date.today()),
            "referencia_pago": "ZEL-77412",
            "cuenta_id": str(cta.id),
            "periodo_id": str(periodo.id),
        },
        format="json",
        **hdr,
    )
    assert r_pay.status_code == 200, r_pay.data
    assert r_pay.data["estado"] == "pagada"
    assert r_pay.data["gasto"] is not None
    assert r_pay.data["movimiento_cuenta"] is not None

    assert Gasto.objects.filter(id=r_pay.data["gasto"], monto_base="250.00").exists()
    assert MovimientoCuenta.objects.filter(
        id=r_pay.data["movimiento_cuenta"],
        tipo=MovimientoCuenta.Tipo.EGRESO,
        monto_equivalente_base="250.00",
    ).exists()

    # 5. Impide doble pago -> 400
    r_dup = client.post(
        f"/api/facturas-proveedores/{fac_id}/pagar/",
        {"cuenta_id": str(cta.id)},
        format="json",
        **hdr,
    )
    assert r_dup.status_code == 400

    # 6. NoDeleteModel impide DELETE físico
    fac_obj = FacturaProveedor.objects.get(id=fac_id)
    with pytest.raises(ProtectedDeleteError):
        fac_obj.delete()

    # 7. Residente -> 403; Otro condominio -> 404
    client.force_authenticate(user=residente)
    assert client.get("/api/proveedores/", **hdr).status_code == 403
    assert client.get("/api/facturas-proveedores/", **hdr).status_code == 403

    client.force_authenticate(user=otro_admin)
    r_cross = client.post(
        f"/api/facturas-proveedores/{fac_id}/pagar/",
        {},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo_b.id),
    )
    assert r_cross.status_code == 404
