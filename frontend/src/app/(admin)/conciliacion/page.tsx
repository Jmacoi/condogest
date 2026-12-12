"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  XCircle,
  Clock,
  FileImage,
  ExternalLink,
  Download,
  AlertCircle,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, METODO_LABELS } from "@/lib/format";
import type { Pago } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Label, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";

type FiltroEstado = "por_validar" | "aprobado" | "rechazado" | "todos";

export default function ConciliacionPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [pagos, setPagos] = useState<Pago[]>([]);
  const [filtro, setFiltro] = useState<FiltroEstado>("por_validar");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [downloadingRecibo, setDownloadingRecibo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal rechazo
  const [rejectOpen, setRejectOpen] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");

  const loadPagos = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const url = filtro === "todos" ? "/pagos/" : `/pagos/?estado=${filtro}`;
      const res = await api.get<Pago[]>(url, { signal });
      if (signal?.aborted) return;
      setPagos(res.data);
      setSelectedId((prev) =>
        res.data.some((p) => p.id === prev) ? prev : (res.data[0]?.id ?? null)
      );
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los pagos.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId, filtro]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadPagos(controller.signal);
    return () => controller.abort();
  }, [loadPagos]);

  async function handleDescargarRecibo(pagoId: string) {
    setDownloadingRecibo(true);
    setFeedback(null);
    try {
      await downloadProtectedFile(`/reportes/pagos/${pagoId}/recibo/`, `recibo-${pagoId}.pdf`);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo descargar el recibo PDF.") });
    } finally {
      setDownloadingRecibo(false);
    }
  }

  const selected = useMemo(
    () => pagos.find((p) => p.id === selectedId) ?? null,
    [pagos, selectedId]
  );

  async function handleAprobar(pago: Pago) {
    setProcessing(true);
    setFeedback(null);
    try {
      await api.post(`/pagos/${pago.id}/aprobar/`);
      setFeedback({
        type: "success",
        text: `Pago de ${pago.inmueble_label} (${formatMoney(pago.monto_equivalente_base, base)}) aprobado y aplicado en FIFO.`,
      });
      await loadPagos();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo aprobar el pago.") });
    } finally {
      setProcessing(false);
    }
  }

  async function handleRechazar(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !motivoRechazo.trim()) return;
    setProcessing(true);
    setFeedback(null);
    try {
      await api.post(`/pagos/${selected.id}/rechazar/`, { motivo: motivoRechazo.trim() });
      setRejectOpen(false);
      setMotivoRechazo("");
      setFeedback({ type: "success", text: `Pago de ${selected.inmueble_label} rechazado.` });
      await loadPagos();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo rechazar el pago.") });
    } finally {
      setProcessing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Bandeja de Conciliación
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Revisa comprobantes, verifica tasas BCV y aprueba o rechaza pagos reportados
          </p>
        </div>

        <div className="neu-pressed flex flex-wrap gap-1.5 rounded-2xl p-1.5">
          {(
            [
              ["por_validar", "Por validar"],
              ["aprobado", "Aprobados"],
              ["rechazado", "Rechazados"],
              ["todos", "Todos"],
            ] as [FiltroEstado, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFiltro(key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 cursor-pointer ${
                filtro === key
                  ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                  : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success"
              ? "text-[var(--neu-accent)]"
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

      {/* Split View */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Lista izquierda */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle>Pagos ({pagos.length})</CardTitle>
            <CardDescription>Selecciona un pago para inspeccionar su comprobante</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando pagos...</p>
            ) : pagos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">Bandeja vacía</p>
                <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">No hay pagos en este estado.</p>
              </div>
            ) : (
              pagos.map((p) => {
                const isSelected = p.id === selected?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full rounded-2xl p-4 text-left transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2 ${
                      isSelected
                        ? "neu-pressed"
                        : "bg-[var(--neu-bg)] shadow-[var(--neu-elevation-sm)] hover:shadow-[var(--neu-elevation-md)]"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p
                          className={`font-semibold truncate ${
                            isSelected ? "text-[var(--neu-accent)]" : "text-[var(--neu-text-primary)]"
                          }`}
                        >
                          {p.inmueble_label}
                        </p>
                        <p className="text-xs text-[var(--neu-text-secondary)]">{METODO_LABELS[p.metodo]}</p>
                      </div>
                      <Badge
                        variant={
                          p.estado === "aprobado" ? "success" : p.estado === "rechazado" ? "danger" : "warning"
                        }
                        className="shrink-0"
                      >
                        {p.estado === "por_validar"
                          ? "Por validar"
                          : p.estado === "aprobado"
                            ? "Aprobado"
                            : "Rechazado"}
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex items-baseline justify-between gap-2">
                      <span className="text-xs text-[var(--neu-text-secondary)] font-mono truncate">
                        Ref: {p.referencia || "S/R"} • {p.fecha_pago}
                      </span>
                      <span className="text-sm font-bold tabular-nums text-[var(--neu-text-primary)] shrink-0">
                        {formatMoney(p.monto_equivalente_base, base)}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>

        {/* Inspector derecho */}
        <Card className="lg:col-span-7">
          {!selected ? (
            <CardContent className="flex h-96 flex-col items-center justify-center text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-text-secondary)]">
                <Clock className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                Selecciona un pago para revisar
              </p>
            </CardContent>
          ) : (
            <>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <CardTitle className="text-lg">{selected.inmueble_label}</CardTitle>
                    <CardDescription>
                      Reportado por {selected.usuario_reporta_nombre || selected.usuario_reporta_email} el{" "}
                      {selected.fecha_pago}
                    </CardDescription>
                  </div>
                  <Badge
                    variant={
                      selected.estado === "aprobado"
                        ? "success"
                        : selected.estado === "rechazado"
                          ? "danger"
                          : "warning"
                    }
                  >
                    {selected.estado === "por_validar"
                      ? "Pendiente de validación"
                      : selected.estado === "aprobado"
                        ? "Aprobado"
                        : "Rechazado"}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* Resumen financiero */}
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="neu-pressed rounded-2xl p-4">
                    <p className="text-xs text-[var(--neu-text-secondary)]">Monto Original</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[var(--neu-text-primary)]">
                      {formatMoney(selected.monto_original, selected.moneda_original)}
                    </p>
                  </div>
                  <div className="neu-pressed rounded-2xl p-4">
                    <p className="text-xs text-[var(--neu-text-secondary)]">Factor BCV Aplicado</p>
                    <p className="mt-1 text-base font-mono font-semibold tabular-nums text-[var(--neu-text-primary)]">
                      {selected.tasa_aplicada}
                    </p>
                  </div>
                  <div className="neu-pressed rounded-2xl p-4">
                    <p className="text-xs font-medium text-[var(--neu-accent)]">Equivalente Base ({base})</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[var(--neu-accent)]">
                      {formatMoney(selected.monto_equivalente_base, base)}
                    </p>
                  </div>
                </div>

                <div className="neu-pressed grid gap-3 rounded-2xl p-4 text-sm sm:grid-cols-2">
                  <div>
                    <span className="text-xs text-[var(--neu-text-secondary)]">Método de pago</span>
                    <p className="font-semibold text-[var(--neu-text-primary)]">{METODO_LABELS[selected.metodo]}</p>
                  </div>
                  <div>
                    <span className="text-xs text-[var(--neu-text-secondary)]">Número de referencia</span>
                    <p className="font-mono font-semibold text-[var(--neu-text-primary)]">
                      {selected.referencia || "Sin referencia"}
                    </p>
                  </div>
                  {selected.motivo_rechazo && (
                    <div className="sm:col-span-2 pt-2">
                      <span className="text-xs font-semibold text-[var(--neu-danger)]">Motivo de rechazo</span>
                      <p className="text-sm text-[var(--neu-danger)]">{selected.motivo_rechazo}</p>
                    </div>
                  )}
                </div>

                {/* Comprobante */}
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    Comprobante Adjunto
                  </p>
                  {selected.comprobante_img_url ? (
                    <div className="neu-pressed overflow-hidden rounded-2xl p-2.5">
                      <img
                        src={selected.comprobante_img_url}
                        alt={`Comprobante de pago ${selected.referencia}`}
                        className="max-h-72 w-full rounded-xl object-contain"
                      />
                      <div className="flex justify-end px-2 pt-2.5 pb-1">
                        <a
                          href={selected.comprobante_img_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
                        >
                          Abrir imagen original <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="neu-pressed flex items-center gap-2.5 rounded-2xl p-4 text-xs text-[var(--neu-text-secondary)]">
                      <FileImage className="h-4 w-4 shrink-0" />
                      <span>Este pago no tiene imagen de comprobante adjunta.</span>
                    </div>
                  )}
                </div>

                {/* Acciones */}
                <div className="flex flex-wrap justify-end gap-3 pt-2">
                  {selected.estado === "por_validar" && (
                    <>
                      <Button
                        variant="destructive"
                        onClick={() => {
                          setMotivoRechazo("");
                          setRejectOpen(true);
                        }}
                        disabled={processing}
                      >
                        <XCircle className="h-4 w-4" />
                        Rechazar
                      </Button>
                      <Button
                        variant="primary"
                        onClick={() => handleAprobar(selected)}
                        disabled={processing}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        {processing ? "Procesando..." : "Aprobar Pago"}
                      </Button>
                    </>
                  )}
                  {selected.estado === "aprobado" && (
                    <Button
                      variant="outline"
                      disabled={downloadingRecibo}
                      onClick={() => handleDescargarRecibo(selected.id)}
                    >
                      <Download className="h-4 w-4" />
                      {downloadingRecibo ? "Descargando..." : "Descargar Recibo PDF"}
                    </Button>
                  )}
                </div>
              </CardContent>
            </>
          )}
        </Card>
      </div>

      {/* Modal Rechazar */}
      <Dialog
        open={rejectOpen}
        onClose={() => setRejectOpen(false)}
        title="Rechazar Pago Reportado"
        description="Indica el motivo del rechazo para notificar al residente y dejar registro en auditoría."
      >
        <form onSubmit={handleRechazar} className="space-y-4">
          <div>
            <Label htmlFor="motivo-rechazo">Motivo de rechazo *</Label>
            <Textarea
              id="motivo-rechazo"
              required
              value={motivoRechazo}
              onChange={(e) => setMotivoRechazo(e.target.value)}
              placeholder="Ej. Referencia no localizada en estado de cuenta bancario..."
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setRejectOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={processing || !motivoRechazo.trim()}>
              {processing ? "Rechazando..." : "Confirmar Rechazo"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

