from decimal import Decimal
from unittest.mock import patch

import pytest
from django.core import mail
from django.db import connection
from django.utils import timezone
from rest_framework.test import APIClient

from apps.condominios.models import Condominio, Inmueble, Moneda
from apps.core.notificaciones import notificar_aviso_emitido
from apps.finanzas.models import AvisoCobro, Periodo
from apps.usuarios.models import MiembroCondominio, Rol, Usuario


@pytest.mark.django_db
def test_configuracion_correo_cifrada_switches_prueba_y_reenvio():
    mail.outbox.clear()
    hoy = timezone.localdate()
    admin = Usuario.objects.create_user(email="cfg_admin@ejemplo.ve", password="ClaveSegura#2026!", email_verificado=True)
    residente = Usuario.objects.create_user(email="cfg_res@ejemplo.ve", password="ClaveSegura#2026!")
    condo = Condominio.objects.create(nombre="Condo Correo", rif="J-94000001-1", moneda_base=Moneda.USD)
    MiembroCondominio.objects.create(usuario=admin, condominio=condo, rol=Rol.ADMINISTRADOR, activo=True)
    MiembroCondominio.objects.create(usuario=residente, condominio=condo, rol=Rol.PROPIETARIO, activo=True)

    inm = Inmueble.objects.create(
        condominio=condo, torre_o_zona="Torre A", identificador="1-A", alicuota=Decimal("100.00000"), propietario=residente
    )
    periodo = Periodo.objects.create(condominio=condo, anio=hoy.year, mes=hoy.month, estado=Periodo.Estado.EMITIDO)
    aviso = AvisoCobro.objects.create(
        condominio=condo,
        inmueble=inm,
        periodo=periodo,
        numero_recibo="202612-0001",
        monto_total_base=Decimal("100.00"),
        fecha_vencimiento=hoy,
    )

    client = APIClient()

    # Residente no puede acceder -> 403
    client.force_authenticate(user=residente)
    assert client.get("/api/correo/configuracion/", HTTP_X_CONDOMINIO_ID=str(condo.id)).status_code == 403
    assert client.post("/api/correo/probar/", HTTP_X_CONDOMINIO_ID=str(condo.id)).status_code == 403

    # Admin configura correo con secretos cifrados y desactiva envío automático al emitir
    client.force_authenticate(user=admin)
    r_put = client.put(
        "/api/correo/configuracion/",
        {
            "proveedor": "sistema",
            "nombre_remitente": "Admin Condo Correo",
            "correo_respuesta": "soporte@condocorreo.ve",
            "api_key": "re_secreto_123456",
            "smtp_password": "smtp_pass_supersecreta",
            "enviar_aviso_al_emitir": False,
            "enviar_recibo_al_aprobar": True,
            "adjuntar_pdf": True,
        },
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_put.status_code == 200, r_put.data
    assert r_put.data["tiene_api_key"] is True
    assert r_put.data["tiene_smtp_password"] is True
    assert "api_key_cifrada" not in r_put.data
    assert "smtp_password_cifrada" not in r_put.data

    # Verifica cifrado AES-256 en BD
    uid_param = str(condo.id).replace("-", "") if connection.vendor == "sqlite" else str(condo.id)
    with connection.cursor() as cur:
        cur.execute(
            "SELECT api_key_cifrada, smtp_password_cifrada FROM core_configuracioncorreo WHERE condominio_id = %s",
            [uid_param],
        )
        row = cur.fetchone()
    assert row is not None
    assert "re_secreto_123456" not in row[0]
    assert "smtp_pass_supersecreta" not in row[1]

    # Switch enviar_aviso_al_emitir=False impide envío automático
    assert notificar_aviso_emitido(aviso) == 0
    assert len(mail.outbox) == 0

    # Correo de prueba funciona
    r_test = client.post(
        "/api/correo/probar/",
        {"email_destino": "prueba@ejemplo.ve"},
        format="json",
        HTTP_X_CONDOMINIO_ID=str(condo.id),
    )
    assert r_test.status_code == 200, r_test.data
    assert len(mail.outbox) == 1
    assert "prueba@ejemplo.ve" in mail.outbox[0].to

    # Reenvío manual de aviso PDF (con mock de generación PDF)
    mail.outbox.clear()
    with patch("apps.core.notificaciones._generar_pdf_aviso_seguro", return_value=("aviso.pdf", b"%PDF-1.4", "application/pdf")):
        r_send = client.post(
            f"/api/reportes/avisos/{aviso.id}/enviar-correo/",
            HTTP_X_CONDOMINIO_ID=str(condo.id),
        )
    assert r_send.status_code == 200, r_send.data
    assert len(mail.outbox) == 1
    assert "cfg_res@ejemplo.ve" in mail.outbox[0].to
    assert len(mail.outbox[0].attachments) == 1
