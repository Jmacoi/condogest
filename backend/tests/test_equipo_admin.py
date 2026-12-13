import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_designar_cambiar_y_revocar_equipo_administrativo():
    admin = Usuario.objects.create_user(email="eq_adm@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    vecino = Usuario.objects.create_user(email="eq_vec@ejemplo.ve", password="ClaveVecino#2026!", email_verificado=True)
    otro_adm = Usuario.objects.create_user(email="eq_otro@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(nombre="Condo Equipo", rif="J-99000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Equipo B", rif="J-99000002-2", moneda_base=Moneda.USD)

    m_admin = MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=otro_adm, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)
    Inmueble.objects.create(condominio=condo, identificador="Apto 1-A", alicuota="25.00000", propietario=vecino)

    client = APIClient()
    hdr = {"HTTP_X_CONDOMINIO_ID": str(condo.id)}

    # Residente no puede listar ni designar -> 403
    client.force_authenticate(user=vecino)
    assert client.get("/api/equipo-admin/", **hdr).status_code == 403
    assert client.post("/api/equipo-admin/", {"email": "x@x.ve", "rol": "junta"}, format="json", **hdr).status_code == 403

    # 1. Protección de último administrador: no puede bajarse a junta ni eliminarse a sí mismo
    client.force_authenticate(user=admin)
    assert client.patch(f"/api/equipo-admin/{m_admin.id}/", {"rol": "junta"}, format="json", **hdr).status_code == 400
    assert client.delete(f"/api/equipo-admin/{m_admin.id}/", **hdr).status_code == 400

    # 2. Designar miembro nuevo como Junta -> genera clave temporal y puede consultar equipo/auditoría pero no designar
    r_junta = client.post(
        "/api/equipo-admin/",
        {"email": "nueva_junta@ejemplo.ve", "nombre_completo": "Elena Gómez", "rol": "junta"},
        format="json",
        **hdr,
    )
    assert r_junta.status_code == 201, r_junta.data
    assert r_junta.data["password_temporal"]
    junta_mem_id = r_junta.data["miembro"]["id"]
    junta_user = Usuario.objects.get(email="nueva_junta@ejemplo.ve")

    client.force_authenticate(user=junta_user)
    assert client.get("/api/equipo-admin/", **hdr).status_code == 200
    assert client.post("/api/equipo-admin/", {"email": "otro@x.ve", "rol": "junta"}, format="json", **hdr).status_code == 403

    # 3. Promover residente existente a Administrador -> NO sobrescribe su clave
    client.force_authenticate(user=admin)
    r_prom = client.post(
        "/api/equipo-admin/",
        {"email": vecino.email, "rol": "administrador", "password": "ClaveIntrusa#999!"},
        format="json",
        **hdr,
    )
    assert r_prom.status_code == 201, r_prom.data
    assert r_prom.data["password_temporal"] is None
    vecino.refresh_from_db()
    assert vecino.check_password("ClaveVecino#2026!")
    vecino_mem_id = r_prom.data["miembro"]["id"]

    # 4. Revocar al admin que posee vivienda -> vuelve a PROPIETARIO (activo=True)
    r_rev_vec = client.delete(f"/api/equipo-admin/{vecino_mem_id}/", **hdr)
    assert r_rev_vec.status_code == 200
    m_vec = MiembroCondominio.objects.get(id=vecino_mem_id)
    assert m_vec.rol == Rol.PROPIETARIO
    assert m_vec.activo is True

    # 5. Revocar a la miembro de Junta sin vivienda -> activo=False (pierde acceso)
    r_rev_j = client.delete(f"/api/equipo-admin/{junta_mem_id}/", **hdr)
    assert r_rev_j.status_code == 200
    assert MiembroCondominio.objects.get(id=junta_mem_id).activo is False

    # 6. Aislamiento multi-tenant: Condo B recibe 404
    client.force_authenticate(user=otro_adm)
    assert (
        client.patch(
            f"/api/equipo-admin/{m_admin.id}/",
            {"rol": "junta"},
            format="json",
            HTTP_X_CONDOMINIO_ID=str(condo_b.id),
        ).status_code
        == 404
    )
