import base64
import ipaddress
import json
import logging
import os
import socket
import sys
import threading
import urllib.request
from datetime import timedelta
from decimal import Decimal
from email.utils import parseaddr
from html import escape

from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.db import close_old_connections, transaction
from django.db.models import Q
from django.utils import timezone

from apps.core.models import ConfiguracionCorreo, HistorialNotificacion, PoliticaCobranza
from apps.core.money import q2

logger = logging.getLogger(__name__)


def _post_json(url: str, headers: dict, payload: dict) -> None:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={
            "Content-Type": "application/json",
            "User-Agent": "condogest/1.0",
            **headers,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        raw_bytes = resp.read()
        raw_body = raw_bytes.decode("utf-8", errors="replace") if isinstance(raw_bytes, (bytes, bytearray)) else ""
        if resp.status >= 400:
            raise RuntimeError(f"Error HTTP {resp.status} enviando correo a {url}: {raw_body[:200]}")
        if raw_body.strip().startswith("{"):
            try:
                parsed = json.loads(raw_body)
                if isinstance(parsed, dict) and parsed.get("ok") is False:
                    raise RuntimeError(f"Proveedor de correo rechazó el envío: {parsed.get('error', raw_body[:200])}")
            except json.JSONDecodeError:
                pass


def _validar_smtp_host_publico(host: str) -> str:
    """B7: Bloquea direcciones privadas/loopback/link-local (anti-SSRF) en SMTP propio."""
    clean = (host or "").strip().lower()
    if not clean or clean in ("localhost", "localhost.localdomain") or clean.endswith(".local"):
        raise ValueError("Servidor SMTP no permitido: usa un host público válido.")
    try:
        ip_literal = ipaddress.ip_address(clean)
        if not ip_literal.is_global:
            raise ValueError("Servidor SMTP no permitido: no se aceptan direcciones IP privadas o locales.")
        return clean
    except ValueError as exc:
        if "no permitido" in str(exc):
            raise
    try:
        infos = socket.getaddrinfo(clean, None, proto=socket.IPPROTO_TCP)
    except OSError:
        raise ValueError("No se pudo resolver el servidor SMTP especificado.")
    for info in infos:
        ip_obj = ipaddress.ip_address(info[4][0])
        if not ip_obj.is_global:
            raise ValueError("Servidor SMTP no permitido: resuelve a una dirección de red privada o interna.")
    return clean


def enviar_correo(
    destinatarios: list[str],
    asunto: str,
    texto: str,
    html: str,
    adjuntos: list[tuple[str, bytes, str]] | None = None,
    remitente: str | None = None,
    reply_to: list[str] | None = None,
) -> int:
    """Envía un correo usando Resend, Brevo, SendGrid, Gmail Webhook o SMTP/console, con soporte de adjuntos PDF."""
    destinos = sorted({d.strip().lower() for d in destinatarios if d and d.strip()})
    if not destinos:
        return 0

    provider = getattr(settings, "EMAIL_PROVIDER", "console").lower()
    remitente = remitente or getattr(settings, "DEFAULT_FROM_EMAIL", "CondoGest <no-reply@condogest.ve>")
    adjuntos = adjuntos or []

    if provider == "gmail_webhook":
        webhook_url = getattr(settings, "GMAIL_WEBHOOK_URL", "").strip()
        webhook_token = getattr(settings, "GMAIL_WEBHOOK_TOKEN", "").strip()
        if not webhook_url:
            raise ValueError("GMAIL_WEBHOOK_URL no está configurado.")
        sender_name, _ = parseaddr(remitente)
        payload = {
            "token": webhook_token,
            "name": sender_name or "CondoGest",
            "to": ",".join(destinos),
            "subject": asunto,
            "text": texto,
            "html": html,
            "attachments": [
                {
                    "filename": nombre,
                    "mimeType": mimetype,
                    "content": base64.b64encode(contenido).decode("ascii"),
                }
                for nombre, contenido, mimetype in adjuntos
            ],
        }
        _post_json(webhook_url, {}, payload)
        return len(destinos)

    if provider == "brevo":
        api_key = getattr(settings, "BREVO_API_KEY", "")
        if not api_key:
            raise ValueError("BREVO_API_KEY no está configurado.")
        sender_name, sender_email = parseaddr(remitente)
        sender_email = sender_email or remitente.strip()
        payload = {
            "sender": {"name": sender_name or "CondoGest", "email": sender_email},
            "to": [{"email": d} for d in destinos],
            "subject": asunto,
            "textContent": texto,
            "htmlContent": html,
        }
        if adjuntos:
            payload["attachment"] = [
                {"name": nombre, "content": base64.b64encode(contenido).decode("ascii")}
                for nombre, contenido, _ in adjuntos
            ]
        _post_json(
            "https://api.brevo.com/v3/smtp/email",
            {"api-key": api_key, "accept": "application/json"},
            payload,
        )
        return len(destinos)

    if provider == "resend":
        api_key = getattr(settings, "RESEND_API_KEY", "")
        if not api_key:
            raise ValueError("RESEND_API_KEY no está configurado.")
        payload: dict = {
            "from": remitente,
            "to": destinos,
            "subject": asunto,
            "text": texto,
            "html": html,
        }
        if reply_to:
            payload["reply_to"] = reply_to[0]
        if adjuntos:
            payload["attachments"] = [
                {"filename": nombre, "content": base64.b64encode(contenido).decode("ascii")}
                for nombre, contenido, _ in adjuntos
            ]
        _post_json("https://api.resend.com/emails", {"Authorization": f"Bearer {api_key}"}, payload)
        return len(destinos)

    if provider == "sendgrid":
        api_key = getattr(settings, "SENDGRID_API_KEY", "")
        if not api_key:
            raise ValueError("SENDGRID_API_KEY no está configurado.")
        sender_name, sender_email = parseaddr(remitente)
        sender_email = sender_email or remitente.strip()
        from_obj = {"email": sender_email}
        if sender_name:
            from_obj["name"] = sender_name
        payload = {
            "personalizations": [{"to": [{"email": d} for d in destinos]}],
            "from": from_obj,
            "subject": asunto,
            "content": [
                {"type": "text/plain", "value": texto},
                {"type": "text/html", "value": html},
            ],
        }
        if reply_to:
            payload["reply_to"] = {"email": reply_to[0]}
        if adjuntos:
            payload["attachments"] = [
                {
                    "content": base64.b64encode(contenido).decode("ascii"),
                    "type": mimetype,
                    "filename": nombre,
                }
                for nombre, contenido, mimetype in adjuntos
            ]
        _post_json("https://api.sendgrid.com/v3/mail/send", {"Authorization": f"Bearer {api_key}"}, payload)
        return len(destinos)

    # Default: smtp / console (Django EmailBackend)
    msg = EmailMultiAlternatives(asunto, texto, remitente, destinos, reply_to=reply_to)
    msg.attach_alternative(html, "text/html")
    for nombre, contenido, mimetype in adjuntos:
        msg.attach(nombre, contenido, mimetype)
    msg.send(fail_silently=False)
    return len(destinos)


def _portal_url() -> str:
    base_url = getattr(settings, "FRONTEND_URL", "http://localhost:3000").rstrip("/")
    return f"{base_url}/portal"


def _wrap_html(titulo: str, condominio_nombre: str, cuerpo_html: str) -> str:
    portal = escape(_portal_url())
    return (
        "<!DOCTYPE html><html lang='es'><body style='font-family:Arial,sans-serif;background:#f8fafc;"
        "color:#0f172a;padding:24px;margin:0;'>"
        "<div style='max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;"
        "border-radius:12px;overflow:hidden;'>"
        "<div style='background:#0f172a;color:#ffffff;padding:18px 24px;'>"
        f"<p style='margin:0;font-size:12px;opacity:0.8;'>{escape(condominio_nombre)}</p>"
        f"<h2 style='margin:4px 0 0;font-size:18px;'>{escape(titulo)}</h2>"
        "</div>"
        f"<div style='padding:24px;font-size:14px;line-height:1.55;'>{cuerpo_html}"
        "<p style='margin:24px 0 8px;'>"
        f"<a href='{portal}' style='display:inline-block;background:#059669;color:#ffffff;"
        "text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600;'>"
        "Ir al Portal del Residente</a></p>"
        "<p style='margin:16px 0 0;font-size:12px;color:#64748b;'>"
        "Este es un mensaje automático generado por CondoGest.</p>"
        "</div></div></body></html>"
    )


def _destinatarios_inmueble(inmueble, extra_email=None) -> list[str]:
    correos = []
    if inmueble.propietario_id and inmueble.propietario.email:
        correos.append(inmueble.propietario.email)
    if inmueble.inquilino_id and inmueble.inquilino.email:
        correos.append(inmueble.inquilino.email)
    if extra_email:
        correos.append(extra_email)
    return sorted({c.strip().lower() for c in correos if c and c.strip()})


def _generar_pdf_aviso_seguro(aviso) -> tuple[str, bytes, str] | None:
    try:
        from apps.reportes.pdf import aviso_pdf

        raw = aviso_pdf(aviso)
        return (f"aviso-{aviso.numero_recibo}.pdf", raw, "application/pdf")
    except Exception as exc:
        logger.warning("No se pudo adjuntar PDF del aviso %s: %s", aviso.numero_recibo, exc)
        return None


def obtener_configuracion_correo(condominio) -> ConfiguracionCorreo:
    cfg, _ = ConfiguracionCorreo.objects.get_or_create(condominio=condominio)
    return cfg


def enviar_correo_condominio(
    condominio,
    destinatarios: list[str],
    asunto: str,
    texto: str,
    html: str,
    adjuntos: list[tuple[str, bytes, str]] | None = None,
) -> int:
    """Envía un correo respetando la ConfiguracionCorreo del condominio (sistema, Resend propio o SMTP propio)."""
    destinos = sorted({d.strip().lower() for d in destinatarios if d and d.strip()})
    if not destinos:
        return 0

    cfg = obtener_configuracion_correo(condominio)
    adjuntos = adjuntos or []
    base_from = cfg.remitente_personalizado.strip() or getattr(
        settings, "DEFAULT_FROM_EMAIL", "CondoGest <no-reply@condogest.ve>"
    )
    if cfg.nombre_remitente.strip() and "<" not in base_from:
        remitente = f"{cfg.nombre_remitente.strip()} <{base_from}>"
    else:
        remitente = base_from
    reply_to = [cfg.correo_respuesta.strip()] if cfg.correo_respuesta.strip() else None

    if cfg.proveedor == ConfiguracionCorreo.Proveedor.RESEND and cfg.api_key_cifrada.strip():
        payload: dict = {
            "from": remitente,
            "to": destinos,
            "subject": asunto,
            "text": texto,
            "html": html,
        }
        if reply_to:
            payload["reply_to"] = reply_to[0]
        if adjuntos:
            payload["attachments"] = [
                {"filename": nombre, "content": base64.b64encode(contenido).decode("ascii")}
                for nombre, contenido, _ in adjuntos
            ]
        _post_json("https://api.resend.com/emails", {"Authorization": f"Bearer {cfg.api_key_cifrada.strip()}"}, payload)
        return len(destinos)

    if cfg.proveedor == ConfiguracionCorreo.Proveedor.SMTP and cfg.smtp_host.strip():
        host_seguro = _validar_smtp_host_publico(cfg.smtp_host.strip())
        conn = get_connection(
            backend="django.core.mail.backends.smtp.EmailBackend",
            host=host_seguro,
            port=cfg.smtp_port or 587,
            username=cfg.smtp_user.strip(),
            password=cfg.smtp_password_cifrada,
            use_tls=cfg.smtp_use_tls,
            timeout=15,
            fail_silently=False,
        )
        msg = EmailMultiAlternatives(asunto, texto, remitente, destinos, reply_to=reply_to, connection=conn)
        msg.attach_alternative(html, "text/html")
        for nombre, contenido, mimetype in adjuntos:
            msg.attach(nombre, contenido, mimetype)
        msg.send(fail_silently=False)
        return len(destinos)

    return enviar_correo(destinos, asunto, texto, html, adjuntos=adjuntos, remitente=remitente, reply_to=reply_to)


def enviar_correo_prueba(condominio, destino_email: str) -> int:
    asunto = f"[{condominio.nombre}] Correo de prueba — CondoGest"
    texto = (
        f"Hola,\n\nEste es un correo de prueba enviado desde la configuración de {condominio.nombre} en CondoGest.\n"
        "Si recibiste este mensaje, tu configuración de correo para avisos y recibos está funcionando correctamente.\n"
    )
    html = _wrap_html(
        "Correo de Prueba Exitoso",
        condominio.nombre,
        "<p>Tu configuración de correo electrónico para envío de <strong>Avisos de Cobro (PDF)</strong> y "
        "<strong>Recibos de Pago</strong> está operando correctamente.</p>",
    )
    return enviar_correo_condominio(condominio, [destino_email], asunto, texto, html)


def _generar_pdf_recibo_seguro(pago) -> tuple[str, bytes, str] | None:
    try:
        from apps.reportes.pdf import recibo_pdf

        contenido = recibo_pdf(pago)
        return (f"recibo-{pago.id}.pdf", contenido, "application/pdf")
    except Exception:
        logger.exception("No se pudo generar PDF adjunto para recibo de pago %s", pago.id)
        return None


def _registrar_historial(condominio, inmueble, aviso, tipo, destinos, adjunto_pdf, estado, error=""):
    for email in destinos:
        HistorialNotificacion.objects.create(
            condominio=condominio,
            inmueble=inmueble,
            aviso_cobro=aviso,
            tipo=tipo,
            destinatario_email=email,
            adjunto_pdf=adjunto_pdf,
            estado=estado,
            detalle_error=error[:500] if error else "",
        )


def notificar_aviso_emitido(aviso, adjuntar_pdf: bool | None = None, *, forzar: bool = False) -> int:
    from apps.reportes.pdf import fmt

    condo = aviso.condominio
    cfg = obtener_configuracion_correo(condo)
    if not forzar and not cfg.enviar_aviso_al_emitir:
        return 0
    incluir_pdf = cfg.adjuntar_pdf if adjuntar_pdf is None else adjuntar_pdf
    inm = aviso.inmueble
    base = condo.moneda_base
    saldo = aviso.monto_total_base - aviso.monto_pagado_base
    periodo_str = f"{aviso.periodo.mes:02d}/{aviso.periodo.anio}"
    vence_str = aviso.fecha_vencimiento.strftime("%d/%m/%Y")
    portal = _portal_url()

    asunto = f"[{condo.nombre}] Aviso de Cobro #{aviso.numero_recibo} ({periodo_str})"
    texto = (
        f"Estimado(a) residente de {inm},\n\n"
        f"Se ha emitido su Aviso de Cobro #{aviso.numero_recibo} correspondiente al periodo {periodo_str}.\n"
        f"- Monto total: {base} {fmt(aviso.monto_total_base)}\n"
        f"- Saldo pendiente: {base} {fmt(saldo)}\n"
        f"- Fecha de vencimiento: {vence_str}\n\n"
        f"Consulte el desglose, descargue el PDF y reporte su pago en: {portal}\n"
    )
    cuerpo_html = (
        f"<p>Estimado(a) residente de <strong>{escape(str(inm))}</strong>,</p>"
        f"<p>Se ha emitido el aviso de cobro del periodo <strong>{escape(periodo_str)}</strong>:</p>"
        "<table style='width:100%;border-collapse:collapse;margin:12px 0;background:#f8fafc;"
        "border-radius:8px;'>"
        f"<tr><td style='padding:8px 12px;color:#475569;'>N° Recibo</td>"
        f"<td style='padding:8px 12px;text-align:right;font-weight:600;'>#{escape(aviso.numero_recibo)}</td></tr>"
        f"<tr><td style='padding:8px 12px;color:#475569;'>Monto Total</td>"
        f"<td style='padding:8px 12px;text-align:right;font-weight:600;'>{escape(base)} {fmt(aviso.monto_total_base)}</td></tr>"
        f"<tr><td style='padding:8px 12px;color:#475569;'>Saldo Pendiente</td>"
        f"<td style='padding:8px 12px;text-align:right;font-weight:700;color:#0f172a;'>{escape(base)} {fmt(saldo)}</td></tr>"
        f"<tr><td style='padding:8px 12px;color:#475569;'>Vencimiento</td>"
        f"<td style='padding:8px 12px;text-align:right;'>{escape(vence_str)}</td></tr>"
        "</table>"
    )
    html = _wrap_html(f"Aviso de Cobro #{aviso.numero_recibo}", condo.nombre, cuerpo_html)
    adjuntos = []
    if incluir_pdf:
        pdf_item = _generar_pdf_aviso_seguro(aviso)
        if pdf_item:
            adjuntos.append(pdf_item)
    destinos = _destinatarios_inmueble(inm)
    try:
        enviados = enviar_correo_condominio(condo, destinos, asunto, texto, html, adjuntos=adjuntos)
        _registrar_historial(
            condo, inm, aviso, HistorialNotificacion.Tipo.AVISO_EMITIDO, destinos, bool(adjuntos), HistorialNotificacion.Estado.ENVIADO
        )
        return enviados
    except Exception as exc:
        _registrar_historial(
            condo, inm, aviso, HistorialNotificacion.Tipo.AVISO_EMITIDO, destinos, bool(adjuntos), HistorialNotificacion.Estado.FALLIDO, error=str(exc)
        )
        raise


def notificar_pago_aprobado(pago, *, forzar: bool = False) -> int:
    from apps.reportes.pdf import fmt

    condo = pago.condominio
    cfg = obtener_configuracion_correo(condo)
    if not forzar and not cfg.enviar_recibo_al_aprobar:
        return 0
    inm = pago.inmueble
    base = condo.moneda_base
    portal = _portal_url()
    aplicaciones = list(pago.aplicaciones.select_related("aviso_cobro__periodo"))
    detalle_txt = "\n".join(
        f"  * Aviso #{a.aviso_cobro.numero_recibo} ({a.aviso_cobro.periodo.mes:02d}/{a.aviso_cobro.periodo.anio}): "
        f"{base} {fmt(a.monto_aplicado_base)}"
        for a in aplicaciones
    ) or "  * Abonado a saldo a favor."
    detalle_html = "".join(
        f"<li>Aviso #{escape(a.aviso_cobro.numero_recibo)} "
        f"({a.aviso_cobro.periodo.mes:02d}/{a.aviso_cobro.periodo.anio}): "
        f"<strong>{escape(base)} {fmt(a.monto_aplicado_base)}</strong></li>"
        for a in aplicaciones
    ) or "<li>Abonado a saldo a favor del inmueble.</li>"

    ref = pago.referencia or "Sin referencia"
    asunto = f"[{condo.nombre}] Pago Aprobado - {inm} (Ref: {ref})"
    texto = (
        f"Su pago para {inm} ha sido APROBADO y conciliado.\n\n"
        f"- Referencia: {ref}\n"
        f"- Monto original: {pago.moneda_original} {fmt(pago.monto_original)}\n"
        f"- Equivalente aplicado: {base} {fmt(pago.monto_equivalente_base)}\n"
        f"- Distribución:\n{detalle_txt}\n\n"
        f"Descargue su recibo PDF en: {portal}\n"
    )
    cuerpo_html = (
        f"<p>Su pago para <strong>{escape(str(inm))}</strong> ha sido "
        "<span style='color:#059669;font-weight:700;'>APROBADO</span> y conciliado:</p>"
        "<ul>"
        f"<li>Referencia: <strong>{escape(ref)}</strong></li>"
        f"<li>Monto reportado: <strong>{escape(pago.moneda_original)} {fmt(pago.monto_original)}</strong></li>"
        f"<li>Equivalente aplicado: <strong>{escape(base)} {fmt(pago.monto_equivalente_base)}</strong></li>"
        "</ul>"
        f"<p style='margin-bottom:4px;font-weight:600;'>Avisos aplicados:</p><ul>{detalle_html}</ul>"
    )
    html = _wrap_html("Pago Aprobado", condo.nombre, cuerpo_html)
    extra = pago.usuario_reporta.email if pago.usuario_reporta_id else None
    destinos = _destinatarios_inmueble(inm, extra_email=extra)
    adjuntos = []
    if cfg.adjuntar_pdf:
        pdf_item = _generar_pdf_recibo_seguro(pago)
        if pdf_item:
            adjuntos.append(pdf_item)
    try:
        enviados = enviar_correo_condominio(condo, destinos, asunto, texto, html, adjuntos=adjuntos)
        _registrar_historial(
            condo, inm, None, HistorialNotificacion.Tipo.PAGO_APROBADO, destinos, bool(adjuntos), HistorialNotificacion.Estado.ENVIADO
        )
        return enviados
    except Exception as exc:
        _registrar_historial(
            condo, inm, None, HistorialNotificacion.Tipo.PAGO_APROBADO, destinos, bool(adjuntos), HistorialNotificacion.Estado.FALLIDO, error=str(exc)
        )
        raise


def notificar_pago_rechazado(pago, *, forzar: bool = False) -> int:
    from apps.reportes.pdf import fmt

    condo = pago.condominio
    cfg = obtener_configuracion_correo(condo)
    if not forzar and not cfg.notificar_pago_rechazado:
        return 0
    inm = pago.inmueble
    portal = _portal_url()
    ref = pago.referencia or "Sin referencia"
    motivo = pago.motivo_rechazo or "No especificado"

    asunto = f"[{condo.nombre}] Pago Rechazado - {inm} (Ref: {ref})"
    texto = (
        f"Su reporte de pago para {inm} fue RECHAZADO por la administración.\n\n"
        f"- Referencia: {ref}\n"
        f"- Monto reportado: {pago.moneda_original} {fmt(pago.monto_original)}\n"
        f"- Motivo de rechazo: {motivo}\n\n"
        f"Puede verificar los datos y reportar un nuevo comprobante en: {portal}\n"
    )
    cuerpo_html = (
        f"<p>Su reporte de pago para <strong>{escape(str(inm))}</strong> fue "
        "<span style='color:#dc2626;font-weight:700;'>RECHAZADO</span>.</p>"
        "<ul>"
        f"<li>Referencia: <strong>{escape(ref)}</strong></li>"
        f"<li>Monto reportado: <strong>{escape(pago.moneda_original)} {fmt(pago.monto_original)}</strong></li>"
        "</ul>"
        "<div style='background:#fef2f2;border:1px solid #fecaca;border-radius:8px;padding:12px;color:#991b1b;'>"
        f"<strong>Motivo:</strong> {escape(motivo)}</div>"
    )
    html = _wrap_html("Pago Rechazado", condo.nombre, cuerpo_html)
    extra = pago.usuario_reporta.email if pago.usuario_reporta_id else None
    destinos = _destinatarios_inmueble(inm, extra_email=extra)
    try:
        enviados = enviar_correo_condominio(condo, destinos, asunto, texto, html)
        _registrar_historial(
            condo, inm, None, HistorialNotificacion.Tipo.PAGO_RECHAZADO, destinos, False, HistorialNotificacion.Estado.ENVIADO
        )
        return enviados
    except Exception as exc:
        _registrar_historial(
            condo, inm, None, HistorialNotificacion.Tipo.PAGO_RECHAZADO, destinos, False, HistorialNotificacion.Estado.FALLIDO, error=str(exc)
        )
        raise


def obtener_politica_cobranza(condominio) -> PoliticaCobranza:
    politica, _ = PoliticaCobranza.objects.get_or_create(condominio=condominio)
    return politica


def notificar_morosidad_inmueble(
    inmueble,
    avisos_pendientes: list,
    politica: PoliticaCobranza | None = None,
    forzar: bool = False,
) -> dict:
    """Envía recordatorio de morosidad con las facturas (avisos PDF) adjuntas, respetando ventana anti-spam."""
    from apps.reportes.pdf import fmt

    condo = inmueble.condominio
    politica = politica or obtener_politica_cobranza(condo)
    destinos = _destinatarios_inmueble(inmueble)
    deuda_inicial = inmueble.deuda_inicial_base or Decimal("0")
    tiene_mora_manual = bool(inmueble.moroso_manual or deuda_inicial > Decimal("0"))
    if not destinos or (not avisos_pendientes and not tiene_mora_manual):
        return {"enviado": False, "omitido": True, "motivo": "sin_destinatarios_o_avisos"}

    if not forzar and politica.frecuencia_recordatorio_dias > 0:
        limite = timezone.now() - timedelta(days=politica.frecuencia_recordatorio_dias)
        reciente = HistorialNotificacion.objects.filter(
            condominio=condo,
            inmueble=inmueble,
            tipo=HistorialNotificacion.Tipo.MOROSIDAD,
            estado=HistorialNotificacion.Estado.ENVIADO,
            creado_en__gte=limite,
        ).exists()
        if reciente:
            return {"enviado": False, "omitido": True, "motivo": "antispam"}

    base = condo.moneda_base
    deuda_avisos = sum((a.monto_total_base - a.monto_pagado_base for a in avisos_pendientes), Decimal("0"))
    deuda_total = q2(deuda_avisos + deuda_inicial)
    portal = _portal_url()

    filas_txt = "\n".join(
        f"  * Aviso #{a.numero_recibo} ({a.periodo.mes:02d}/{a.periodo.anio}) — "
        f"Vencido: {a.fecha_vencimiento.strftime('%d/%m/%Y')} — Saldo: {base} {fmt(a.monto_total_base - a.monto_pagado_base)}"
        for a in avisos_pendientes
    )
    if deuda_inicial > Decimal("0"):
        linea_ini = f"  * Saldo inicial / deuda acumulada — Saldo: {base} {fmt(deuda_inicial)}"
        filas_txt = f"{filas_txt}\n{linea_ini}" if filas_txt else linea_ini
    if not filas_txt:
        filas_txt = "  * Inmueble marcado con saldo pendiente por la administración."

    filas_html = "".join(
        f"<tr><td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;'>#{escape(a.numero_recibo)} "
        f"({a.periodo.mes:02d}/{a.periodo.anio})</td>"
        f"<td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;'>{a.fecha_vencimiento.strftime('%d/%m/%Y')}</td>"
        f"<td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;'>"
        f"{escape(base)} {fmt(a.monto_total_base - a.monto_pagado_base)}</td></tr>"
        for a in avisos_pendientes
    )
    if deuda_inicial > Decimal("0"):
        filas_html += (
            "<tr><td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;'>Saldo inicial / acumulado</td>"
            "<td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;'>Vencido</td>"
            f"<td style='padding:6px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:600;'>"
            f"{escape(base)} {fmt(deuda_inicial)}</td></tr>"
        )
    if not filas_html:
        filas_html = (
            "<tr><td colspan='3' style='padding:8px 10px;color:#475569;'>"
            "Saldo pendiente registrado por la administración.</td></tr>"
        )

    extra_msg = politica.mensaje_personalizado.strip()
    extra_txt = f"\nMensaje de la administración:\n{extra_msg}\n" if extra_msg else ""
    extra_html = (
        f"<div style='margin:14px 0;padding:12px;background:#fffbeb;border:1px solid #fde68a;"
        f"border-radius:8px;color:#92400e;'>{escape(extra_msg)}</div>"
        if extra_msg
        else ""
    )

    asunto = f"[{condo.nombre}] Recordatorio de Saldo Pendiente — {inmueble} ({base} {fmt(deuda_total)})"
    texto = (
        f"Estimado(a) residente de {inmueble},\n\n"
        f"Le recordamos que presenta un saldo pendiente total de {base} {fmt(deuda_total)} "
        f"correspondiente a {len(avisos_pendientes)} aviso(s) de cobro:\n\n"
        f"{filas_txt}\n"
        f"{extra_txt}\n"
        f"Adjuntamos la factura (Aviso de Cobro en PDF) para su referencia. "
        f"Puede consultar el equivalente al día en Bs. y reportar su pago en: {portal}\n"
    )
    cuerpo_html = (
        f"<p>Estimado(a) residente de <strong>{escape(str(inmueble))}</strong>,</p>"
        f"<p>Le recordamos que mantiene un saldo pendiente total de "
        f"<strong style='color:#dc2626;'>{escape(base)} {fmt(deuda_total)}</strong>:</p>"
        "<table style='width:100%;border-collapse:collapse;margin:12px 0;font-size:13px;'>"
        "<thead><tr style='background:#f1f5f9;text-align:left;'>"
        "<th style='padding:8px 10px;'>Aviso / Periodo</th>"
        "<th style='padding:8px 10px;'>Vencimiento</th>"
        "<th style='padding:8px 10px;text-align:right;'>Saldo</th></tr></thead>"
        f"<tbody>{filas_html}</tbody></table>"
        f"{extra_html}"
        "<p style='font-size:13px;color:#475569;'>Adjuntamos en este correo su(s) factura(s) en PDF.</p>"
    )
    html = _wrap_html("Recordatorio de Morosidad", condo.nombre, cuerpo_html)

    adjuntos = []
    if politica.adjuntar_pdf_aviso:
        for aviso in avisos_pendientes[:3]:
            item = _generar_pdf_aviso_seguro(aviso)
            if item:
                adjuntos.append(item)

    aviso_ref = avisos_pendientes[0] if avisos_pendientes else None
    try:
        enviar_correo_condominio(condo, destinos, asunto, texto, html, adjuntos=adjuntos)
        _registrar_historial(
            condo,
            inmueble,
            aviso_ref,
            HistorialNotificacion.Tipo.MOROSIDAD,
            destinos,
            bool(adjuntos),
            HistorialNotificacion.Estado.ENVIADO,
        )
        return {"enviado": True, "omitido": False, "adjunto_pdf": bool(adjuntos)}
    except Exception as exc:
        _registrar_historial(
            condo,
            inmueble,
            aviso_ref,
            HistorialNotificacion.Tipo.MOROSIDAD,
            destinos,
            bool(adjuntos),
            HistorialNotificacion.Estado.FALLIDO,
            error=str(exc),
        )
        return {"enviado": False, "omitido": False, "error": str(exc)}


def ejecutar_cobranza_condominio(
    condominio,
    inmueble_ids: list[str] | None = None,
    forzar: bool = False,
    fecha=None,
) -> dict:
    from apps.condominios.models import Inmueble
    from apps.finanzas.models import AvisoCobro

    hoy = fecha or timezone.localdate()
    politica = obtener_politica_cobranza(condominio)
    if not forzar and not politica.activo:
        return {"procesados": 0, "enviados": 0, "omitidos_antispam": 0, "errores": 0}

    qs = (
        AvisoCobro.objects.filter(
            condominio=condominio,
            estado__in=[AvisoCobro.Estado.PENDIENTE, AvisoCobro.Estado.PARCIAL],
        )
        .select_related("condominio", "inmueble__propietario", "inmueble__inquilino", "periodo")
        .prefetch_related("detalles")
        .order_by("periodo__anio", "periodo__mes")
    )
    if inmueble_ids:
        qs = qs.filter(inmueble_id__in=inmueble_ids)
    if not forzar:
        corte = hoy - timedelta(days=politica.dias_gracia_morosidad)
        qs = qs.filter(fecha_vencimiento__lte=corte)

    por_inmueble: dict = {}
    for aviso in qs:
        por_inmueble.setdefault(aviso.inmueble_id, (aviso.inmueble, []))[1].append(aviso)

    # También incluir inmuebles marcados como morosos manuales o con deuda inicial aunque no tengan aviso emitido
    inm_manuales = Inmueble.objects.filter(
        condominio=condominio
    ).filter(Q(moroso_manual=True) | Q(deuda_inicial_base__gt=0)).select_related(
        "condominio", "propietario", "inquilino"
    )
    if inmueble_ids:
        inm_manuales = inm_manuales.filter(id__in=inmueble_ids)
    for inm in inm_manuales:
        por_inmueble.setdefault(inm.id, (inm, []))

    enviados = 0
    omitidos = 0
    errores = 0
    for inmueble, avisos_list in por_inmueble.values():
        res = notificar_morosidad_inmueble(inmueble, avisos_list, politica=politica, forzar=forzar)
        if res.get("enviado"):
            enviados += 1
        elif res.get("omitido"):
            omitidos += 1
        else:
            errores += 1

    return {
        "procesados": len(por_inmueble),
        "enviados": enviados,
        "omitidos_antispam": omitidos,
        "errores": errores,
    }


def _despachar(task, *args) -> None:
    # En entornos sin worker Celery (ej. Render Free con CACHE_BACKEND=locmem), ejecutar en hilo daemon
    if (
        os.getenv("CACHE_BACKEND") == "locmem"
        and os.getenv("DB_ENGINE") != "sqlite"
        and "pytest" not in sys.modules
    ):
        def _run():
            close_old_connections()
            try:
                task(*args)
            except Exception as exc:
                logger.warning("Error ejecutando tarea en segundo plano %s: %s", getattr(task, "name", task), exc)
            finally:
                close_old_connections()

        threading.Thread(target=_run, daemon=True).start()
        return
    try:
        task.delay(*args)
    except Exception as exc:  # pragma: no cover - fallback cuando no hay broker Redis activo
        logger.warning("No se pudo encolar tarea %s: %s", getattr(task, "name", task), exc)


def encolar_tarea(task, *args) -> None:
    """Encola una tarea Celery solo tras confirmar la transacción en PostgreSQL."""
    transaction.on_commit(lambda: _despachar(task, *args))
