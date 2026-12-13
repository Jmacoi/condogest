from django.core.files.uploadedfile import SimpleUploadedFile
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.finanzas.models import Proveedor
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_tickets_mantenimiento_y_documentos_oficiales():
    admin = Usuario.objects.create_user(email="f24_adm@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res = Usuario.objects.create_user(email="f24_res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    otro_adm = Usuario.objects.create_user(email="f24_otro@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Mant", rif="J-96000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Mant B", rif="J-96000002-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=res, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro_adm, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)

    inm = Inmueble.objects.create(condominio=condo, identificador="Apto 3-C", alicuota="10.00000", propietario=res)
    prov = Proveedor.objects.create(condominio=condo, nombre="Eléctrica Sur", categoria="Electricidad")

    client = APIClient()
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # 1. Residente intenta subir .html como foto -> 400
    client.force_authenticate(user=res)
    bad = SimpleUploadedFile("xss.html", b"<html><script>alert(1)</script></html>", content_type="text/html")
    r_bad = client.post(
        "/api/tickets/",
        {"titulo": "Fuga", "descripcion": "Fuga en pasillo piso 3", "foto": bad},
        format="multipart",
        **hdr,
    )
    assert r_bad.status_code == 400

    # 2. Residente crea ticket con foto JPEG válida -> 201
    jpg = SimpleUploadedFile("averia.jpg", b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01", content_type="image/jpeg")
    r_tk = client.post(
        "/api/tickets/",
        {
            "inmueble": str(inm.id),
            "titulo": "Bombillo dañado",
            "descripcion": "Pasillo piso 3 sin iluminación",
            "ubicacion": "Torre A Piso 3",
            "prioridad": "alta",
            "foto": jpg,
        },
        format="multipart",
        **hdr,
    )
    assert r_tk.status_code == 201, r_tk.data
    tk_id = r_tk.data["id"]
    assert r_tk.data["foto_url"]

    # Residente no puede hacer PATCH -> 403
    assert client.patch(f"/api/tickets/{tk_id}/", {"estado": "resuelto"}, format="json", **hdr).status_code == 403

    # 3. Admin actualiza ticket a resuelto con proveedor y costo estimado
    client.force_authenticate(user=admin)
    r_upd = client.patch(
        f"/api/tickets/{tk_id}/",
        {
            "estado": "resuelto",
            "costo_estimado_base": "25.00",
            "proveedor": str(prov.id),
            "respuesta_admin": "Se reemplazó el bombillo LED.",
        },
        format="json",
        **hdr,
    )
    assert r_upd.status_code == 200, r_upd.data
    assert r_upd.data["estado"] == "resuelto"
    assert r_upd.data["resuelto_en"] is not None
    assert r_upd.data["proveedor_nombre"] == "Eléctrica Sur"

    # 4. Admin publica documento oficial PDF -> 201
    pdf = SimpleUploadedFile("acta.pdf", b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF", content_type="application/pdf")
    r_doc = client.post(
        "/api/documentos/",
        {
            "titulo": "Acta Asamblea Diciembre 2026",
            "categoria": "acta_asamblea",
            "descripcion": "Acuerdos aprobados por mayoría",
            "archivo": pdf,
        },
        format="multipart",
        **hdr,
    )
    assert r_doc.status_code == 201, r_doc.data
    doc_id = r_doc.data["id"]

    # Residente puede leer documentos, pero recibe 403 al intentar crear o borrar
    client.force_authenticate(user=res)
    r_docs_res = client.get("/api/documentos/", **hdr)
    assert r_docs_res.status_code == 200
    assert len(r_docs_res.data) == 1
    assert client.delete(f"/api/documentos/{doc_id}/", **hdr).status_code == 403

    # Aislamiento multi-tenant: Condo B no ve ni puede editar/borrar
    client.force_authenticate(user=otro_adm)
    hdr_b = {"HTTP_X_CONDOMINIO_ID": str(condo_b.id)}
    assert client.get("/api/tickets/", **hdr_b).data == []
    assert client.get("/api/documentos/", **hdr_b).data == []
    assert client.patch(f"/api/tickets/{tk_id}/", {"estado": "cerrado"}, format="json", **hdr_b).status_code == 404
    assert client.delete(f"/api/documentos/{doc_id}/", **hdr_b).status_code == 404


def test_refrescar_url_r2_expirada():
    from unittest.mock import patch
    from apps.core.uploads import refrescar_url_archivo

    expired = (
        "https://5652aafd42888ee82d0ab063df5400b0.r2.cloudflarestorage.com/condogest/"
        "comprobantes/abc123.jpg?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=oldsig&X-Amz-Expires=3600"
    )
    with patch("apps.core.uploads.default_storage.url", return_value="https://r2.example/comprobantes/abc123.jpg?X-Amz-Signature=newsig") as mock_url:
        fresh = refrescar_url_archivo(expired)
    mock_url.assert_called_once_with("comprobantes/abc123.jpg")
    assert "newsig" in fresh
