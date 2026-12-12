from unittest.mock import patch

from django.core.cache import cache
from django.db import connection
import pytest
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.core.audit import registrar_auditoria
from apps.usuarios.models import MiembroCondominio, Rol, Usuario
from apps.usuarios.verificacion import _reset_cooldown_key, _reset_otp_key


@pytest.mark.django_db
def test_password_reset_otp_flujo_completo_y_bloqueo_intentos():
    cache.clear()
    user = Usuario.objects.create_user(
        email="recup_user@ejemplo.ve",
        password="ClaveInicial#2026!",
        nombre_completo="María Pérez",
        email_verificado=False,
    )
    client = APIClient()

    # 1. Correo inexistente -> respuesta neutra 200 (no revela existencia)
    r_ghost = client.post(
        "/api/auth/password-reset/solicitar/",
        {"email": "no_existe_en_absoluto@ejemplo.ve"},
        format="json",
    )
    assert r_ghost.status_code == 200

    # 2. Correo existente -> envía OTP
    captured = {}

    def fake_send(destinatarios, asunto, texto, html=None, **_kwargs):
        captured["destinatarios"] = destinatarios
        captured["asunto"] = asunto
        # Extraer 6 dígitos del asunto
        digits = "".join(ch for ch in asunto if ch.isdigit())
        captured["codigo"] = digits[-6:]
        return 1

    with patch("apps.usuarios.verificacion.enviar_correo", side_effect=fake_send):
        r_req = client.post(
            "/api/auth/password-reset/solicitar/",
            {"email": user.email},
            format="json",
        )
    assert r_req.status_code == 200
    assert captured["destinatarios"] == [user.email]
    assert len(captured["codigo"]) == 6

    # 3. 5 intentos inválidos -> bloquea y borra OTP de caché (usando IPs distintas para no chocar con throttle 5/min)
    for intento in range(5):
        r_bad = client.post(
            "/api/auth/password-reset/confirmar/",
            {
                "email": user.email,
                "codigo": "000000" if captured["codigo"] != "000000" else "999999",
                "new_password": "NuevaClave#2026!",
            },
            format="json",
            REMOTE_ADDR=f"10.0.0.{intento + 10}",
        )
        assert r_bad.status_code == 400
    assert cache.get(_reset_otp_key(user.id)) is None

    # 4. Código expirado / inexistente -> 400
    r_exp = client.post(
        "/api/auth/password-reset/confirmar/",
        {
            "email": user.email,
            "codigo": captured["codigo"],
            "new_password": "NuevaClave#2026!",
        },
        format="json",
        REMOTE_ADDR="10.0.0.50",
    )
    assert r_exp.status_code == 400

    # 5. Nuevo código tras limpiar cooldown -> confirmación exitosa y login con nueva clave
    cache.delete(_reset_cooldown_key(user.id))
    with patch("apps.usuarios.verificacion.enviar_correo", side_effect=fake_send):
        r_req2 = client.post(
            "/api/auth/password-reset/solicitar/",
            {"email": user.email},
            format="json",
            REMOTE_ADDR="10.0.0.51",
        )
    assert r_req2.status_code == 200

    r_ok = client.post(
        "/api/auth/password-reset/confirmar/",
        {
            "email": user.email,
            "codigo": captured["codigo"],
            "new_password": "NuevaClaveSegura#2026!",
        },
        format="json",
        REMOTE_ADDR="10.0.0.52",
    )
    assert r_ok.status_code == 200, r_ok.data

    user.refresh_from_db()
    assert user.check_password("NuevaClaveSegura#2026!")
    assert user.email_verificado is True

    # Login con la nueva contraseña funciona
    r_login = client.post(
        "/api/auth/login/",
        {"email": user.email, "password": "NuevaClaveSegura#2026!"},
        format="json",
        REMOTE_ADDR="10.0.0.53",
    )
    assert r_login.status_code == 200
    assert "access" in r_login.data


@pytest.mark.django_db
def test_perfil_cifrado_y_cambio_password():
    user = Usuario.objects.create_user(
        email="perfil_user@ejemplo.ve",
        password="ClaveOriginal#2026!",
        nombre_completo="Nombre Viejo",
        telefono="",
        email_verificado=True,
    )
    client = APIClient()
    client.force_authenticate(user=user)

    # Actualizar nombre y teléfono
    r_prof = client.patch(
        "/api/auth/perfil/",
        {"nombre_completo": "Ana Lucía Torres", "telefono": "+58 412 9876543"},
        format="json",
    )
    assert r_prof.status_code == 200, r_prof.data
    assert r_prof.data["usuario"]["nombre_completo"] == "Ana Lucía Torres"
    assert r_prof.data["usuario"]["telefono"] == "+58 412 9876543"

    # Verificar que en la columna cruda de BD el teléfono NO está en texto plano (AES-256)
    with connection.cursor() as cursor:
        cursor.execute("SELECT telefono FROM usuarios_usuario WHERE email = %s", [user.email])
        raw_tel = cursor.fetchone()[0]
    assert raw_tel != "+58 412 9876543"
    assert raw_tel.startswith("enc::") or "9876543" not in raw_tel

    # Cambiar contraseña con clave actual errónea -> 400
    r_bad_pw = client.post(
        "/api/auth/cambiar-password/",
        {"password_actual": "Incorrecta#999!", "password_nueva": "ClaveNueva#2026!"},
        format="json",
    )
    assert r_bad_pw.status_code == 400

    # Cambiar contraseña con clave débil -> 400
    r_weak_pw = client.post(
        "/api/auth/cambiar-password/",
        {"password_actual": "ClaveOriginal#2026!", "password_nueva": "12345678"},
        format="json",
    )
    assert r_weak_pw.status_code == 400

    # Cambio válido -> 200
    r_ok_pw = client.post(
        "/api/auth/cambiar-password/",
        {"password_actual": "ClaveOriginal#2026!", "password_nueva": "ClaveCambiada#2026!"},
        format="json",
    )
    assert r_ok_pw.status_code == 200, r_ok_pw.data
    user.refresh_from_db()
    assert user.check_password("ClaveCambiada#2026!")


@pytest.mark.django_db
def test_auditoria_aislamiento_multitenant_y_permisos():
    admin_a = Usuario.objects.create_user(email="aud_admin_a@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    junta_a = Usuario.objects.create_user(email="aud_junta_a@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    res_a = Usuario.objects.create_user(
        email="aud_res_a@ejemplo.ve",
        password="ClaveSegura#2026!",
        telefono="+58 414 1112233",
        email_verificado=True,
    )
    admin_b = Usuario.objects.create_user(email="aud_admin_b@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)

    condo_a = Condominio.objects.create(nombre="Condo Aud A", rif="J-92000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo Aud B", rif="J-92000002-2", moneda_base=Moneda.USD)

    MiembroCondominio.objects.create(usuario=admin_a, condominio=condo_a, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=junta_a, condominio=condo_a, rol=Rol.JUNTA, activo=True)
    MiembroCondominio.objects.create(usuario=res_a, condominio=condo_a, rol=Rol.PROPIETARIO, activo=True)
    MiembroCondominio.objects.create(usuario=admin_b, condominio=condo_b, rol=Rol.ADMINISTRADOR, activo=True)

    inm_a = Inmueble.objects.create(
        condominio=condo_a,
        identificador="Apto 1-A",
        alicuota="10.00000",
        propietario=res_a,
    )
    inm_b = Inmueble.objects.create(
        condominio=condo_b,
        identificador="Apto 9-Z",
        alicuota="10.00000",
        propietario=admin_b,
    )

    registrar_auditoria(
        usuario=admin_a,
        instancia=inm_a,
        accion="aprobar_pago",
        despues={"monto": "50.00"},
    )
    registrar_auditoria(
        usuario=admin_b,
        instancia=inm_b,
        accion="anular_gasto",
        despues={"motivo": "secreto_condo_b"},
    )

    client = APIClient()

    # Residente -> 403
    client.force_authenticate(user=res_a)
    r_forb = client.get("/api/auditoria/", HTTP_X_CONDOMINIO_ID=str(condo_a.id))
    assert r_forb.status_code == 403

    # Junta -> 200, solo eventos de Condo A
    client.force_authenticate(user=junta_a)
    r_junta = client.get("/api/auditoria/", HTTP_X_CONDOMINIO_ID=str(condo_a.id))
    assert r_junta.status_code == 200
    assert r_junta.data["count"] == 1
    assert r_junta.data["results"][0]["accion"] == "aprobar_pago"

    # Admin A con filtro por acción + verificación de propietario_telefono en /inmuebles/
    client.force_authenticate(user=admin_a)
    r_filt = client.get("/api/auditoria/?accion=anular_gasto", HTTP_X_CONDOMINIO_ID=str(condo_a.id))
    assert r_filt.status_code == 200
    assert r_filt.data["count"] == 0

    r_inm = client.get("/api/inmuebles/", HTTP_X_CONDOMINIO_ID=str(condo_a.id))
    assert r_inm.status_code == 200
    assert r_inm.data[0]["propietario_telefono"] == "+58 414 1112233"
