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
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal rechazo
  const [rejectOpen, setRejectOpen] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");

  const loadPagos = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const url = filtro === "todos" ? "/pagos/" : `/pagos/?estado=${filtro}`;
      const res = await api.get<Pago[]>(url);
      setPagos(res.data);
      setSelectedId((prev) =>
        res.data.some((p) => p.id === prev) ? prev : (res.data[0]?.id ?? null)
      );
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los pagos.") });
    } finally {
      setLoading(false);
    }
  }, [condoId, filtro]);

  useEffect(() => {
    void loadPagos();
  }, [loadPagos]);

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
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Bandeja de Conciliación</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Revisa comprobantes, verifica tasas BCV y aprueba o rechaza pagos reportados
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 p-1">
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
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                filtro === key
                  ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                  : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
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
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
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
          <CardContent className="space-y-2">
            {loading ? (
              <p className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Cargando pagos...</p>
            ) : pagos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-10 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Bandeja vacía</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">No hay pagos en este estado.</p>
              </div>
            ) : (
              pagos.map((p) => {
                const isSelected = p.id === selected?.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedId(p.id)}
                    className={`w-full rounded-xl border p-3.5 text-left transition-all cursor-pointer ${
                      isSelected
                        ? "border-slate-900 bg-slate-900/5 ring-1 ring-slate-900 dark:border-slate-200 dark:bg-slate-800/80 dark:ring-slate-200"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/40 dark:hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900 dark:text-slate-100">{p.inmueble_label}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">{METODO_LABELS[p.metodo]}</p>
                      </div>
                      <Badge
                        variant={
                          p.estado === "aprobado" ? "success" : p.estado === "rechazado" ? "danger" : "warning"
                        }
                      >
                        {p.estado === "por_validar"
                          ? "Por validar"
                          : p.estado === "aprobado"
                            ? "Aprobado"
                            : "Rechazado"}
                      </Badge>
                    </div>
                    <div className="mt-2.5 flex items-baseline justify-between">
                      <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        Ref: {p.referencia || "S/R"} • {p.fecha_pago}
                      </span>
                      <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-slate-100">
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
            <CardContent className="flex h-96 flex-col items-center justify-center text-center text-slate-500">
              <Clock className="h-8 w-8 text-slate-300 mb-2" />
              <p className="text-sm font-medium text-slate-700">Selecciona un pago para revisar</p>
            </CardContent>
          ) : (
            <>
              <CardHeader className="border-b border-slate-100">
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

              <CardContent className="space-y-5 pt-5">
                {/* Resumen financiero */}
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 p-3.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Monto Original</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatMoney(selected.monto_original, selected.moneda_original)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 p-3.5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Factor BCV Aplicado</p>
                    <p className="mt-1 text-base font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                      {selected.tasa_aplicada}
                    </p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800/70 dark:bg-emerald-950/50 p-3.5">
                    <p className="text-xs text-emerald-700 dark:text-emerald-300">Equivalente Base ({base})</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-emerald-900 dark:text-emerald-100">
                      {formatMoney(selected.monto_equivalente_base, base)}
                    </p>
                  </div>
                </div>

                <div className="grid gap-2 text-sm sm:grid-cols-2 rounded-xl border border-slate-200 dark:border-slate-800 p-4">
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Método de pago</span>
                    <p className="font-medium text-slate-900 dark:text-slate-100">{METODO_LABELS[selected.metodo]}</p>
                  </div>
                  <div>
                    <span className="text-xs text-slate-500 dark:text-slate-400">Número de referencia</span>
                    <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">{selected.referencia || "Sin referencia"}</p>
                  </div>
                  {selected.motivo_rechazo && (
                    <div className="sm:col-span-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <span className="text-xs text-rose-600 dark:text-rose-400 font-medium">Motivo de rechazo</span>
                      <p className="text-sm text-rose-800 dark:text-rose-200">{selected.motivo_rechazo}</p>
                    </div>
                  )}
                </div>

                {/* Comprobante */}
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Comprobante Adjunto
                  </p>
                  {selected.comprobante_img_url ? (
                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
                      <img
                        src={selected.comprobante_img_url}
                        alt={`Comprobante de pago ${selected.referencia}`}
                        className="max-h-72 w-full object-contain bg-slate-100 dark:bg-slate-950"
                      />
                      <div className="flex justify-end border-t border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 px-3 py-2">
                        <a
                          href={selected.comprobante_img_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
                        >
                          Abrir imagen original <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2 rounded-xl border border-dashed border-slate-200 dark:border-slate-700 p-4 text-xs text-slate-500 dark:text-slate-400">
                      <FileImage className="h-4 w-4 text-slate-400 dark:text-slate-500" />
                      <span>Este pago no tiene imagen de comprobante adjunta.</span>
                    </div>
                  )}
                </div>

                {/* Acciones */}
                <div className="flex flex-wrap justify-end gap-3 border-t border-slate-100 dark:border-slate-800 pt-4">
                  {selected.estado === "por_validar" && (
                    <>
                      <Button
                        variant="outline"
                        className="border-rose-200 text-rose-700 hover:bg-rose-50 hover:text-rose-800 dark:border-rose-800/70 dark:text-rose-300 dark:hover:bg-rose-950/50"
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
                      onClick={() =>
                        downloadProtectedFile(`/reportes/pagos/${selected.id}/recibo/`, `recibo-${selected.id}.pdf`)
                      }
                    >
                      <Download className="h-4 w-4" />
                      Descargar Recibo PDF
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

