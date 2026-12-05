import json
import logging
import urllib.request
from html import escape

from django.conf import settings
from django.core.mail import EmailMultiAlternatives
from django.db import transaction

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
    with urllib.request.urlopen(req, timeout=15) as resp:
        if resp.status >= 400:
            raise RuntimeError(f"Error HTTP {resp.status} enviando correo a {url}")


def enviar_correo(destinatarios: list[str], asunto: str, texto: str, html: str) -> int:
    """Envía un correo usando Resend, SendGrid o el backend SMTP/console de Django."""
    destinos = sorted({d.strip().lower() for d in destinatarios if d and d.strip()})
    if not destinos:
        return 0

    provider = getattr(settings, "EMAIL_PROVIDER", "console").lower()
    remitente = getattr(settings, "DEFAULT_FROM_EMAIL", "CondoGest <no-reply@condogest.ve>")

    if provider == "resend":
        api_key = getattr(settings, "RESEND_API_KEY", "")
        if not api_key:
            raise ValueError("RESEND_API_KEY no está configurado.")
        _post_json(
            "https://api.resend.com/emails",
            {"Authorization": f"Bearer {api_key}"},
            {
                "from": remitente,
                "to": destinos,
                "subject": asunto,
                "text": texto,
                "html": html,
            },
        )
        return len(destinos)

    if provider == "sendgrid":
        api_key = getattr(settings, "SENDGRID_API_KEY", "")
        if not api_key:
            raise ValueError("SENDGRID_API_KEY no está configurado.")
        _post_json(
            "https://api.sendgrid.com/v3/mail/send",
            {"Authorization": f"Bearer {api_key}"},
            {
                "personalizations": [{"to": [{"email": d} for d in destinos]}],
                "from": {"email": remitente},
                "subject": asunto,
                "content": [
                    {"type": "text/plain", "value": texto},
                    {"type": "text/html", "value": html},
                ],
            },
        )
        return len(destinos)

    # Default: smtp / console (Django EmailBackend)
    msg = EmailMultiAlternatives(asunto, texto, remitente, destinos)
    msg.attach_alternative(html, "text/html")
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
    return correos


def notificar_aviso_emitido(aviso) -> int:
    from apps.reportes.pdf import fmt

    condo = aviso.condominio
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
    return enviar_correo(_destinatarios_inmueble(inm), asunto, texto, html)


def notificar_pago_aprobado(pago) -> int:
    from apps.reportes.pdf import fmt

    condo = pago.condominio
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
    return enviar_correo(_destinatarios_inmueble(inm, extra_email=extra), asunto, texto, html)


def notificar_pago_rechazado(pago) -> int:
    from apps.reportes.pdf import fmt

    condo = pago.condominio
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
    return enviar_correo(_destinatarios_inmueble(inm, extra_email=extra), asunto, texto, html)


def _despachar(task, *args) -> None:
    try:
        task.delay(*args)
    except Exception as exc:  # pragma: no cover - fallback cuando no hay broker Redis activo
        logger.warning("No se pudo encolar tarea %s: %s", getattr(task, "name", task), exc)


def encolar_tarea(task, *args) -> None:
    """Encola una tarea Celery solo tras confirmar la transacción en PostgreSQL."""
    transaction.on_commit(lambda: _despachar(task, *args))

