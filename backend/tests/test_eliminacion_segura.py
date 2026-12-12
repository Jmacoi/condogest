import re
from datetime import date
from decimal import Decimal

import pytest
from django.core import mail
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.finanzas.models import AvisoCobro, Periodo
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db

PWD = "ClaveSegura2026!"


def _client(email: str, condominio_id=None) -> APIClient:
    c = APIClient()
    r = c.post("/api/auth/login/", {"email": email, "password": PWD}, format="json")
    assert r.status_code == 200, r.data
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
    if condominio_id:
        c.defaults["HTTP_X_CONDOMINIO_ID"] = str(condominio_id)
    return c


def test_eliminar_inmueble_seguro_y_condominio_con_otp(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_PROVIDER = "smtp"

    condo = Condominio.objects.create(nombre="Edificio Prueba", rif="J-99887766-1", moneda_base=Moneda.USD)
    admin = Usuario.objects.create_user(email="adm.del@test.ve", password=PWD, nombre_completo="Admin Del")
    vecino = Usuario.objects.create_user(email="vec.del@test.ve", password=PWD, nombre_completo="Vecino Del")
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO)

    inm_libre = Inmueble.objects.create(
        condominio=condo, torre_o_zona="A", identificador="1-A", alicuota=Decimal("50.00000"), propietario=vecino
    )
    inm_con_aviso = Inmueble.objects.create(
        condominio=condo, torre_o_zona="A", identificador="1-B", alicuota=Decimal("50.00000"), propietario=vecino
    )
    periodo = Periodo.objects.create(condominio=condo, anio=2026, mes=12, estado=Periodo.Estado.EMITIDO)
    AvisoCobro.objects.create(
        condominio=condo,
        inmueble=inm_con_aviso,
        periodo=periodo,
        numero_recibo="202612-0001",
        fecha_vencimiento=date(2026, 12, 20),
        monto_total_base=Decimal("100.00"),
    )

    cli_adm = _client("adm.del@test.ve", condo.id)
    cli_vec = _client("vec.del@test.ve", condo.id)

    # 1. Residente no puede borrar inmuebles ni condominios (403)
    assert cli_vec.delete(f"/api/inmuebles/{inm_libre.id}/").status_code == 403
    assert cli_vec.post(f"/api/condominios/{condo.id}/solicitar-eliminacion/").status_code == 403
    assert cli_vec.post(f"/api/condominios/{condo.id}/eliminar/", {"codigo": "123456"}, format="json").status_code == 403

    # 2. Admin NO puede borrar inmueble con avisos contables (400)
    r_block = cli_adm.delete(f"/api/inmuebles/{inm_con_aviso.id}/")
    assert r_block.status_code == 400
    assert Inmueble.objects.filter(pk=inm_con_aviso.id).exists()

    # 3. Admin SÍ puede borrar inmueble sin avisos ni pagos (200)
    r_ok = cli_adm.delete(f"/api/inmuebles/{inm_libre.id}/")
    assert r_ok.status_code == 200
    assert not Inmueble.objects.filter(pk=inm_libre.id).exists()

    # 4. Eliminar condominio exige OTP enviado por correo
    r_no_otp = cli_adm.post(f"/api/condominios/{condo.id}/eliminar/", {"codigo": "000000"}, format="json")
    assert r_no_otp.status_code == 400

    mail.outbox.clear()
    r_req = cli_adm.post(f"/api/condominios/{condo.id}/solicitar-eliminacion/")
    assert r_req.status_code == 200, r_req.data
    assert len(mail.outbox) == 1
    match = re.search(r"\b(\d{6})\b", mail.outbox[0].body)
    assert match is not None
    codigo = match.group(1)

    # Código incorrecto falla
    wrong = "000000" if codigo != "000000" else "111111"
    assert cli_adm.post(f"/api/condominios/{condo.id}/eliminar/", {"codigo": wrong}, format="json").status_code == 400

    # Código correcto desactiva el condominio y libera el RIF
    r_del = cli_adm.post(f"/api/condominios/{condo.id}/eliminar/", {"codigo": codigo}, format="json")
    assert r_del.status_code == 200, r_del.data
    assert r_del.data["usuario"]["membresias"] == []
    condo.refresh_from_db()
    assert condo.activo is False
    assert condo.rif != "J-99887766-1"
