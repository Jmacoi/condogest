from decimal import Decimal

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.suscripciones.models import SuscripcionCondominio
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_crear_multiples_propiedades_y_suscripcion():
    admin = Usuario.objects.create_user(
        email="multi@ejemplo.ve",
        password="ClaveSegura#2026!",
        nombre_completo="Admin Multipropiedad",
        email_verificado=True,
    )
    client = APIClient()
    client.force_authenticate(user=admin)

    r1 = client.post(
        "/api/condominios/",
        {
            "nombre": "Edificio Mirador",
            "tipo_propiedad": "edificio",
            "rif": "j-40111222-1",
            "direccion": "Av. Sucre, Caracas",
            "moneda_base": "USD",
            "porcentaje_fondo_reserva": "10.00",
            "plan_codigo": "starter",
        },
        format="json",
    )
    assert r1.status_code == 201, r1.data
    c1 = r1.data["condominio"]
    assert c1["rif"] == "J-40111222-1"
    assert c1["tipo_propiedad"] == "edificio"
    assert c1["es_demo"] is False

    r2 = client.post(
        "/api/condominios/",
        {
            "nombre": "Centro Comercial Plaza",
            "tipo_propiedad": "centro_comercial",
            "rif": "J-40111222-2",
            "moneda_base": "EUR",
            "porcentaje_fondo_reserva": "5.00",
            "plan_codigo": "comercial",
        },
        format="json",
    )
    assert r2.status_code == 201, r2.data
    c2 = r2.data["condominio"]
    assert c2["tipo_propiedad"] == "centro_comercial"
    assert c2["moneda_base"] == "EUR"

    # Verifica membresías y suscripciones creadas
    assert MiembroCondominio.objects.filter(usuario=admin, rol=Rol.ADMINISTRADOR, activo=True).count() == 2
    assert SuscripcionCondominio.objects.get(condominio_id=c1["id"]).plan.codigo == "starter"
    assert SuscripcionCondominio.objects.get(condominio_id=c2["id"]).plan.codigo == "comercial"

    # /api/condominios/ y /api/auth/me/ devuelven ambas propiedades
    list_res = client.get("/api/condominios/")
    assert list_res.status_code == 200
    assert len(list_res.data) == 2

    me_res = client.get("/api/auth/me/")
    assert me_res.status_code == 200
    assert len(me_res.data["membresias"]) == 2


@pytest.mark.django_db
def test_aislamiento_entre_propiedades():
    admin = Usuario.objects.create_user(
        email="iso@ejemplo.ve",
        password="ClaveSegura#2026!",
        nombre_completo="Admin Aislamiento",
        email_verificado=True,
    )
    prop = Usuario.objects.create_user(email="prop_a@ejemplo.ve", password="ClaveSegura#2026!")
    client = APIClient()
    client.force_authenticate(user=admin)

    c1 = client.post(
        "/api/condominios/",
        {"nombre": "Propiedad A", "tipo_propiedad": "torre", "rif": "J-50000001-1", "moneda_base": "USD"},
        format="json",
    ).data["condominio"]["id"]
    c2 = client.post(
        "/api/condominios/",
        {"nombre": "Propiedad B", "tipo_propiedad": "urbanizacion", "rif": "J-50000001-2", "moneda_base": "USD"},
        format="json",
    ).data["condominio"]["id"]

    Inmueble.objects.create(
        condominio_id=c1,
        torre_o_zona="Torre 1",
        identificador="Apto 1-A",
        alicuota=Decimal("100.00000"),
        propietario=prop,
    )

    inm_a = client.get("/api/inmuebles/", HTTP_X_CONDOMINIO_ID=c1)
    assert inm_a.status_code == 200
    assert len(inm_a.data) == 1

    inm_b = client.get("/api/inmuebles/", HTTP_X_CONDOMINIO_ID=c2)
    assert inm_b.status_code == 200
    assert len(inm_b.data) == 0

    dash_b = client.get("/api/dashboard/", HTTP_X_CONDOMINIO_ID=c2)
    assert dash_b.status_code == 200
    assert dash_b.data["total_inmuebles"] == 0


@pytest.mark.django_db
def test_editar_propiedad_permisos_y_403():
    admin = Usuario.objects.create_user(email="edit_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    ajeno = Usuario.objects.create_user(email="ajeno@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="res@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo = Condominio.objects.create(
        nombre="Original",
        tipo_propiedad=Condominio.TipoPropiedad.CONDOMINIO,
        rif="J-60000001-1",
        moneda_base=Moneda.USD,
        es_demo=False,
    )
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    # Admin puede editar, pero no puede inyectar es_demo=True
    client = APIClient()
    client.force_authenticate(user=admin)
    ok = client.patch(
        f"/api/condominios/{condo.id}/",
        {
            "nombre": "Actualizado",
            "tipo_propiedad": "edificio",
            "porcentaje_fondo_reserva": "12.50",
            "es_demo": True,
        },
        format="json",
    )
    assert ok.status_code == 200, ok.data
    condo.refresh_from_db()
    assert condo.nombre == "Actualizado"
    assert condo.tipo_propiedad == "edificio"
    assert condo.porcentaje_fondo_reserva == Decimal("12.50")
    assert condo.es_demo is False

    # Usuario ajeno -> 403
    client.force_authenticate(user=ajeno)
    r_ajeno = client.patch(f"/api/condominios/{condo.id}/", {"nombre": "Hack"}, format="json")
    assert r_ajeno.status_code == 403

    # Residente -> 403
    client.force_authenticate(user=residente)
    r_res = client.patch(f"/api/condominios/{condo.id}/", {"nombre": "Hack2"}, format="json")
    assert r_res.status_code == 403
    condo.refresh_from_db()
    assert condo.nombre == "Actualizado"


@pytest.mark.django_db
def test_validaciones_rif_y_bloqueo_demo():
    cache.clear()
    client = APIClient()

    # Registrar usuario (queda en Modo Demo)
    reg = client.post(
        "/api/auth/registro/",
        {"email": "demo_block@ejemplo.ve", "password": "ClaveSegura#2026!", "nombre_completo": "Demo Block"},
        format="json",
    )
    assert reg.status_code == 201
    user = Usuario.objects.get(email="demo_block@ejemplo.ve")
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {reg.data['access']}")

    # Sin verificar correo -> 400
    r_unver = client.post(
        "/api/condominios/",
        {"nombre": "Mi Condo", "rif": "J-70000001-1", "moneda_base": "USD"},
        format="json",
    )
    assert r_unver.status_code == 400

    # Verificado pero aún en Modo Demo -> 403
    user.email_verificado = True
    user.save(update_fields=["email_verificado"])
    r_demo = client.post(
        "/api/condominios/",
        {"nombre": "Mi Condo", "rif": "J-70000001-1", "moneda_base": "USD"},
        format="json",
    )
    assert r_demo.status_code == 403

    # Activar plan para salir de Modo Demo
    demo_id = reg.data["usuario"]["membresias"][0]["condominio"]["id"]
    act = client.post(
        "/api/suscripcion/activar-plan/",
        {"plan_codigo": "residencial"},
        format="json",
        HTTP_X_CONDOMINIO_ID=demo_id,
    )
    assert act.status_code == 200

    # Ahora sí puede crear su primer condominio real
    ok = client.post(
        "/api/condominios/",
        {"nombre": "Res. Real 1", "rif": "J-70000001-1", "moneda_base": "USD"},
        format="json",
    )
    assert ok.status_code == 201

    # RIF duplicado -> 400 limpio
    dup = client.post(
        "/api/condominios/",
        {"nombre": "Res. Real 2", "rif": "j-70000001-1", "moneda_base": "USD"},
        format="json",
    )
    assert dup.status_code == 400

    # Porcentaje inválido -> 400
    bad_pct = client.post(
        "/api/condominios/",
        {"nombre": "Res. Real 3", "rif": "J-70000001-3", "porcentaje_fondo_reserva": "150.00"},
        format="json",
    )
    assert bad_pct.status_code == 400
