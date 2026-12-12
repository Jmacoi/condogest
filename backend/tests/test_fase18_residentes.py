import re
from decimal import Decimal

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.usuarios.models import MiembroCondominio, Rol, SolicitudAccesoResidente, Usuario

pytestmark = pytest.mark.django_db

PWD = "ClaveSegura2026!"


def _client(email: str, password: str = PWD, condominio_id=None) -> APIClient:
    c = APIClient()
    r = c.post("/api/auth/login/", {"email": email, "password": password}, format="json")
    assert r.status_code == 200, r.data
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
    if condominio_id:
        c.defaults["HTTP_X_CONDOMINIO_ID"] = str(condominio_id)
    return c


def test_fase18_enlace_unico_multi_vecino_regeneracion_aislamiento_y_alta_directa(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_PROVIDER = "smtp"

    condo_a = Condominio.objects.create(
        nombre="Res. El Parque", rif="J-81000001-1", moneda_base=Moneda.USD
    )
    condo_b = Condominio.objects.create(
        nombre="Torre Vecina", rif="J-81000002-2", moneda_base=Moneda.USD
    )
    assert condo_a.codigo_invitacion
    assert condo_a.codigo_invitacion != condo_b.codigo_invitacion

    admin_a = Usuario.objects.create_user(email="admin.a@test.ve", password=PWD, nombre_completo="Admin A")
    admin_b = Usuario.objects.create_user(email="admin.b@test.ve", password=PWD, nombre_completo="Admin B")
    MiembroCondominio.objects.create(usuario=admin_a, condominio=condo_a, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=admin_b, condominio=condo_b, rol=Rol.ADMINISTRADOR)

    # Inmueble 1: propietario precargado sin contraseña usable
    prop_precargado = Usuario.objects.create(email="vecino1@test.ve", nombre_completo="Vecino Uno")
    prop_precargado.set_unusable_password()
    prop_precargado.save()
    inm_1 = Inmueble.objects.create(
        condominio=condo_a,
        torre_o_zona="Torre A",
        identificador="1-A",
        alicuota=Decimal("40.00000"),
        propietario=prop_precargado,
        estado_ocupacion=Inmueble.EstadoOcupacion.OCUPADO,
    )
    # Inmueble 2: sin inquilino (libre)
    inm_2 = Inmueble.objects.create(
        condominio=condo_a,
        torre_o_zona="Torre A",
        identificador="2-B",
        alicuota=Decimal("30.00000"),
        propietario=None,
        estado_ocupacion=Inmueble.EstadoOcupacion.SIN_INQUILINO,
    )
    # Inmueble 3: para alta directa asistida
    inm_3 = Inmueble.objects.create(
        condominio=condo_a,
        torre_o_zona="Torre B",
        identificador="3-C",
        alicuota=Decimal("30.00000"),
        propietario=None,
        estado_ocupacion=Inmueble.EstadoOcupacion.SIN_INQUILINO,
    )

    pub = APIClient()
    codigo_original = condo_a.codigo_invitacion

    # 1. Consulta pública del enlace único devuelve nombre del condominio y lista de inmuebles
    r_info = pub.get(f"/api/auth/unirse/{codigo_original}/")
    assert r_info.status_code == 200
    assert r_info.data["condominio_nombre"] == "Res. El Parque"
    assert len(r_info.data["inmuebles"]) == 3

    # 2. Vecino 1 (correo precargado en inm_1) recibe OTP por correo antes de activar cuenta y recibir JWT (B2)
    mail.outbox.clear()
    payload_v1 = {
        "inmueble_id": str(inm_1.id),
        "nombre_completo": "Vecino Uno",
        "email": "vecino1@test.ve",
        "password": PWD,
        "telefono": "0414-1112233",
    }
    r_v1_otp = pub.post(f"/api/auth/unirse/{codigo_original}/", payload_v1, format="json")
    assert r_v1_otp.status_code == 200, r_v1_otp.data
    assert r_v1_otp.data["estado"] == "verificacion_requerida"
    assert len(mail.outbox) == 1
    match_otp = re.search(r"\b(\d{6})\b", mail.outbox[0].body)
    assert match_otp is not None

    r_v1 = pub.post(
        f"/api/auth/unirse/{codigo_original}/",
        {**payload_v1, "codigo_otp": match_otp.group(1)},
        format="json",
    )
    assert r_v1.status_code == 201, r_v1.data
    assert r_v1.data["estado"] == "aprobado"
    assert "access" in r_v1.data

    cli_v1 = APIClient()
    cli_v1.credentials(HTTP_AUTHORIZATION=f"Bearer {r_v1.data['access']}")
    cli_v1.defaults["HTTP_X_CONDOMINIO_ID"] = str(condo_a.id)
    r_res_v1 = cli_v1.get("/api/residente/resumen/")
    assert r_res_v1.status_code == 200
    assert len(r_res_v1.data["inmuebles"]) == 1

    # 3. Vecino 2 usa el MISMO enlace para inm_2 (sin inquilino) -> solicitud pendiente
    r_v2 = pub.post(
        f"/api/auth/unirse/{codigo_original}/",
        {
            "inmueble_id": str(inm_2.id),
            "nombre_completo": "Vecino Dos",
            "email": "vecino2@test.ve",
            "password": PWD,
            "rol_solicitado": "propietario",
        },
        format="json",
    )
    assert r_v2.status_code == 202, r_v2.data
    assert r_v2.data["estado"] == "pendiente"
    sol_id = r_v2.data["solicitud_id"]

    # 4. Seguridad: residente no puede listar ni aprobar solicitudes ni crear cuentas directas (403)
    assert cli_v1.get("/api/residentes/solicitudes/").status_code == 403
    assert cli_v1.post(f"/api/residentes/solicitudes/{sol_id}/resolver/", {"accion": "aprobar"}, format="json").status_code == 403
    assert (
        cli_v1.post(
            "/api/residentes/crear-directo/",
            {"inmueble_id": str(inm_3.id), "nombre_completo": "X", "email": "x@test.ve"},
            format="json",
        ).status_code
        == 403
    )

    # Aislamiento multi-tenant: Admin B no ve ni puede aprobar solicitudes de Condo A
    cli_b = _client("admin.b@test.ve", PWD, condo_b.id)
    assert cli_b.get("/api/residentes/solicitudes/").data == []
    assert cli_b.post(f"/api/residentes/solicitudes/{sol_id}/resolver/", {"accion": "aprobar"}, format="json").status_code == 404

    # 5. Admin A lista y aprueba solicitud de Vecino 2 en 1 clic -> vincula inmueble y envía correo
    cli_a = _client("admin.a@test.ve", PWD, condo_a.id)
    r_list = cli_a.get("/api/residentes/solicitudes/?estado=pendiente")
    assert r_list.status_code == 200
    assert len(r_list.data) == 1

    mail.outbox.clear()
    r_aprob = cli_a.post(
        f"/api/residentes/solicitudes/{sol_id}/resolver/",
        {"accion": "aprobar"},
        format="json",
    )
    assert r_aprob.status_code == 200, r_aprob.data
    assert r_aprob.data["estado"] == SolicitudAccesoResidente.Estado.APROBADA
    inm_2.refresh_from_db()
    assert inm_2.propietario.email == "vecino2@test.ve"
    assert inm_2.estado_ocupacion == Inmueble.EstadoOcupacion.OCUPADO
    assert len(mail.outbox) == 1
    assert "vecino2@test.ve" in mail.outbox[0].to

    cli_v2 = _client("vecino2@test.ve", PWD, condo_a.id)
    r_res_v2 = cli_v2.get("/api/residente/resumen/")
    assert r_res_v2.status_code == 200
    assert len(r_res_v2.data["inmuebles"]) == 1

    # 6. Regenerar código invalida el enlace anterior inmediatamente
    r_regen = cli_a.post(f"/api/condominios/{condo_a.id}/regenerar-codigo/", {"regenerar": True}, format="json")
    assert r_regen.status_code == 200
    nuevo_codigo = r_regen.data["condominio"]["codigo_invitacion"]
    assert nuevo_codigo != codigo_original
    assert pub.get(f"/api/auth/unirse/{codigo_original}/").status_code == 404
    assert pub.get(f"/api/auth/unirse/{nuevo_codigo}/").status_code == 200

    # Pausar registro bloquea el nuevo código (400)
    r_pause = cli_a.post(
        f"/api/condominios/{condo_a.id}/regenerar-codigo/",
        {"regenerar": False, "registro_residentes_activo": False},
        format="json",
    )
    assert r_pause.status_code == 200
    assert pub.get(f"/api/auth/unirse/{nuevo_codigo}/").status_code == 400

    # 7. Alta asistida directa por el admin (Argon2 + acceso inmediato a /api/residente/resumen/)
    mail.outbox.clear()
    r_dir = cli_a.post(
        "/api/residentes/crear-directo/",
        {
            "inmueble_id": str(inm_3.id),
            "nombre_completo": "Vecino Directo",
            "email": "directo@test.ve",
            "telefono": "0412-9998877",
            "rol": "propietario",
        },
        format="json",
    )
    assert r_dir.status_code == 201, r_dir.data
    temp_pwd = r_dir.data["password_temporal"]
    assert temp_pwd and len(temp_pwd) >= 8
    user_dir = Usuario.objects.get(email="directo@test.ve")
    assert user_dir.password.startswith("argon2$")
    assert len(mail.outbox) == 1

    cli_dir = _client("directo@test.ve", temp_pwd, condo_a.id)
    r_res_dir = cli_dir.get("/api/residente/resumen/")
    assert r_res_dir.status_code == 200
    assert len(r_res_dir.data["inmuebles"]) == 1
