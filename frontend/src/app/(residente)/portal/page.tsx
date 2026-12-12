"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  Download,
  Award,
  CheckCircle2,
  AlertCircle,
  Clock,
  FileText,
  Receipt,
  Upload,
  MessageSquarePlus,
  CalendarDays,
  MapPin,
  Landmark,
  Copy,
  Check,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  estimarEquivalenteBase,
  formatMoney,
  formatRate,
  METODO_LABELS,
  METODO_MONEDA,
} from "@/lib/format";
import type {
  CategoriaSugerencia,
  MetodoPago,
  ResidenteResumenData,
  ReunionCondominio,
  Sugerencia,
  TipoCuentaBancaria,
} from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { PortalMantenimientoDocs } from "@/components/comunidad/portal-mantenimiento-docs";
import { PortalAreasVotaciones } from "@/components/comunidad/portal-areas-votaciones";

const TIPO_CUENTA_LABELS: Record<TipoCuentaBancaria, string> = {
  pago_movil: "Pago Móvil (Bs.)",
  transferencia_ves: "Transferencia (Bs.)",
  zelle: "Zelle (USD)",
  usdt: "USDT (Cripto)",
  transferencia_eur: "Transferencia (EUR)",
};

export default function PortalResidentePage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;

  const [data, setData] = useState<ResidenteResumenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"avisos" | "pagos">("avisos");
  const [downloading, setDownloading] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal Reportar Pago + Timer Anti-Duplicados e Idempotency-Key
  const [pagoOpen, setPagoOpen] = useState(false);
  const [submittingPago, setSubmittingPago] = useState(false);
  const [pagoInmueble, setPagoInmueble] = useState("");
  const [pagoMetodo, setPagoMetodo] = useState<MetodoPago>("pago_movil");
  const [pagoMonto, setPagoMonto] = useState("");
  const [pagoFecha, setPagoFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [pagoReferencia, setPagoReferencia] = useState("");
  const [pagoComprobante, setPagoComprobante] = useState<File | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>("");
  const [cooldownLeft, setCooldownLeft] = useState<number>(0);
  const [pagoModalError, setPagoModalError] = useState<string | null>(null);
  const [sugModalError, setSugModalError] = useState<string | null>(null);
  const [copiedCuentaId, setCopiedCuentaId] = useState<string | null>(null);

  // Buzón de Sugerencias y Próximas Reuniones
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [reuniones, setReuniones] = useState<ReunionCondominio[]>([]);
  const [confirmingReunionId, setConfirmingReunionId] = useState<string | null>(null);
  const [sugOpen, setSugOpen] = useState(false);
  const [savingSug, setSavingSug] = useState(false);
  const [sugForm, setSugForm] = useState({
    categoria: "sugerencia" as CategoriaSugerencia,
    asunto: "",
    descripcion: "",
  });

  const cooldownStorageKey = condoId ? `condo_pago_cooldown_${condoId}` : null;

  const generarUuid = () => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === "x" ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  };

  const iniciarCooldown = useCallback(
    (segundos: number) => {
      if (segundos <= 0) return;
      const until = Date.now() + segundos * 1000;
      if (cooldownStorageKey && typeof window !== "undefined") {
        localStorage.setItem(cooldownStorageKey, String(until));
      }
      setCooldownLeft(segundos);
    },
    [cooldownStorageKey]
  );

  useEffect(() => {
    if (!cooldownStorageKey || typeof window === "undefined") return;
    const raw = localStorage.getItem(cooldownStorageKey);
    const until = raw ? Number(raw) : 0;
    const rem = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    setCooldownLeft(rem);
  }, [cooldownStorageKey]);

  useEffect(() => {
    if (cooldownLeft <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  const loadResumen = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [res, sugRes, reuRes] = await Promise.all([
        api.get<ResidenteResumenData>("/residente/resumen/", { signal }),
        api.get<Sugerencia[]>("/sugerencias/", { signal }).catch(() => ({ data: [] as Sugerencia[] })),
        api.get<ReunionCondominio[]>("/reuniones/?estado=programada", { signal }).catch(() => ({ data: [] as ReunionCondominio[] })),
      ]);
      if (signal?.aborted) return;
      setData(res.data);
      setSugerencias(sugRes.data);
      setReuniones(reuRes.data);
      if (res.data.inmuebles.length > 0) {
        setPagoInmueble((prev) =>
          res.data.inmuebles.some((i) => i.id === prev) ? prev : res.data.inmuebles[0].id
        );
      }
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar tu estado de cuenta.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  async function handleCopyDato(id: string, texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiedCuentaId(id);
      window.setTimeout(() => setCopiedCuentaId(null), 2000);
    } catch {
      setFeedback({ type: "error", text: "No se pudo copiar automáticamente." });
    }
  }

  async function handleCrearSugerencia(e: React.FormEvent) {
    e.preventDefault();
    setSavingSug(true);
    setSugModalError(null);
    setFeedback(null);
    try {
      await api.post("/sugerencias/", {
        categoria: sugForm.categoria,
        asunto: sugForm.asunto.trim(),
        descripcion: sugForm.descripcion.trim(),
      });
      setSugOpen(false);
      setSugForm({ categoria: "sugerencia", asunto: "", descripcion: "" });
      setFeedback({ type: "success", text: "Tu mensaje fue enviado al Buzón de Sugerencias." });
      await loadResumen();
    } catch (err) {
      setSugModalError(extractErrorMessage(err, "No se pudo enviar tu mensaje."));
    } finally {
      setSavingSug(false);
    }
  }

  async function handleConfirmarReunion(reunionId: string, estado: "asistira" | "no_asistira") {
    setConfirmingReunionId(reunionId);
    setFeedback(null);
    try {
      const res = await api.post<ReunionCondominio>(`/reuniones/${reunionId}/confirmar/`, { estado });
      setReuniones((prev) => prev.map((r) => (r.id === reunionId ? res.data : r)));
      setFeedback({
        type: "success",
        text: estado === "asistira" ? "Asistencia confirmada." : "Se registró que no podrás asistir.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar tu confirmación.") });
    } finally {
      setConfirmingReunionId(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadResumen(controller.signal);
    return () => controller.abort();
  }, [loadResumen]);

  const monedaOriginal = METODO_MONEDA[pagoMetodo];
  const base = data?.moneda_base ?? "USD";

  const estimado = useMemo(() => {
    if (!data) return null;
    return estimarEquivalenteBase(pagoMonto, monedaOriginal, data.moneda_base, data.tasas);
  }, [pagoMonto, monedaOriginal, data]);

  async function handleReportarPago(e: React.FormEvent) {
    e.preventDefault();
    if (!pagoInmueble || cooldownLeft > 0 || submittingPago) return;
    setSubmittingPago(true);
    setPagoModalError(null);
    setFeedback(null);
    const keyToUse = idempotencyKey || generarUuid();
    setIdempotencyKey(keyToUse);
    try {
      const fd = new FormData();
      fd.append("inmueble", pagoInmueble);
      fd.append("fecha_pago", pagoFecha);
      fd.append("metodo", pagoMetodo);
      fd.append("moneda_original", monedaOriginal);
      fd.append("monto_original", pagoMonto);
      fd.append("referencia", pagoReferencia.trim());
      if (pagoComprobante) {
        fd.append("comprobante", pagoComprobante);
      }
      const res = await api.post("/pagos/", fd, {
        headers: { "Idempotency-Key": keyToUse },
      });
      const cooldownHeader = Number(res.headers["x-pago-cooldown"] ?? 60);
      iniciarCooldown(Number.isFinite(cooldownHeader) && cooldownHeader > 0 ? cooldownHeader : 60);
      setPagoOpen(false);
      setPagoMonto("");
      setPagoReferencia("");
      setPagoComprobante(null);
      setIdempotencyKey("");
      setFeedback({
        type: "success",
        text: "Pago reportado con éxito. Queda en revisión por la administración.",
      });
      setTab("pagos");
      await loadResumen();
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        const retryAfter = Number((err.response.data as { retry_after?: number })?.retry_after ?? 60);
        iniciarCooldown(retryAfter);
      }
      setPagoModalError(extractErrorMessage(err, "No se pudo reportar el pago."));
    } finally {
      setSubmittingPago(false);
    }
  }

  async function handleDownload(key: string, endpoint: string, filename: string) {
    setDownloading(key);
    setFeedback(null);
    try {
      await downloadProtectedFile(endpoint, filename);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo descargar el PDF.") });
    } finally {
      setDownloading(null);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-48 animate-pulse rounded-[22px] neu-surface" />
        <div className="h-36 animate-pulse rounded-[22px] neu-surface" />
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-[var(--neu-text-secondary)]">
          No tienes inmuebles asociados en este condominio.
        </CardContent>
      </Card>
    );
  }

  const deudaTotal = Number(data.deuda_total_base);
  const saldoFavor = Number(data.saldo_a_favor_total_base);

  return (
    <div className="space-y-6">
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

      {/* Hero Resumen de Cuenta */}
      <div className="neu-surface p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
              Saldo Pendiente Total ({base})
            </p>
            <p
              className={`mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-tight ${
                deudaTotal <= 0 ? "text-[var(--neu-accent)]" : "text-[var(--neu-text-primary)]"
              }`}
            >
              {formatMoney(data.deuda_total_base, base)}
            </p>
          </div>
          <Badge
            variant={deudaTotal <= 0 ? "success" : "warning"}
            className="shrink-0"
          >
            {deudaTotal <= 0 ? "Solvente" : "Por pagar"}
          </Badge>
        </div>

        {/* Equivalentes BCV del día */}
        {data.equivalentes && (
          <div className="mt-4 grid grid-cols-2 gap-3.5 rounded-2xl neu-pressed p-4">
            <div>
              <p className="text-[11px] font-medium text-[var(--neu-text-secondary)]">
                Equivalente en Bolívares (BCV)
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[var(--neu-text-primary)]">
                {formatMoney(data.equivalentes.ves, "VES")}
              </p>
              <p className="text-[11px] text-[var(--neu-text-secondary)] tabular-nums">
                Tasa {base}: Bs. {formatRate(data.equivalentes.tasa_base_ves)}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium text-[var(--neu-text-secondary)]">
                Equivalente en {data.equivalentes.otra_moneda} (BCV)
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-[var(--neu-text-primary)]">
                {formatMoney(data.equivalentes.otra, data.equivalentes.otra_moneda)}
              </p>
              <p className="text-[11px] text-[var(--neu-text-secondary)] tabular-nums">
                Tasa {data.equivalentes.otra_moneda}: Bs. {formatRate(data.equivalentes.tasa_otra_ves)}
              </p>
            </div>
          </div>
        )}

        {saldoFavor > 0 && (
          <p className="mt-3.5 neu-pressed rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-accent)]">
            Tienes un saldo a favor de{" "}
            <strong className="tabular-nums">{formatMoney(saldoFavor, base)}</strong> que se aplicará automáticamente.
          </p>
        )}

        {data.politica_pronto_pago &&
          Number(data.politica_pronto_pago.descuento_pronto_pago_pct) > 0 &&
          data.politica_pronto_pago.dias_pronto_pago > 0 && (
            <p className="mt-3.5 neu-pressed rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-accent)]">
              Beneficio por pronto pago: paga antes del{" "}
              <strong>día {data.politica_pronto_pago.dias_pronto_pago}</strong> del mes y ahorra{" "}
              <strong>{Number(data.politica_pronto_pago.descuento_pronto_pago_pct)}%</strong> en tu aviso.
            </p>
          )}

        {data.inmuebles.length > 0 && (
          <Button
            variant={cooldownLeft > 0 ? "secondary" : "primary"}
            size="lg"
            className="mt-5 w-full font-semibold"
            disabled={cooldownLeft > 0}
            onClick={() => {
              setIdempotencyKey(generarUuid());
              setPagoOpen(true);
            }}
          >
            {cooldownLeft > 0 ? (
              <>
                <Clock className="h-4 w-4" />
                Espera 00:{String(cooldownLeft).padStart(2, "0")} para reportar otro pago
              </>
            ) : (
              <>
                <CreditCard className="h-4 w-4" />
                Reportar Pago
              </>
            )}
          </Button>
        )}
      </div>

      {/* Mis Inmuebles y Carta de Solvencia */}
      {data.inmuebles.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--neu-text-secondary)] px-1">Mis Inmuebles</h2>
          <div className="grid gap-3.5">
            {data.inmuebles.map((inm) => (
              <Card key={inm.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-[var(--neu-text-primary)]">{inm.label}</p>
                      <Badge variant={inm.solvente ? "success" : "danger"}>
                        {inm.solvente ? "Solvente" : "Con deuda"}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                      Alícuota: {Number(inm.alicuota).toFixed(4)}% • Deuda:{" "}
                      <strong className="font-semibold text-[var(--neu-text-primary)]">
                        {formatMoney(inm.deuda_base, base)}
                      </strong>
                    </p>
                  </div>
                  {inm.solvente ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={downloading === `solv-${inm.id}`}
                      onClick={() =>
                        handleDownload(
                          `solv-${inm.id}`,
                          `/reportes/inmuebles/${inm.id}/solvencia/`,
                          `solvencia-${inm.identificador}.pdf`
                        )
                      }
                    >
                      <Award className="h-4 w-4 text-[var(--neu-accent)]" />
                      Carta de Solvencia
                    </Button>
                  ) : (
                    <span className="text-xs text-[var(--neu-text-secondary)]">
                      Solvencia disponible al estar en 0,00
                    </span>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* F1: Cuentas Bancarias del Condominio para Pagar */}
      {data.cuentas_bancarias && data.cuentas_bancarias.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-base">
              <Landmark className="h-4 w-4 text-[var(--neu-accent)]" />
              Cuentas para Realizar tus Pagos
            </CardTitle>
            <CardDescription>
              Copia los datos de Pago Móvil, transferencia o Zelle del condominio antes de reportar tu comprobante
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2">
            {data.cuentas_bancarias.map((c) => (
              <div key={c.id} className="neu-pressed rounded-2xl p-3.5 space-y-1.5 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[var(--neu-text-primary)] truncate">{c.banco_o_plataforma}</p>
                  <Badge variant="default">{TIPO_CUENTA_LABELS[c.tipo] ?? c.tipo}</Badge>
                </div>
                <p className="text-xs text-[var(--neu-text-secondary)] truncate">
                  Titular: <strong className="text-[var(--neu-text-primary)]">{c.titular}</strong>
                  {c.titular_documento ? ` (${c.titular_documento})` : ""}
                </p>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-xs font-semibold text-[var(--neu-accent)] truncate">
                    {c.numero_o_dato}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyDato(c.id, c.numero_o_dato)}
                    aria-label={`Copiar dato de ${c.banco_o_plataforma}`}
                    className="neu-button h-9 min-h-0 px-2.5 text-xs shrink-0"
                  >
                    {copiedCuentaId === c.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedCuentaId === c.id ? "Copiado" : "Copiar"}
                  </button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Historial Tabs */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>Historial</CardTitle>
              <CardDescription>Avisos de cobro y pagos reportados</CardDescription>
            </div>
            <div className="neu-pressed inline-flex rounded-2xl p-1" role="tablist" aria-label="Historial residente">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "avisos"}
                onClick={() => setTab("avisos")}
                className={`rounded-2xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 cursor-pointer ${
                  tab === "avisos"
                    ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                    : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
                }`}
              >
                Avisos ({data.avisos.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "pagos"}
                onClick={() => setTab("pagos")}
                className={`rounded-2xl px-3.5 py-2 text-xs font-semibold transition-all duration-150 cursor-pointer ${
                  tab === "pagos"
                    ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                    : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
                }`}
              >
                Pagos ({data.pagos.length})
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {tab === "avisos" ? (
            data.avisos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
                No tienes avisos de cobro emitidos.
              </div>
            ) : (
              <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
                {data.avisos.map((a) => (
                  <div key={a.id} className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between py-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-[var(--neu-text-secondary)]" />
                        <p className="text-sm font-semibold text-[var(--neu-text-primary)] truncate">
                          Periodo {a.periodo_label} • #{a.numero_recibo}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">
                        Total: {formatMoney(a.monto_total_base, base)} • Pendiente:{" "}
                        <strong className="font-semibold text-[var(--neu-text-primary)]">
                          {formatMoney(a.saldo_pendiente_base, base)}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                      <Badge
                        variant={
                          a.estado === "pagado" ? "success" : a.estado === "parcial" ? "warning" : "danger"
                        }
                      >
                        {a.estado === "pagado" ? "Pagado" : a.estado === "parcial" ? "Parcial" : "Pendiente"}
                      </Badge>
                      <Button
                        size="sm"
                        variant="outline"
                        aria-label={`Descargar aviso ${a.numero_recibo}`}
                        disabled={downloading === `aviso-${a.id}`}
                        onClick={() =>
                          handleDownload(
                            `aviso-${a.id}`,
                            `/reportes/avisos/${a.id}/pdf/`,
                            `aviso-${a.numero_recibo}.pdf`
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        PDF
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : data.pagos.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no has reportado pagos.
            </div>
          ) : (
            <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
              {data.pagos.map((p) => (
                <div key={p.id} className="py-3.5 space-y-2.5">
                  <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Receipt className="h-4 w-4 shrink-0 text-[var(--neu-text-secondary)]" />
                        <p className="text-sm font-semibold text-[var(--neu-text-primary)] tabular-nums">
                          {formatMoney(p.monto_equivalente_base, base)}
                        </p>
                        <span className="text-xs text-[var(--neu-text-secondary)] tabular-nums">
                          ({formatMoney(p.monto_original, p.moneda_original)})
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">
                        {METODO_LABELS[p.metodo]} • Ref: <span className="font-mono">{p.referencia || "S/R"}</span> •{" "}
                        {p.fecha_pago}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant={
                          p.estado === "aprobado" ? "success" : p.estado === "rechazado" ? "danger" : "warning"
                        }
                      >
                        {p.estado === "por_validar" ? (
                          <span className="inline-flex items-center gap-1">
                            <Clock className="h-3 w-3" /> En revisión
                          </span>
                        ) : p.estado === "aprobado" ? (
                          "Aprobado"
                        ) : (
                          "Rechazado"
                        )}
                      </Badge>
                      {p.estado === "aprobado" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={downloading === `recibo-${p.id}`}
                          onClick={() =>
                            handleDownload(
                              `recibo-${p.id}`,
                              `/reportes/pagos/${p.id}/recibo/`,
                              `recibo-${p.id}.pdf`
                            )
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          Recibo
                        </Button>
                      )}
                    </div>
                  </div>
                  {p.motivo_rechazo && (
                    <p className="neu-pressed rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
                      Motivo de rechazo: {p.motivo_rechazo}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Próximas Reuniones */}
      {reuniones.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <CalendarDays className="h-4 w-4 text-[var(--neu-accent)]" />
              Próximas Reuniones ({reuniones.length})
            </CardTitle>
            <CardDescription>Confirma tu asistencia a las asambleas del condominio</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {reuniones.map((r) => (
              <div
                key={r.id}
                className="rounded-2xl bg-[var(--neu-bg)] p-4 shadow-[var(--neu-elevation-sm)] space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold text-[var(--neu-text-primary)]">{r.titulo}</p>
                  {r.mi_confirmacion && (
                    <Badge variant={r.mi_confirmacion === "asistira" ? "success" : "warning"}>
                      {r.mi_confirmacion === "asistira" ? "Asistiré" : "No asistiré"}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-[var(--neu-text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    <CalendarDays className="h-3.5 w-3.5" />
                    {new Date(r.fecha_hora).toLocaleString("es-VE", { dateStyle: "medium", timeStyle: "short" })}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {r.lugar_o_enlace}
                  </span>
                </p>
                {r.orden_del_dia && (
                  <p className="neu-pressed rounded-2xl p-2.5 text-xs text-[var(--neu-text-secondary)] whitespace-pre-line">
                    {r.orden_del_dia}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button
                    size="sm"
                    variant={r.mi_confirmacion === "asistira" ? "secondary" : "primary"}
                    disabled={confirmingReunionId === r.id}
                    onClick={() => handleConfirmarReunion(r.id, "asistira")}
                  >
                    Asistiré
                  </Button>
                  <Button
                    size="sm"
                    variant={r.mi_confirmacion === "no_asistira" ? "secondary" : "outline"}
                    disabled={confirmingReunionId === r.id}
                    onClick={() => handleConfirmarReunion(r.id, "no_asistira")}
                  >
                    No asistiré
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Buzón de Sugerencias */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
          <div>
            <CardTitle>Buzón de Sugerencias</CardTitle>
            <CardDescription>Envía sugerencias, quejas o reportes de mantenimiento</CardDescription>
          </div>
          <Button size="sm" variant="primary" onClick={() => setSugOpen(true)}>
            <MessageSquarePlus className="h-4 w-4" />
            Nuevo Mensaje
          </Button>
        </CardHeader>
        <CardContent>
          {sugerencias.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-6 text-center text-xs text-[var(--neu-text-secondary)]">
              Aún no has enviado mensajes a la administración.
            </div>
          ) : (
            <div className="space-y-3">
              {sugerencias.slice(0, 6).map((s) => (
                <div
                  key={s.id}
                  className="rounded-2xl bg-[var(--neu-bg)] p-3.5 shadow-[var(--neu-elevation-sm)] space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{s.asunto}</p>
                    <Badge
                      variant={
                        s.estado === "respondida" ? "success" : s.estado === "en_revision" ? "info" : "warning"
                      }
                    >
                      {s.estado === "en_revision" ? "En revisión" : s.estado}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--neu-text-secondary)]">{s.descripcion}</p>
                  {s.respuesta_admin && (
                    <div className="neu-pressed rounded-xl p-2.5 text-xs text-[var(--neu-text-primary)]">
                      <span className="font-semibold text-[var(--neu-accent)]">Respuesta: </span>
                      {s.respuesta_admin}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Fase 24: Averías / Mantenimiento y Cartelera de Documentos Oficiales */}
      {condoId && <PortalMantenimientoDocs condoId={condoId} inmuebles={data.inmuebles} />}

      {/* Fase 25: Reserva de Áreas Comunes y Votaciones en Línea */}
      {condoId && <PortalAreasVotaciones condoId={condoId} inmuebles={data.inmuebles} />}

      {/* Modal Nueva Sugerencia */}
      <Dialog
        open={sugOpen}
        onClose={() => setSugOpen(false)}
        title="Buzón de Sugerencias"
        description="Tu mensaje llegará directamente a la administración y junta de condominio."
      >
        <form onSubmit={handleCrearSugerencia} className="space-y-4">
          <div>
            <Label htmlFor="sug-cat">Categoría</Label>
            <Select
              id="sug-cat"
              value={sugForm.categoria}
              onChange={(e) => setSugForm({ ...sugForm, categoria: e.target.value as CategoriaSugerencia })}
            >
              <option value="sugerencia">Sugerencia</option>
              <option value="mantenimiento">Reporte de Mantenimiento</option>
              <option value="queja">Queja / Reclamo</option>
              <option value="solicitud">Solicitud Administrativa</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="sug-asunto">Asunto *</Label>
            <Input
              id="sug-asunto"
              required
              minLength={3}
              value={sugForm.asunto}
              onChange={(e) => setSugForm({ ...sugForm, asunto: e.target.value })}
              placeholder="Ej. Iluminación en pasillo del piso 3"
            />
          </div>
          <div>
            <Label htmlFor="sug-desc">Detalle *</Label>
            <Textarea
              id="sug-desc"
              required
              minLength={5}
              value={sugForm.descripcion}
              onChange={(e) => setSugForm({ ...sugForm, descripcion: e.target.value })}
              placeholder="Describe tu sugerencia o reporte..."
            />
          </div>
          {sugModalError && (
            <div role="alert" className="neu-pressed flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{sugModalError}</span>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setSugOpen(false)} disabled={savingSug}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingSug}>
              {savingSug ? "Enviando..." : "Enviar Mensaje"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Reportar Pago */}
      <Dialog
        open={pagoOpen}
        onClose={() => setPagoOpen(false)}
        title="Reportar Pago"
        description="El equivalente en moneda base se calcula automáticamente con la tasa BCV oficial."
      >
        <form onSubmit={handleReportarPago} className="space-y-4">
          {pagoModalError && (
            <div role="alert" className="neu-pressed flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{pagoModalError}</span>
            </div>
          )}

          {data.cuentas_bancarias && data.cuentas_bancarias.length > 0 && (
            <div className="neu-pressed rounded-2xl p-3 space-y-1.5">
              <p className="text-xs font-semibold text-[var(--neu-text-secondary)]">
                Cuentas receptoras del condominio:
              </p>
              {data.cuentas_bancarias.map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="truncate text-[var(--neu-text-primary)]">
                    <strong>{c.banco_o_plataforma}:</strong> <span className="font-mono">{c.numero_o_dato}</span>
                    {c.titular_documento ? ` (${c.titular_documento})` : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyDato(`m-${c.id}`, c.numero_o_dato)}
                    className="text-[var(--neu-accent)] font-semibold shrink-0 cursor-pointer"
                  >
                    {copiedCuentaId === `m-${c.id}` ? "Copiado" : "Copiar"}
                  </button>
                </div>
              ))}
            </div>
          )}

          {data.inmuebles.length > 1 && (
            <div>
              <Label htmlFor="rp-inm">Inmueble *</Label>
              <Select id="rp-inm" value={pagoInmueble} onChange={(e) => setPagoInmueble(e.target.value)} required>
                {data.inmuebles.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div>
            <Label htmlFor="rp-metodo">Método de Pago *</Label>
            <Select
              id="rp-metodo"
              value={pagoMetodo}
              onChange={(e) => setPagoMetodo(e.target.value as MetodoPago)}
            >
              {(Object.keys(METODO_LABELS) as MetodoPago[]).map((m) => (
                <option key={m} value={m}>
                  {METODO_LABELS[m]}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="rp-monto">Monto ({monedaOriginal}) *</Label>
              <Input
                id="rp-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={pagoMonto}
                onChange={(e) => setPagoMonto(e.target.value)}
                placeholder="0.00"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="rp-fecha">Fecha del Pago *</Label>
              <Input
                id="rp-fecha"
                type="date"
                required
                value={pagoFecha}
                onChange={(e) => setPagoFecha(e.target.value)}
              />
            </div>
          </div>

          {/* Cálculo automático en tiempo real */}
          {estimado && (
            <div className="neu-pressed rounded-2xl p-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--neu-text-secondary)]">
                  Equivalente estimado ({base}):
                </span>
                <span className="text-lg font-bold tabular-nums text-[var(--neu-accent)]">
                  {formatMoney(estimado.equivalente, base)}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-mono text-[var(--neu-text-secondary)]">
                Factor BCV estimado: {estimado.tasa}
              </p>
            </div>
          )}

          <div>
            <Label htmlFor="rp-ref">Número de Referencia *</Label>
            <Input
              id="rp-ref"
              required
              value={pagoReferencia}
              onChange={(e) => setPagoReferencia(e.target.value)}
              placeholder="Ej. 00459821"
            />
          </div>

          <div>
            <Label htmlFor="rp-file" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Captura o Comprobante (Imagen)
            </Label>
            <Input
              id="rp-file"
              type="file"
              accept="image/*"
              onChange={(e) => setPagoComprobante(e.target.files?.[0] ?? null)}
              className="pt-1.5"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPagoOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={submittingPago || cooldownLeft > 0}>
              {submittingPago
                ? "Enviando..."
                : cooldownLeft > 0
                  ? `Espera 00:${String(cooldownLeft).padStart(2, "0")}`
                  : "Enviar Reporte de Pago"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

