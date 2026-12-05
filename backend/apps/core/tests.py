import uuid

import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble
from apps.core.models import AuditLog, ProtectedDeleteError
from apps.finanzas.models import TasaCambio
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db
PWD = "Clave-segura-123"


def make_condo(rif):
    return Condominio.objects.create(nombre=f"Edif {rif}", rif=rif)


def make_user(email):
    return Usuario.objects.create_user(email=email, password=PWD, nombre_completo=email)


@pytest.fixture
def escenario():
    c1, c2 = make_condo("J-1"), make_condo("J-2")
    u1, u2 = make_user("a@x.com"), make_user("b@x.com")
    MiembroCondominio.objects.create(usuario=u1, condominio=c1, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=u2, condominio=c2, rol=Rol.PROPIETARIO)
    Inmueble.objects.create(condominio=c1, identificador="1A", alicuota="1.50000", propietario=u1)
    Inmueble.objects.create(condominio=c2, identificador="2B", alicuota="2.00000", propietario=u2)
    return c1, c2, u1, u2


def login(client, email):
    r = client.post("/api/auth/login/", {"email": email, "password": PWD}, format="json")
    assert r.status_code == 200
    return r.data


def test_crear_usuario():
    u = make_user("nuevo@x.com")
    assert u.check_password(PWD) and u.is_active and not u.is_staff
    with pytest.raises(ValueError):
        Usuario.objects.create_user(email="", password="x")


def test_login_y_refresh():
    make_user("a@x.com")
    c = APIClient()
    tokens = login(c, "a@x.com")
    assert "access" in tokens and "refresh" in tokens
    r = c.post("/api/auth/refresh/", {"refresh": tokens["refresh"]}, format="json")
    assert r.status_code == 200 and "access" in r.data
    assert c.post("/api/auth/login/", {"email": "a@x.com", "password": "mala"}, format="json").status_code == 401


def client_for(email, condo_id=None):
    c = APIClient()
    extra = {"HTTP_X_CONDOMINIO_ID": str(condo_id)} if condo_id else {}
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {login(APIClient(), email)['access']}", **extra)
    return c


def test_miembro_ve_solo_su_condominio(escenario):
    c1, c2, u1, _ = escenario
    r = client_for("a@x.com", c1.id).get("/api/inmuebles/")
    assert r.status_code == 200
    assert [i["identificador"] for i in r.data] == ["1A"]


def test_403_condominio_ajeno(escenario):
    _, c2, _, _ = escenario
    assert client_for("a@x.com", c2.id).get("/api/inmuebles/").status_code == 403


def test_403_sin_header_o_header_invalido(escenario):
    assert client_for("a@x.com").get("/api/inmuebles/").status_code == 403
    c = client_for("a@x.com", "no-es-uuid")
    assert c.get("/api/inmuebles/").status_code == 403
    assert client_for("a@x.com", uuid.uuid4()).get("/api/inmuebles/").status_code == 403


def test_401_sin_token():
    assert APIClient().get("/api/inmuebles/").status_code == 401


def test_membresia_inactiva_bloqueada(escenario):
    c1, _, u1, _ = escenario
    MiembroCondominio.objects.filter(usuario=u1, condominio=c1).update(activo=False)
    assert client_for("a@x.com", c1.id).get("/api/inmuebles/").status_code == 403


def test_delete_fisico_prohibido(escenario):
    c1, _, u1, _ = escenario
    t = TasaCambio.objects.create(fecha="2026-01-01", moneda="USD", tasa_ves="36.5000")
    with pytest.raises(ProtectedDeleteError):
        t.delete()
    with pytest.raises(ProtectedDeleteError):
        TasaCambio.objects.all().delete()
    log = AuditLog.objects.create(usuario=u1, tabla_afectada="x", registro_id=uuid.uuid4(), accion="test")
    with pytest.raises(ProtectedDeleteError):
        log.delete()


def test_sin_floatfield():
    from django.apps import apps
    from django.db.models import FloatField

    for m in apps.get_models():
        assert not [f for f in m._meta.get_fields() if isinstance(f, FloatField)], m
        for f in m._meta.get_fields():
            assert not getattr(f, "name", "").endswith("_usd")
