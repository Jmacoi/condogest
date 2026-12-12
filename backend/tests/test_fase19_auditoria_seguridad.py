import io
from datetime import date
from decimal import Decimal

import pytest
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from openpyxl import Workbook
from rest_framework.test import APIClient

from apps.condominios.importador import importar_inmuebles
from apps.condominios.models import Condominio, CuentaBancariaCondominio, Inmueble, Moneda
from apps.core.notificaciones import _validar_smtp_host_publico
from apps.finanzas.models import TasaCambio
from apps.pagos.models import Pago
from apps.pagos.services import aprobar_pago, reportar_pago
from apps.reportes.excel import _sanitizar_celda
from apps.usuarios.demo import crear_entorno_demo
from apps.usuarios.models import MiembroCondominio, Rol, Usuario

pytestmark = pytest.mark.django_db

PWD = "ClaveFuerte#2026!"


def _client(email: str, password: str = PWD, condominio_id=None) -> APIClient:
    c = APIClient()
    r = c.post("/api/auth/login/", {"email": email, "password": password}, format="json")
    assert r.status_code == 200, r.data
    c.credentials(HTTP_AUTHORIZATION=f"Bearer {r.data['access']}")
    if condominio_id:
        c.defaults["HTTP_X_CONDOMINIO_ID"] = str(condominio_id)
    return c


def test_b1_crear_residente_directo_no_secuestra_cuenta_cross_tenant(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_PROVIDER = "smtp"

    condo_a = Condominio.objects.create(nombre="Condo A", rif="J-51000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Condo B", rif="J-51000002-2", moneda_base=Moneda.USD)
    admin_a = Usuario.objects.create_user(email="adm.a.f19@test.ve", password=PWD, nombre_completo="Admin A")
    admin_b = Usuario.objects.create_user(email="adm.b.f19@test.ve", password=PWD, nombre_completo="Admin B Original")
    MiembroCondominio.objects.create(usuario=admin_a, condominio=condo_a, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=admin_b, condominio=condo_b, rol=Rol.ADMINISTRADOR)

    inm_a = Inmueble.objects.create(
        condominio=condo_a, torre_o_zona="A", identificador="1-A", alicuota=Decimal("100.00000")
    )

    cli_a = _client("adm.a.f19@test.ve", PWD, condo_a.id)
    r = cli_a.post(
        "/api/residentes/crear-directo/",
        {
            "inmueble_id": str(inm_a.id),
            "nombre_completo": "Nombre Atacante",
            "email": "adm.b.f19@test.ve",
            "password": "OtraClave#Maliciosa99!",
            "rol": "propietario",
        },
        format="json",
    )
    assert r.status_code == 201, r.data
    assert r.data["password_temporal"] is None

    admin_b.refresh_from_db()
    assert admin_b.nombre_completo == "Admin B Original"
    assert admin_b.check_password(PWD) is True
    assert admin_b.check_password("OtraClave#Maliciosa99!") is False


def test_b2_codigo_invitacion_entropia_y_bloqueo_stub_ajeno(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_PROVIDER = "smtp"

    condo_a = Condominio.objects.create(nombre="Parque Uno", rif="J-52000001-1", moneda_base=Moneda.USD)
    condo_b = Condominio.objects.create(nombre="Parque Dos", rif="J-52000002-2", moneda_base=Moneda.USD)
    # 4 prefijo + '-' + 8 sufijo = 13 caracteres
    assert len(condo_a.codigo_invitacion.split("-")[1]) == 8

    stub_b = Usuario.objects.create(email="stub.condo.b@test.ve", nombre_completo="Stub B")
    stub_b.set_unusable_password()
    stub_b.save()
    MiembroCondominio.objects.create(usuario=stub_b, condominio=condo_b, rol=Rol.PROPIETARIO)

    inm_a = Inmueble.objects.create(
        condominio=condo_a, torre_o_zona="T", identificador="9-Z", alicuota=Decimal("100.00000")
    )
    pub = APIClient()
    r = pub.post(
        f"/api/auth/unirse/{condo_a.codigo_invitacion}/",
        {
            "inmueble_id": str(inm_a.id),
            "nombre_completo": "Atacante",
            "email": "stub.condo.b@test.ve",
            "password": PWD,
        },
        format="json",
    )
    assert r.status_code == 400
    stub_b.refresh_from_db()
    assert stub_b.has_usable_password() is False


def test_b3_demo_no_contamina_bcv_ni_envia_correos(settings):
    settings.EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
    settings.EMAIL_PROVIDER = "smtp"
    hoy = timezone.localdate()

    # Tasa BCV real preexistente de ayer (ej. fin de semana)
    ayer = hoy - timezone.timedelta(days=1)
    TasaCambio.objects.create(fecha=ayer, moneda="USD", fuente="BCV", tasa_ves=Decimal("91.2500"))
    TasaCambio.objects.create(fecha=ayer, moneda="EUR", fuente="BCV", tasa_ves=Decimal("98.5000"))

    mail.outbox.clear()
    u = Usuario.objects.create_user(email="nuevo.demo@test.ve", password=PWD, nombre_completo="Nuevo")
    crear_entorno_demo(u)

    # No debe haberse insertado la tasa falsa 52.4800 de hoy
    assert not TasaCambio.objects.filter(fecha=hoy, moneda="USD", tasa_ves=Decimal("52.4800")).exists()
    assert len(mail.outbox) == 0


def test_b4_f1_deuda_inicial_bloquea_solvencia_amortiza_pago_y_muestra_cuentas():
    hoy = timezone.localdate()
    TasaCambio.objects.create(fecha=hoy, moneda="USD", fuente="BCV", tasa_ves=Decimal("60.0000"))
    TasaCambio.objects.create(fecha=hoy, moneda="EUR", fuente="BCV", tasa_ves=Decimal("65.0000"))

    condo = Condominio.objects.create(nombre="Torre Deuda", rif="J-53000001-1", moneda_base=Moneda.USD)
    admin = Usuario.objects.create_user(email="adm.f19@test.ve", password=PWD, nombre_completo="Admin")
    vecino = Usuario.objects.create_user(email="vec.f19@test.ve", password=PWD, nombre_completo="Vecino")
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO)

    CuentaBancariaCondominio.objects.create(
        condominio=condo,
        banco_o_plataforma="Banco Mercantil",
        tipo=CuentaBancariaCondominio.TipoCuenta.PAGO_MOVIL,
        titular="Condo Torre Deuda",
        titular_documento="J-53000001-1",
        numero_o_dato="0414-5550101",
        nota_interna="NO EXPONER AL RESIDENTE",
        activa=True,
    )

    inm = Inmueble.objects.create(
        condominio=condo,
        torre_o_zona="A",
        identificador="2-A",
        alicuota=Decimal("100.00000"),
        propietario=vecino,
        deuda_inicial_base=Decimal("100.00"),
        moroso_manual=False,
    )

    cli_vec = _client("vec.f19@test.ve", PWD, condo.id)
    cli_adm = _client("adm.f19@test.ve", PWD, condo.id)

    # Portal residente refleja deuda_inicial_base, solvente=False y expone cuentas bancarias sin nota_interna
    r_res = cli_vec.get("/api/residente/resumen/")
    assert r_res.status_code == 200
    assert r_res.data["deuda_total_base"] == "100.00"
    assert r_res.data["inmuebles"][0]["solvente"] is False
    assert len(r_res.data["cuentas_bancarias"]) == 1
    assert "nota_interna" not in r_res.data["cuentas_bancarias"][0]

    # Dashboard incluye deuda_inicial_base e inmueble moroso
    r_dash = cli_adm.get("/api/dashboard/")
    assert r_dash.status_code == 200
    assert r_dash.data["deuda_total_base"] == "100.00"
    assert r_dash.data["inmuebles_morosos"] == 1

    # Solvencia bloqueada por deuda_inicial_base
    r_solv = cli_vec.get(f"/api/reportes/inmuebles/{inm.id}/solvencia/")
    assert r_solv.status_code == 400

    # Aprobar pago de 120 USD amortiza los 100 de deuda_inicial_base y deja 20 en saldo_a_favor_base
    pago = reportar_pago(
        inmueble=inm,
        usuario=vecino,
        fecha_pago=hoy,
        metodo=Pago.Metodo.ZELLE,
        moneda_original="USD",
        monto_original=Decimal("120.00"),
        referencia="Z-AMORT-001",
    )
    aprobar_pago(pago.id, admin, notificar=False)
    inm.refresh_from_db()
    assert inm.deuda_inicial_base == Decimal("0.00")
    assert inm.saldo_a_favor_base == Decimal("20.00")


def test_b6_b7_b11_b14_uploads_ssrf_excel_y_miembro_importador():
    hoy = timezone.localdate()
    TasaCambio.objects.create(fecha=hoy, moneda="USD", fuente="BCV", tasa_ves=Decimal("60.0000"))

    condo = Condominio.objects.create(nombre="Torre Sec", rif="J-54000001-1", moneda_base=Moneda.USD)
    admin = Usuario.objects.create_user(email="adm.sec@test.ve", password=PWD, nombre_completo="Admin Sec")
    vecino = Usuario.objects.create_user(email="vec.sec@test.ve", password=PWD, nombre_completo="Vec Sec")
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR)
    MiembroCondominio.objects.create(usuario=vecino, condominio=condo, rol=Rol.PROPIETARIO)

    inm = Inmueble.objects.create(
        condominio=condo, torre_o_zona="B", identificador="1-A", alicuota=Decimal("50.00000"), propietario=vecino
    )

    # B6: Rechazar archivo .html o extensión engañosa en comprobante de pago
    cli_vec = _client("vec.sec@test.ve", PWD, condo.id)
    bad_html = SimpleUploadedFile("xss.html", b"<script>alert(1)</script>", content_type="text/html")
    r_bad = cli_vec.post(
        "/api/pagos/",
        {
            "inmueble": str(inm.id),
            "fecha_pago": str(hoy),
            "metodo": "zelle",
            "moneda_original": "USD",
            "monto_original": "50.00",
            "referencia": "XSS-001",
            "comprobante": bad_html,
        },
        format="multipart",
    )
    assert r_bad.status_code == 400

    fake_png = SimpleUploadedFile("fake.png", b"NOT A REAL PNG HEADER", content_type="image/png")
    r_fake = cli_vec.post(
        "/api/pagos/",
        {
            "inmueble": str(inm.id),
            "fecha_pago": str(hoy),
            "metodo": "zelle",
            "moneda_original": "USD",
            "monto_original": "50.00",
            "referencia": "XSS-002",
            "comprobante": fake_png,
        },
        format="multipart",
    )
    assert r_fake.status_code == 400

    # B7: Bloqueo anti-SSRF en SMTP
    for bad_host in ("127.0.0.1", "localhost", "169.254.169.254", "10.0.0.5", "192.168.1.1"):
        with pytest.raises(ValueError):
            _validar_smtp_host_publico(bad_host)

    # B14: Sanitización contra Excel Formula Injection
    assert _sanitizar_celda("=CMD|' /C calc'!A0").startswith("'")
    assert _sanitizar_celda("+1+1").startswith("'")
    assert _sanitizar_celda("Texto normal") == "Texto normal"

    # B11: importar_inmuebles crea MiembroCondominio automáticamente
    wb = Workbook()
    ws = wb.active
    ws.append(["torre_o_zona", "identificador", "alicuota", "propietario_email", "propietario_nombre", "saldo_a_favor_inicial"])
    ws.append(["C", "5-A", 50, "importado.f19@test.ve", "Importado F19", 0])
    buf = io.BytesIO()
    wb.save(buf)
    buf.seek(0)
    assert importar_inmuebles(condo, buf, admin) == 1
    u_imp = Usuario.objects.get(email="importado.f19@test.ve")
    assert MiembroCondominio.objects.filter(usuario=u_imp, condominio=condo, rol=Rol.PROPIETARIO, activo=True).exists()
