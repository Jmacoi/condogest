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
import type { MetodoPago, ResidenteResumenData } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";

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

  const loadResumen = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const res = await api.get<ResidenteResumenData>("/residente/resumen/");
      setData(res.data);
      if (res.data.inmuebles.length > 0) {
        setPagoInmueble((prev) =>
          res.data.inmuebles.some((i) => i.id === prev) ? prev : res.data.inmuebles[0].id
        );
      }
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar tu estado de cuenta.") });
    } finally {
      setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    void loadResumen();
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
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo reportar el pago.") });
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
      <div className="space-y-4">
        <div className="h-44 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="h-32 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="p-6 text-center text-sm text-slate-600 dark:text-slate-400">
          No tienes inmuebles asociados en este condominio.
        </CardContent>
      </Card>
    );
  }

  const deudaTotal = Number(data.deuda_total_base);
  const saldoFavor = Number(data.saldo_a_favor_total_base);

  return (
    <div className="space-y-5">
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

      {/* Hero Resumen de Cuenta */}
      <div className="rounded-2xl bg-slate-900 dark:bg-slate-900 dark:border dark:border-slate-800 p-5 sm:p-6 text-white shadow-md">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-slate-300">
              Saldo Pendiente Total ({base})
            </p>
            <p className="mt-1 text-3xl sm:text-4xl font-bold tabular-nums tracking-tight">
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
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-white/10 p-3.5">
            <div>
              <p className="text-[11px] text-slate-300">Equivalente en Bolívares (BCV)</p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                {formatMoney(data.equivalentes.ves, "VES")}
              </p>
              <p className="text-[11px] text-slate-400 tabular-nums">
                Tasa {base}: Bs. {formatRate(data.equivalentes.tasa_base_ves)}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-300">
                Equivalente en {data.equivalentes.otra_moneda} (BCV)
              </p>
              <p className="mt-0.5 text-base font-bold tabular-nums text-white">
                {formatMoney(data.equivalentes.otra, data.equivalentes.otra_moneda)}
              </p>
              <p className="text-[11px] text-slate-400 tabular-nums">
                Tasa {data.equivalentes.otra_moneda}: Bs. {formatRate(data.equivalentes.tasa_otra_ves)}
              </p>
            </div>
          </div>
        )}

        {saldoFavor > 0 && (
          <p className="mt-3 text-xs text-emerald-300">
            Tienes un saldo a favor de{" "}
            <strong className="tabular-nums">{formatMoney(saldoFavor, base)}</strong> que se aplicará automáticamente.
          </p>
        )}

        {data.inmuebles.length > 0 && (
          <Button
            variant="primary"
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
        <div className="space-y-2.5">
          <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 px-0.5">Mis Inmuebles</h2>
          <div className="grid gap-3">
            {data.inmuebles.map((inm) => (
              <Card key={inm.id}>
                <CardContent className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{inm.label}</p>
                      <Badge variant={inm.solvente ? "success" : "danger"}>
                        {inm.solvente ? "Solvente" : "Con deuda"}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      Alícuota: {Number(inm.alicuota).toFixed(4)}% • Deuda:{" "}
                      <strong className="text-slate-800 dark:text-slate-200">{formatMoney(inm.deuda_base, base)}</strong>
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
                      <Award className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      Carta de Solvencia
                    </Button>
                  ) : (
                    <span className="text-xs text-slate-400 dark:text-slate-500">Solvencia disponible al estar en 0,00</span>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {/* Historial Tabs */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <CardTitle>Historial</CardTitle>
              <CardDescription>Avisos de cobro y pagos reportados</CardDescription>
            </div>
            <div className="flex rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950 p-1">
              <button
                type="button"
                onClick={() => setTab("avisos")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  tab === "avisos"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Avisos ({data.avisos.length})
              </button>
              <button
                type="button"
                onClick={() => setTab("pagos")}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                  tab === "pagos"
                    ? "bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-slate-100"
                    : "text-slate-600 dark:text-slate-400"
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
              <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No tienes avisos de cobro emitidos.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.avisos.map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 py-3.5">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          Periodo {a.periodo_label} • #{a.numero_recibo}
                        </p>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Total: {formatMoney(a.monto_total_base, base)} • Pendiente:{" "}
                        <strong className="text-slate-800 dark:text-slate-200">{formatMoney(a.saldo_pendiente_base, base)}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Badge
                        variant={
                          a.estado === "pagado" ? "success" : a.estado === "parcial" ? "warning" : "danger"
                        }
                      >
                        {a.estado}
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
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">Aún no has reportado pagos.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {data.pagos.map((p) => (
                <div key={p.id} className="py-3.5 space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Receipt className="h-4 w-4 shrink-0 text-slate-400 dark:text-slate-500" />
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {formatMoney(p.monto_equivalente_base, base)}
                        </p>
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          ({formatMoney(p.monto_original, p.moneda_original)})
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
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
                    <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800 border border-rose-200 dark:bg-rose-950/50 dark:text-rose-200 dark:border-rose-800/70">
                      Motivo de rechazo: {p.motivo_rechazo}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Reportar Pago */}
      <Dialog
        open={pagoOpen}
        onClose={() => setPagoOpen(false)}
        title="Reportar Pago"
        description="El equivalente en moneda base se calcula automáticamente con la tasa BCV oficial."
      >
        <form onSubmit={handleReportarPago} className="space-y-4">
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

          <div className="grid grid-cols-2 gap-3">
            <div>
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
            <div>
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
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800/70 dark:bg-emerald-950/50 p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  Equivalente estimado ({base}):
                </span>
                <span className="text-lg font-bold tabular-nums text-emerald-900 dark:text-emerald-100">
                  {formatMoney(estimado.equivalente, base)}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-emerald-700 dark:text-emerald-400 font-mono">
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

