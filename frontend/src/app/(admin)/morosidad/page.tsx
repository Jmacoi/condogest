"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Send,
  MailCheck,
  FileText,
  Settings2,
  CheckCircle2,
  AlertCircle,
  Clock,
  MessageCircle,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { buildWhatsAppCobranzaUrl, formatMoney } from "@/lib/format";
import type {
  HistorialNotificacion,
  Inmueble,
  NotificarMorososResult,
  PoliticaCobranza,
  TasasSnapshot,
} from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input, Label, Textarea } from "@/components/ui/input";

const TIPO_NOTIF_LABELS: Record<HistorialNotificacion["tipo"], string> = {
  aviso_emitido: "Aviso Emitido",
  recordatorio_previo: "Recordatorio Previo",
  morosidad: "Morosidad",
  pago_aprobado: "Pago Aprobado",
  pago_rechazado: "Pago Rechazado",
};

export default function CobranzaMorososPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const condoNombre = activeMembresia?.condominio.nombre ?? "Condominio";
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [politica, setPolitica] = useState<PoliticaCobranza | null>(null);
  const [historial, setHistorial] = useState<HistorialNotificacion[]>([]);
  const [tasas, setTasas] = useState<TasasSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingPolitica, setSavingPolitica] = useState(false);
  const [applyingMora, setApplyingMora] = useState(false);
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [confirmNotifAllOpen, setConfirmNotifAllOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [iRes, pRes, hRes, tRes] = await Promise.all([
        api.get<Inmueble[]>("/inmuebles/", { signal }),
        api.get<PoliticaCobranza>("/morosidad/politica/", { signal }),
        api.get<HistorialNotificacion[]>("/morosidad/historial/", { signal }),
        api.get<TasasSnapshot>("/tasas/hoy/", { signal }).catch(() => ({ data: null as TasasSnapshot | null })),
      ]);
      if (signal?.aborted) return;
      setInmuebles(iRes.data);
      setPolitica(pRes.data);
      setHistorial(hRes.data);
      setTasas(tRes.data);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar el módulo de cobranza.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const morosos = useMemo(
    () =>
      inmuebles
        .filter((i) => i.es_moroso || Number(i.deuda_base) > 0)
        .sort((a, b) => Number(b.deuda_base) - Number(a.deuda_base)),
    [inmuebles]
  );

  async function handleSavePolitica(e: React.FormEvent) {
    e.preventDefault();
    if (!politica) return;
    setSavingPolitica(true);
    setFeedback(null);
    try {
      const res = await api.put<PoliticaCobranza>("/morosidad/politica/", politica);
      setPolitica(res.data);
      setFeedback({ type: "success", text: "Política de cobranza automática guardada." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar la política.") });
    } finally {
      setSavingPolitica(false);
    }
  }

  async function handleAplicarMora() {
    setApplyingMora(true);
    setFeedback(null);
    try {
      const res = await api.post<{ aplicados: number; total_recargo_base: string; tasa_mora_mensual_pct: string }>(
        "/morosidad/aplicar-mora/",
        {}
      );
      setFeedback({
        type: "success",
        text: `Recargo por mora (${res.data.tasa_mora_mensual_pct}%) aplicado a ${res.data.aplicados} aviso(s) vencido(s). Total añadido: ${formatMoney(res.data.total_recargo_base, base)}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo aplicar el recargo por mora.") });
    } finally {
      setApplyingMora(false);
    }
  }

  async function handleNotificar(inmuebleId?: string) {
    const key = inmuebleId ?? "all";
    setSendingKey(key);
    setFeedback(null);
    try {
      const res = await api.post<NotificarMorososResult>("/morosidad/notificar/", {
        ...(inmuebleId ? { inmueble_id: inmuebleId } : {}),
        forzar: true,
      });
      const r = res.data;
      setFeedback({
        type: r.errores > 0 && r.enviados === 0 ? "error" : "success",
        text: `Notificación ejecutada: ${r.enviados} enviada(s) con factura PDF, ${r.omitidos_antispam} omitida(s), ${r.errores} error(es).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar la notificación.") });
    } finally {
      setSendingKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Cobranza y Notificación a Morosos
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Envía recordatorios por correo electrónico con el Aviso de Cobro (factura) en PDF adjunto
          </p>
        </div>
        <Button
          variant="primary"
          disabled={morosos.length === 0 || sendingKey !== null}
          onClick={() => setConfirmNotifAllOpen(true)}
        >
          <Send className="h-4 w-4" />
          {sendingKey === "all" ? "Enviando..." : `Notificar a Todos (${morosos.length})`}
        </Button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success"
              ? "text-[var(--neu-success)]"
              : "text-[var(--neu-danger)]"
          }`}
        >
          {feedback.type === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertCircle className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Lista de Morosos */}
        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Inmuebles con Saldo Pendiente ({morosos.length})</CardTitle>
            <CardDescription>
              Cada correo incluye el desglose de avisos vencidos y la factura PDF adjunta
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando morosos...</p>
            ) : morosos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center">
                <MailCheck className="mx-auto mb-2 h-7 w-7 text-[var(--neu-accent)]" />
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                  ¡No hay inmuebles morosos en este condominio!
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
                {morosos.map((inm) => (
                  <div key={inm.id} className="flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--neu-text-primary)]">
                        {inm.grupo_nombre || inm.torre_o_zona ? `${inm.grupo_nombre || inm.torre_o_zona} • ` : ""}
                        {inm.identificador}
                      </p>
                      <p className="text-xs text-[var(--neu-text-secondary)] truncate">
                        {inm.propietario_nombre || inm.propietario_email} ({inm.propietario_email})
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="text-sm font-bold tabular-nums text-[var(--neu-danger)] mr-1">
                        {formatMoney(inm.deuda_base, base)}
                      </span>
                      <a
                        href={buildWhatsAppCobranzaUrl({
                          condominioNombre: condoNombre,
                          unidad: `${inm.grupo_nombre || inm.torre_o_zona ? `${inm.grupo_nombre || inm.torre_o_zona} ` : ""}${inm.identificador}`,
                          propietarioNombre: inm.propietario_nombre,
                          deudaBase: inm.deuda_base,
                          monedaBase: base,
                          tasas,
                          telefono: inm.propietario_telefono,
                        })}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={
                          inm.propietario_telefono
                            ? `Enviar cobranza por WhatsApp a ${inm.propietario_telefono}`
                            : "Abrir WhatsApp con mensaje prellenado"
                        }
                        className="neu-button min-h-9 px-3 py-1.5 text-xs font-semibold text-[var(--neu-accent)]"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                      </a>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={sendingKey !== null}
                        onClick={() => handleNotificar(inm.id)}
                      >
                        <Send className="h-3.5 w-3.5" />
                        {sendingKey === inm.id ? "Enviando..." : "Enviar Factura PDF"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Política de Cobranza Automática */}
        <Card className="lg:col-span-5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-[var(--neu-accent)]" />
              Política Automática Diaria
            </CardTitle>
            <CardDescription>Celery ejecuta esta regla todos los días a las 09:00 AM</CardDescription>
          </CardHeader>
          <CardContent>
            {politica ? (
              <form onSubmit={handleSavePolitica} className="space-y-4">
                <label className="neu-pressed flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-medium text-[var(--neu-text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={politica.activo}
                    onChange={(e) => setPolitica({ ...politica, activo: e.target.checked })}
                    className="h-4 w-4 rounded accent-[var(--neu-accent)] cursor-pointer"
                  />
                  <span>Activar recordatorios automáticos diarios</span>
                </label>

                <label className="neu-pressed flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-medium text-[var(--neu-text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={politica.adjuntar_pdf_aviso}
                    onChange={(e) => setPolitica({ ...politica, adjuntar_pdf_aviso: e.target.checked })}
                    className="h-4 w-4 rounded accent-[var(--neu-accent)] cursor-pointer"
                  />
                  <span>Adjuntar factura (Aviso de Cobro PDF) al correo</span>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label htmlFor="pol-gracia">Días de gracia</Label>
                    <Input
                      id="pol-gracia"
                      type="number"
                      min="0"
                      max="60"
                      value={politica.dias_gracia_morosidad}
                      onChange={(e) =>
                        setPolitica({ ...politica, dias_gracia_morosidad: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="pol-freq">Anti-spam (cada X días)</Label>
                    <Input
                      id="pol-freq"
                      type="number"
                      min="1"
                      max="60"
                      value={politica.frecuencia_recordatorio_dias}
                      onChange={(e) =>
                        setPolitica({ ...politica, frecuencia_recordatorio_dias: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <Label htmlFor="pol-mora">% Mora</Label>
                    <Input
                      id="pol-mora"
                      type="number"
                      step="0.01"
                      min="0"
                      max="50"
                      value={politica.tasa_mora_mensual_pct ?? "0.00"}
                      onChange={(e) =>
                        setPolitica({ ...politica, tasa_mora_mensual_pct: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="pol-pp-pct">% Pronto Pago</Label>
                    <Input
                      id="pol-pp-pct"
                      type="number"
                      step="0.01"
                      min="0"
                      max="50"
                      value={politica.descuento_pronto_pago_pct ?? "0.00"}
                      onChange={(e) =>
                        setPolitica({ ...politica, descuento_pronto_pago_pct: e.target.value })
                      }
                    />
                  </div>
                  <div>
                    <Label htmlFor="pol-pp-dia">Día límite</Label>
                    <Input
                      id="pol-pp-dia"
                      type="number"
                      min="0"
                      max="28"
                      value={politica.dias_pronto_pago ?? 0}
                      onChange={(e) =>
                        setPolitica({ ...politica, dias_pronto_pago: Number(e.target.value) })
                      }
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="pol-msg">Mensaje personalizado (opcional)</Label>
                  <Textarea
                    id="pol-msg"
                    value={politica.mensaje_personalizado}
                    onChange={(e) => setPolitica({ ...politica, mensaje_personalizado: e.target.value })}
                    placeholder="Ej. Recuerde que puede pagar vía Pago Móvil o Zelle..."
                  />
                </div>

                <div className="flex flex-col gap-2.5">
                  <Button type="submit" variant="primary" className="w-full" disabled={savingPolitica}>
                    {savingPolitica ? "Guardando..." : "Guardar Política"}
                  </Button>
                  {Number(politica.tasa_mora_mensual_pct ?? 0) > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full"
                      disabled={applyingMora}
                      onClick={handleAplicarMora}
                    >
                      {applyingMora
                        ? "Aplicando recargo..."
                        : `Aplicar Recargo de Mora (${politica.tasa_mora_mensual_pct}%) a Vencidos`}
                    </Button>
                  )}
                </div>
              </form>
            ) : (
              <p className="text-sm text-[var(--neu-text-secondary)]">Cargando configuración...</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Historial de Envíos */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-[var(--neu-text-secondary)]" />
            Historial de Notificaciones ({historial.length})
          </CardTitle>
          <CardDescription>Registro auditable de correos enviados con control anti-spam</CardDescription>
        </CardHeader>
        <CardContent>
          {historial.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no se han enviado notificaciones en este condominio.
            </div>
          ) : (
            <ResponsiveTable caption="Historial de notificaciones de morosidad enviadas">
              <thead>
                <tr className="text-xs uppercase text-[var(--neu-text-secondary)]">
                  <th scope="col" className="py-2.5 pr-3">Fecha</th>
                  <th scope="col" className="py-2.5 pr-3">Inmueble</th>
                  <th scope="col" className="hidden md:table-cell py-2.5 pr-4">Destinatario</th>
                  <th scope="col" className="hidden sm:table-cell py-2.5 pr-4">Tipo</th>
                  <th scope="col" className="hidden sm:table-cell py-2.5 pr-4">PDF</th>
                  <th scope="col" className="py-2.5 text-right">Estado</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                  {historial.map((h) => (
                    <tr key={h.id}>
                      <td className="py-3 pr-3 text-xs text-[var(--neu-text-secondary)] whitespace-nowrap">
                        {new Date(h.creado_en).toLocaleDateString("es-VE")}
                      </td>
                      <td className="py-3 pr-3">
                        <p className="font-semibold text-[var(--neu-text-primary)]">{h.inmueble_label || "—"}</p>
                        <p className="text-[11px] text-[var(--neu-text-secondary)] md:hidden truncate max-w-[150px]">
                          {h.destinatario_email}
                        </p>
                      </td>
                      <td className="hidden md:table-cell py-3 pr-4 text-xs text-[var(--neu-text-secondary)]">{h.destinatario_email}</td>
                      <td className="hidden sm:table-cell py-3 pr-4">
                        <Badge variant="default">{TIPO_NOTIF_LABELS[h.tipo] ?? h.tipo}</Badge>
                      </td>
                      <td className="hidden sm:table-cell py-3 pr-4">
                        {h.adjunto_pdf ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--neu-accent)] whitespace-nowrap">
                            <FileText className="h-3.5 w-3.5" /> Adjunto
                          </span>
                        ) : (
                          <span className="text-xs text-[var(--neu-text-secondary)]">—</span>
                        )}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <Badge variant={h.estado === "enviado" ? "success" : "danger"}>
                          {h.estado === "enviado" ? "Enviado" : "Fallido"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
            </ResponsiveTable>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirmNotifAllOpen}
        onClose={() => setConfirmNotifAllOpen(false)}
        onConfirm={async () => {
          setConfirmNotifAllOpen(false);
          await handleNotificar();
        }}
        title="Confirmar Cobranza Masiva"
        description={`Se enviará un correo de recordatorio de saldo pendiente (con factura PDF adjunta si aplica) a los ${morosos.length} inmuebles morosos.`}
        confirmLabel={`Enviar a ${morosos.length} Morosos`}
        variant="primary"
        loading={sendingKey === "all"}
      />
    </div>
  );
}
