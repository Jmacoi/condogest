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
  RotateCcw,
  Landmark,
  Plus,
  Upload,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, METODO_LABELS, METODO_MONEDA } from "@/lib/format";
import type { CuentaBancariaCondominio, Inmueble, MetodoPago, Pago } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tabs } from "@/components/ui/tabs";
import { EmptyState, TableSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

type FiltroEstado = "por_validar" | "aprobado" | "rechazado" | "anulado" | "todos";

interface ExtractoMatchRow {
  fila: number;
  fecha_banco: string | null;
  referencia_banco: string;
  descripcion_banco: string;
  monto_banco: string;
  estado_match: "exacta" | "probable" | "ya_aprobado" | "sin_coincidencia";
  motivo: string;
  pago_id: string | null;
  inmueble_label: string | null;
  monto_pago: string | null;
  moneda_pago: string | null;
  referencia_pago: string | null;
  diferencia: string | null;
}

interface ExtractoResult {
  total_creditos_extracto: number;
  coincidencias_exactas: number;
  coincidencias_probables: number;
  ya_aprobados: number;
  sin_coincidencia: number;
  resultados: ExtractoMatchRow[];
}

export default function ConciliacionPage() {
  const { activeMembresia } = useAuth();
  const toast = useToast();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [pagos, setPagos] = useState<Pago[]>([]);
  const [cuentas, setCuentas] = useState<CuentaBancariaCondominio[]>([]);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [selectedCuentaId, setSelectedCuentaId] = useState<string>("");
  const [directoOpen, setDirectoOpen] = useState(false);
  const [savingDirecto, setSavingDirecto] = useState(false);
  const [directoForm, setDirectoForm] = useState({
    inmueble: "",
    metodo: "efectivo_usd" as MetodoPago,
    monto_original: "",
    fecha_pago: new Date().toISOString().slice(0, 10),
    referencia: "",
    cuenta_id: "",
  });
  const [filtro, setFiltro] = useState<FiltroEstado>("por_validar");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [downloadingRecibo, setDownloadingRecibo] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal rechazo y reverso
  const [rejectOpen, setRejectOpen] = useState(false);
  const [motivoRechazo, setMotivoRechazo] = useState("");
  const [reversarOpen, setReversarOpen] = useState(false);

  // Pre-conciliación extracto bancario (Fase 5)
  const [extractoOpen, setExtractoOpen] = useState(false);
  const [extractoFile, setExtractoFile] = useState<File | null>(null);
  const [extractoLoading, setExtractoLoading] = useState(false);
  const [extractoData, setExtractoData] = useState<ExtractoResult | null>(null);
  const [extractoSelectedIds, setExtractoSelectedIds] = useState<string[]>([]);
  const [extractoCuentaId, setExtractoCuentaId] = useState<string>("");
  const [approvingBatch, setApprovingBatch] = useState(false);

  const loadPagos = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const url = filtro === "todos" ? "/pagos/" : `/pagos/?estado=${filtro}`;
      const [res, ctaRes, inmRes] = await Promise.all([
        api.get<Pago[]>(url, { signal }),
        api.get<CuentaBancariaCondominio[]>("/cuentas-bancarias/", { signal }).catch(() => ({
          data: [] as CuentaBancariaCondominio[],
        })),
        api.get<Inmueble[]>("/inmuebles/", { signal }).catch(() => ({
          data: [] as Inmueble[],
        })),
      ]);
      if (signal?.aborted) return;
      setPagos(res.data);
      setCuentas(ctaRes.data.filter((c) => c.activa));
      setInmuebles(inmRes.data);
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

  // Preseleccionar automáticamente la cuenta bancaria que coincida con el método de pago
  useEffect(() => {
    if (!selected || cuentas.length === 0) {
      setSelectedCuentaId("");
      return;
    }
    const exacta = cuentas.find((c) => c.tipo === selected.metodo);
    setSelectedCuentaId(exacta?.id ?? cuentas[0]?.id ?? "");
  }, [selected, cuentas]);

  async function handleAprobar(pago: Pago) {
    setProcessing(true);
    setFeedback(null);
    try {
      await api.post(`/pagos/${pago.id}/aprobar/`, selectedCuentaId ? { cuenta_id: selectedCuentaId } : {});
      const msg = `Pago de ${pago.inmueble_label} (${formatMoney(pago.monto_equivalente_base, base)}) aprobado y registrado en Tesorería.`;
      setFeedback({ type: "success", text: msg });
      toast.success(msg);
      await loadPagos();
    } catch (err) {
      const msg = extractErrorMessage(err, "No se pudo aprobar el pago.");
      setFeedback({ type: "error", text: msg });
      toast.error(msg);
    } finally {
      setProcessing(false);
    }
  }

  async function handleRegistrarDirecto(e: React.FormEvent) {
    e.preventDefault();
    if (!directoForm.inmueble || !directoForm.monto_original) return;
    setSavingDirecto(true);
    setFeedback(null);
    try {
      await api.post("/pagos/directo/", {
        inmueble: directoForm.inmueble,
        metodo: directoForm.metodo,
        moneda_original: METODO_MONEDA[directoForm.metodo],
        monto_original: directoForm.monto_original,
        fecha_pago: directoForm.fecha_pago,
        referencia: directoForm.referencia.trim(),
        ...(directoForm.cuenta_id ? { cuenta_id: directoForm.cuenta_id } : {}),
      });
      setDirectoOpen(false);
      setDirectoForm((prev) => ({ ...prev, monto_original: "", referencia: "" }));
      const msg = "Pago directo registrado, aprobado y aplicado en FIFO, Tesorería y Fondo de Reserva.";
      setFeedback({ type: "success", text: msg });
      toast.success(msg);
      await loadPagos();
    } catch (err) {
      const msg = extractErrorMessage(err, "No se pudo registrar el pago directo.");
      setFeedback({ type: "error", text: msg });
      toast.error(msg);
    } finally {
      setSavingDirecto(false);
    }
  }

  async function handleReversar(motivo: string) {
    if (!selected) return;
    setProcessing(true);
    setFeedback(null);
    try {
      await api.post(`/pagos/${selected.id}/reversar/`, { motivo });
      setReversarOpen(false);
      const msg = `Pago de ${selected.inmueble_label} reversado. Avisos, Tesorería y Fondo de Reserva actualizados.`;
      setFeedback({ type: "success", text: msg });
      toast.success(msg);
      await loadPagos();
    } catch (err) {
      const msg = extractErrorMessage(err, "No se pudo reversar el pago.");
      setFeedback({ type: "error", text: msg });
      toast.error(msg);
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

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setExtractoData(null);
              setExtractoFile(null);
              setExtractoSelectedIds([]);
              setExtractoCuentaId(cuentas[0]?.id || "");
              setExtractoOpen(true);
            }}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            Importar Extracto
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setDirectoForm((prev) => ({
                ...prev,
                inmueble: prev.inmueble || inmuebles[0]?.id || "",
                cuenta_id: prev.cuenta_id || cuentas[0]?.id || "",
              }));
              setDirectoOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Pago Directo
          </Button>
          <Tabs
            ariaLabel="Filtrar pagos por estado"
            value={filtro}
            onChange={setFiltro}
            items={[
              { value: "por_validar", label: "Por validar" },
              { value: "aprobado", label: "Aprobados" },
              { value: "rechazado", label: "Rechazados" },
              { value: "anulado", label: "Reversados" },
              { value: "todos", label: "Todos" },
            ]}
          />
        </div>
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

      {/* Split View */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Lista izquierda */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle>Pagos ({pagos.length})</CardTitle>
            <CardDescription>Selecciona un pago para inspeccionar su comprobante</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {loading && pagos.length === 0 ? (
              <TableSkeleton rows={4} cols={2} />
            ) : pagos.length === 0 ? (
              <EmptyState
                title="Bandeja vacía"
                description="No hay pagos registrados en este estado."
              />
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
                  {selected.motivo_anulacion && (
                    <div className="sm:col-span-2 pt-2">
                      <span className="text-xs font-semibold text-[var(--neu-danger)]">Motivo de reverso</span>
                      <p className="text-sm text-[var(--neu-danger)]">{selected.motivo_anulacion}</p>
                    </div>
                  )}
                </div>

                {selected.estado === "por_validar" && cuentas.length > 0 && (
                  <div className="neu-subtle p-4 space-y-2">
                    <Label htmlFor="cuenta-destino-aprobar" className="mb-0 flex items-center gap-1.5 text-xs">
                      <Landmark className="h-3.5 w-3.5 text-[var(--neu-accent)]" aria-hidden="true" />
                      Cuenta bancaria destino (se sumará automáticamente a Tesorería y Fondo de Reserva)
                    </Label>
                    <Select
                      id="cuenta-destino-aprobar"
                      value={selectedCuentaId}
                      onChange={(e) => setSelectedCuentaId(e.target.value)}
                    >
                      {cuentas.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.banco_o_plataforma} — {c.titular}
                        </option>
                      ))}
                    </Select>
                  </div>
                )}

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
                    <>
                      <Button
                        variant="destructive"
                        disabled={processing}
                        onClick={() => setReversarOpen(true)}
                      >
                        <RotateCcw className="h-4 w-4" aria-hidden="true" />
                        Reversar Pago
                      </Button>
                      <Button
                        variant="outline"
                        disabled={downloadingRecibo}
                        onClick={() => handleDescargarRecibo(selected.id)}
                      >
                        <Download className="h-4 w-4" aria-hidden="true" />
                        {downloadingRecibo ? "Descargando..." : "Descargar Recibo PDF"}
                      </Button>
                    </>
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
      {/* Modal Registrar Pago Directo (Taquilla / Efectivo / Banco directo) */}
      <Dialog
        open={directoOpen}
        onClose={() => setDirectoOpen(false)}
        title="Registrar Pago Directo"
        description="Aplica el pago inmediatamente en FIFO, Tesorería y Fondo de Reserva sin pasar por revisión ni cooldown."
      >
        <form onSubmit={handleRegistrarDirecto} className="space-y-4">
          <div>
            <Label htmlFor="pd-inm">Inmueble *</Label>
            <Select
              id="pd-inm"
              required
              value={directoForm.inmueble}
              onChange={(e) => setDirectoForm({ ...directoForm, inmueble: e.target.value })}
            >
              <option value="">Selecciona una unidad...</option>
              {inmuebles.map((i) => (
                <option key={i.id} value={i.id}>
                  {`${i.torre_o_zona ? `${i.torre_o_zona} ` : ""}${i.identificador}`} (Deuda: {formatMoney(i.deuda_base, base)})
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pd-metodo">Método *</Label>
              <Select
                id="pd-metodo"
                value={directoForm.metodo}
                onChange={(e) => setDirectoForm({ ...directoForm, metodo: e.target.value as MetodoPago })}
              >
                {(Object.keys(METODO_LABELS) as MetodoPago[]).map((m) => (
                  <option key={m} value={m}>
                    {METODO_LABELS[m]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pd-fecha">Fecha *</Label>
              <Input
                id="pd-fecha"
                type="date"
                required
                value={directoForm.fecha_pago}
                onChange={(e) => setDirectoForm({ ...directoForm, fecha_pago: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="pd-monto">Monto ({METODO_MONEDA[directoForm.metodo]}) *</Label>
              <Input
                id="pd-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={directoForm.monto_original}
                onChange={(e) => setDirectoForm({ ...directoForm, monto_original: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label htmlFor="pd-ref">Referencia (opcional)</Label>
              <Input
                id="pd-ref"
                value={directoForm.referencia}
                onChange={(e) => setDirectoForm({ ...directoForm, referencia: e.target.value })}
                placeholder="Ej. TAQUILLA-01"
              />
            </div>
          </div>
          {cuentas.length > 0 && (
            <div>
              <Label htmlFor="pd-cuenta">Cuenta bancaria destino (Tesorería)</Label>
              <Select
                id="pd-cuenta"
                value={directoForm.cuenta_id}
                onChange={(e) => setDirectoForm({ ...directoForm, cuenta_id: e.target.value })}
              >
                <option value="">Automática según método</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco_o_plataforma} — {c.titular}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDirectoOpen(false)} disabled={savingDirecto}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={savingDirecto} disabled={savingDirecto}>
              {savingDirecto ? "Aplicando..." : "Registrar y Aprobar"}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={reversarOpen}
        onClose={() => setReversarOpen(false)}
        onConfirm={handleReversar}
        title="Reversar Pago Aprobado"
        description="Esta acción reabrirá los avisos cubiertos por este pago, ajustará el saldo a favor/deuda inicial y anulará los movimientos asociados en Tesorería y Fondo de Reserva."
        confirmLabel="Confirmar Reverso"
        variant="destructive"
        loading={processing}
        requireReason
        reasonLabel="Motivo del reverso"
        reasonPlaceholder="Ej. Comprobante duplicado o monto acreditado en unidad equivocada..."
      />

      {/* Modal Pre-conciliación por Extracto Bancario */}
      <Dialog
        open={extractoOpen}
        onClose={() => !extractoLoading && !approvingBatch && setExtractoOpen(false)}
        title="Pre-conciliación por Extracto Bancario"
        description="Sube un archivo CSV o Excel (.xlsx) del banco con columnas fecha, referencia, descripción y monto para emparejar pagos pendientes automáticamente."
        maxWidthClass="max-w-3xl"
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex-1 min-w-[220px]">
              <Label htmlFor="extracto-file">Archivo de extracto (.csv o .xlsx)</Label>
              <Input
                id="extracto-file"
                type="file"
                accept=".csv,.xlsx,.txt"
                onChange={(e) => setExtractoFile(e.target.files?.[0] ?? null)}
              />
            </div>
            <Button
              type="button"
              variant="primary"
              disabled={!extractoFile || extractoLoading}
              isLoading={extractoLoading}
              onClick={async () => {
                if (!extractoFile) return;
                setExtractoLoading(true);
                try {
                  const fd = new FormData();
                  fd.append("archivo", extractoFile);
                  const { data } = await api.post<ExtractoResult>("/conciliacion/extracto/", fd, {
                    headers: { "Content-Type": "multipart/form-data" },
                  });
                  setExtractoData(data);
                  const exactIds = data.resultados
                    .filter((r) => r.estado_match === "exacta" && r.pago_id)
                    .map((r) => r.pago_id as string);
                  setExtractoSelectedIds(exactIds);
                  toast.success(`Extracto analizado: ${data.coincidencias_exactas} coincidencias exactas.`);
                } catch (err) {
                  toast.error(extractErrorMessage(err, "No se pudo procesar el extracto bancario."));
                } finally {
                  setExtractoLoading(false);
                }
              }}
            >
              Analizar extracto
            </Button>
          </div>

          {extractoData && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="neu-subtle rounded-xl p-3">
                  <p className="text-xs text-[var(--neu-text-muted)]">Créditos leídos</p>
                  <p className="text-lg font-bold tabular-nums">{extractoData.total_creditos_extracto}</p>
                </div>
                <div className="neu-subtle rounded-xl p-3">
                  <p className="text-xs text-[var(--neu-text-muted)]">Exactas</p>
                  <p className="text-lg font-bold tabular-nums text-[var(--neu-success)]">
                    {extractoData.coincidencias_exactas}
                  </p>
                </div>
                <div className="neu-subtle rounded-xl p-3">
                  <p className="text-xs text-[var(--neu-text-muted)]">Probables</p>
                  <p className="text-lg font-bold tabular-nums text-[var(--neu-warning)]">
                    {extractoData.coincidencias_probables}
                  </p>
                </div>
                <div className="neu-subtle rounded-xl p-3">
                  <p className="text-xs text-[var(--neu-text-muted)]">Sin coincidencia</p>
                  <p className="text-lg font-bold tabular-nums text-[var(--neu-text-secondary)]">
                    {extractoData.sin_coincidencia}
                  </p>
                </div>
              </div>

              {cuentas.length > 0 && (
                <div>
                  <Label htmlFor="extracto-cuenta">Cuenta bancaria destino para aprobación masiva</Label>
                  <Select
                    id="extracto-cuenta"
                    value={extractoCuentaId}
                    onChange={(e) => setExtractoCuentaId(e.target.value)}
                  >
                    <option value="">Automática según método</option>
                    {cuentas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.banco_o_plataforma} — {c.titular}
                      </option>
                    ))}
                  </Select>
                </div>
              )}

              <div className="max-h-72 overflow-auto rounded-xl border border-[var(--neu-border)]">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--neu-bg)] sticky top-0">
                    <tr className="text-left text-[var(--neu-text-muted)] border-b border-[var(--neu-border)]">
                      <th className="p-2.5 w-8">Sel</th>
                      <th className="p-2.5">Ref. Banco</th>
                      <th className="p-2.5 text-right">Monto Banco</th>
                      <th className="p-2.5">Estado</th>
                      <th className="p-2.5">Inmueble / Pago</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--neu-border)]">
                    {extractoData.resultados.map((r) => {
                      const canSelect = Boolean(r.pago_id);
                      const checked = Boolean(r.pago_id && extractoSelectedIds.includes(r.pago_id));
                      return (
                        <tr key={`${r.fila}-${r.referencia_banco}`}>
                          <td className="p-2.5">
                            <input
                              type="checkbox"
                              disabled={!canSelect}
                              checked={checked}
                              onChange={(e) => {
                                if (!r.pago_id) return;
                                setExtractoSelectedIds((prev) =>
                                  e.target.checked
                                    ? Array.from(new Set([...prev, r.pago_id as string]))
                                    : prev.filter((id) => id !== r.pago_id)
                                );
                              }}
                              aria-label={`Seleccionar fila ${r.fila}`}
                            />
                          </td>
                          <td className="p-2.5 font-mono">{r.referencia_banco || "—"}</td>
                          <td className="p-2.5 text-right tabular-nums font-semibold">{r.monto_banco}</td>
                          <td className="p-2.5">
                            <Badge
                              variant={
                                r.estado_match === "exacta"
                                  ? "success"
                                  : r.estado_match === "probable"
                                  ? "warning"
                                  : "outline"
                              }
                            >
                              {r.estado_match === "exacta"
                                ? "Exacta"
                                : r.estado_match === "probable"
                                ? "Probable"
                                : r.estado_match === "ya_aprobado"
                                ? "Ya aprobado"
                                : "Sin match"}
                            </Badge>
                          </td>
                          <td className="p-2.5">
                            {r.inmueble_label ? (
                              <span>
                                <strong>{r.inmueble_label}</strong> · {r.monto_pago} {r.moneda_pago}
                              </span>
                            ) : (
                              <span className="text-[var(--neu-text-muted)]">{r.motivo}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <p className="text-xs text-[var(--neu-text-muted)]">
                  {extractoSelectedIds.length} pago(s) seleccionados para aprobación masiva.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setExtractoOpen(false)}
                    disabled={approvingBatch}
                  >
                    Cerrar
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={extractoSelectedIds.length === 0 || approvingBatch}
                    isLoading={approvingBatch}
                    onClick={async () => {
                      setApprovingBatch(true);
                      try {
                        const { data } = await api.post<{ aprobados: number; errores: Array<{ detail: string }> }>(
                          "/conciliacion/aprobar-lote/",
                          {
                            pago_ids: extractoSelectedIds,
                            cuenta_id: extractoCuentaId || undefined,
                          }
                        );
                        toast.success(
                          `Se aprobaron ${data.aprobados} pago(s).${
                            data.errores.length ? ` (${data.errores.length} con advertencia)` : ""
                          }`
                        );
                        setExtractoOpen(false);
                        await loadPagos();
                      } catch (err) {
                        toast.error(extractErrorMessage(err, "No se pudo aprobar el lote de pagos."));
                      } finally {
                        setApprovingBatch(false);
                      }
                    }}
                  >
                    Aprobar seleccionados ({extractoSelectedIds.length})
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

