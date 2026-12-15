"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CreditCard,
  Download,
  Award,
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
  Wallet,
  Users,
  Wrench,
  Plus,
  Trash2,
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
import { Tabs } from "@/components/ui/tabs";
import { EmptyState, ErrorState } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";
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
  const toast = useToast();
  const condoId = activeMembresia?.condominio.id;

  const [data, setData] = useState<ResidenteResumenData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [section, setSection] = useState<"cuenta" | "pagar" | "comunidad" | "servicios">("cuenta");
  const [tab, setTab] = useState<"avisos" | "pagos">("avisos");
  const [downloading, setDownloading] = useState<string | null>(null);

  // Modal Reportar Pago + Pago Múltiple / Multi-Inmueble + Timer Anti-Duplicados
  const [pagoOpen, setPagoOpen] = useState(false);
  const [pagoModo, setPagoModo] = useState<"unico" | "multi_inmueble" | "varios_pagos">("unico");
  const [submittingPago, setSubmittingPago] = useState(false);
  const [pagoInmueble, setPagoInmueble] = useState("");
  const [pagoMetodo, setPagoMetodo] = useState<MetodoPago>("pago_movil");
  const [pagoMonto, setPagoMonto] = useState("");
  const [pagoFecha, setPagoFecha] = useState(() => new Date().toISOString().slice(0, 10));
  const [pagoReferencia, setPagoReferencia] = useState("");
  const [pagoComprobante, setPagoComprobante] = useState<File | null>(null);
  const [multiMontos, setMultiMontos] = useState<Record<string, { activo: boolean; monto: string }>>({});
  const [variosPagos, setVariosPagos] = useState<
    Array<{ id: string; inmueble: string; metodo: MetodoPago; monto: string; referencia: string; fecha_pago: string }>
  >([]);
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
    setLoadError(null);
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
      const msg = extractErrorMessage(err, "No se pudo cargar tu estado de cuenta.");
      setLoadError(msg);
      toast.error(msg);
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId, toast]);

  async function handleCopyDato(id: string, texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiedCuentaId(id);
      toast.success("Dato bancario copiado al portapapeles.");
      window.setTimeout(() => setCopiedCuentaId(null), 2000);
    } catch {
      toast.error("No se pudo copiar automáticamente.");
    }
  }

  async function handleCrearSugerencia(e: React.FormEvent) {
    e.preventDefault();
    setSavingSug(true);
    setSugModalError(null);
    try {
      await api.post("/sugerencias/", {
        categoria: sugForm.categoria,
        asunto: sugForm.asunto.trim(),
        descripcion: sugForm.descripcion.trim(),
      });
      setSugOpen(false);
      setSugForm({ categoria: "sugerencia", asunto: "", descripcion: "" });
      toast.success("Tu mensaje fue enviado al Buzón de Sugerencias.");
      await loadResumen();
    } catch (err) {
      setSugModalError(extractErrorMessage(err, "No se pudo enviar tu mensaje."));
    } finally {
      setSavingSug(false);
    }
  }

  async function handleConfirmarReunion(reunionId: string, estado: "asistira" | "no_asistira") {
    setConfirmingReunionId(reunionId);
    try {
      const res = await api.post<ReunionCondominio>(`/reuniones/${reunionId}/confirmar/`, { estado });
      setReuniones((prev) => prev.map((r) => (r.id === reunionId ? res.data : r)));
      toast.success(
        estado === "asistira" ? "Asistencia confirmada." : "Se registró que no podrás asistir."
      );
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo registrar tu confirmación."));
    } finally {
      setConfirmingReunionId(null);
    }
  }

  useEffect(() => {
    const controller = new AbortController();
    void loadResumen(controller.signal);
    return () => controller.abort();
  }, [loadResumen]);

  const monedaOriginal = METODO_MONEDA[pagoMetodo];
  const base = data?.moneda_base ?? "USD";

  const multiTotalOriginal = useMemo(() => {
    return Object.values(multiMontos).reduce(
      (acc, item) => acc + (item.activo ? Number(item.monto) || 0 : 0),
      0
    );
  }, [multiMontos]);

  const estimado = useMemo(() => {
    if (!data) return null;
    const montoCalc = pagoModo === "multi_inmueble" ? String(multiTotalOriginal) : pagoMonto;
    return estimarEquivalenteBase(montoCalc, monedaOriginal, data.moneda_base, data.tasas);
  }, [pagoMonto, multiTotalOriginal, pagoModo, monedaOriginal, data]);

  function abrirModalPago() {
    setIdempotencyKey(generarUuid());
    setPagoModalError(null);
    setPagoModo("unico");
    const hoy = new Date().toISOString().slice(0, 10);
    if (data && data.inmuebles.length > 0) {
      const initMulti: Record<string, { activo: boolean; monto: string }> = {};
      data.inmuebles.forEach((i) => {
        const deuda = Number(i.deuda_base);
        initMulti[i.id] = { activo: true, monto: deuda > 0 ? deuda.toFixed(2) : "" };
      });
      setMultiMontos(initMulti);
      setVariosPagos([
        {
          id: generarUuid(),
          inmueble: data.inmuebles[0].id,
          metodo: "pago_movil",
          monto: "",
          referencia: "",
          fecha_pago: hoy,
        },
        {
          id: generarUuid(),
          inmueble: data.inmuebles[1]?.id ?? data.inmuebles[0].id,
          metodo: "pago_movil",
          monto: "",
          referencia: "",
          fecha_pago: hoy,
        },
      ]);
    }
    setPagoOpen(true);
  }

  async function handleReportarPago(e: React.FormEvent) {
    e.preventDefault();
    if (cooldownLeft > 0 || submittingPago) return;
    setSubmittingPago(true);
    setPagoModalError(null);
    try {
      let cooldownHeader = 60;
      let cantidadCreados = 1;

      if (pagoModo === "unico") {
        if (!pagoInmueble) return;
        const keyToUse = idempotencyKey || generarUuid();
        setIdempotencyKey(keyToUse);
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
        cooldownHeader = Number(res.headers["x-pago-cooldown"] ?? 60);
      } else if (pagoModo === "multi_inmueble") {
        const seleccionados = Object.entries(multiMontos)
          .filter(([, cfg]) => cfg.activo && Number(cfg.monto) > 0)
          .map(([inmId, cfg]) => ({
            inmueble: inmId,
            fecha_pago: pagoFecha,
            metodo: pagoMetodo,
            moneda_original: monedaOriginal,
            monto_original: Number(cfg.monto).toFixed(2),
            referencia: pagoReferencia.trim(),
          }));
        if (seleccionados.length < 2) {
          setPagoModalError("Selecciona al menos 2 inmuebles con un monto mayor a 0.");
          setSubmittingPago(false);
          return;
        }
        const fd = new FormData();
        fd.append("compartir_referencia", "true");
        fd.append("pagos", JSON.stringify(seleccionados));
        if (pagoComprobante) {
          fd.append("comprobante", pagoComprobante);
        }
        const res = await api.post<{ creados: number }>("/pagos/lote/", fd);
        cantidadCreados = res.data.creados;
        cooldownHeader = Number(res.headers["x-pago-cooldown"] ?? 60);
      } else {
        const itemsValidos = variosPagos
          .filter((row) => row.inmueble && Number(row.monto) > 0)
          .map((row) => ({
            inmueble: row.inmueble,
            fecha_pago: row.fecha_pago,
            metodo: row.metodo,
            moneda_original: METODO_MONEDA[row.metodo],
            monto_original: Number(row.monto).toFixed(2),
            referencia: row.referencia.trim(),
          }));
        if (itemsValidos.length < 2) {
          setPagoModalError("Agrega al menos 2 pagos con monto mayor a 0.");
          setSubmittingPago(false);
          return;
        }
        const res = await api.post<{ creados: number }>("/pagos/lote/", {
          compartir_referencia: false,
          pagos: itemsValidos,
        });
        cantidadCreados = res.data.creados;
        cooldownHeader = Number(res.headers["x-pago-cooldown"] ?? 60);
      }

      iniciarCooldown(Number.isFinite(cooldownHeader) && cooldownHeader > 0 ? cooldownHeader : 60);
      setPagoOpen(false);
      setPagoMonto("");
      setPagoReferencia("");
      setPagoComprobante(null);
      setIdempotencyKey("");
      toast.success(
        cantidadCreados > 1
          ? `Se reportaron ${cantidadCreados} pagos con éxito. Quedan en revisión por la administración.`
          : "Pago reportado con éxito. Queda en revisión por la administración."
      );
      setSection("cuenta");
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
    try {
      await downloadProtectedFile(endpoint, filename);
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo descargar el PDF."));
    } finally {
      setDownloading(null);
    }
  }

  if (loading && !data) {
    return (
      <div className="space-y-5" aria-busy="true" aria-label="Cargando portal del residente">
        <div className="h-48 animate-pulse rounded-[20px] neu-surface" />
        <div className="h-12 animate-pulse rounded-2xl neu-subtle" />
        <div className="h-36 animate-pulse rounded-[20px] neu-surface" />
      </div>
    );
  }

  if (loadError && !data) {
    return (
      <ErrorState
        title="No se pudo cargar tu estado de cuenta"
        message={loadError}
        onRetry={() => void loadResumen()}
        retrying={loading}
      />
    );
  }

  if (!data) {
    return (
      <EmptyState
        title="Sin inmuebles asociados"
        description="No tienes inmuebles asociados en este condominio. Contacta a la administración si crees que es un error."
      />
    );
  }

  const deudaTotal = Number(data.deuda_total_base);
  const saldoFavor = Number(data.saldo_a_favor_total_base);

  return (
    <div className="space-y-5">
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
          <div className="mt-4 grid grid-cols-2 gap-3.5 neu-subtle p-4">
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
          <p className="mt-3.5 neu-subtle px-3.5 py-2.5 text-xs font-medium text-[var(--neu-accent)]">
            Tienes un saldo a favor de{" "}
            <strong className="tabular-nums">{formatMoney(saldoFavor, base)}</strong> que se aplicará automáticamente.
          </p>
        )}

        {data.politica_pronto_pago &&
          Number(data.politica_pronto_pago.descuento_pronto_pago_pct) > 0 &&
          data.politica_pronto_pago.dias_pronto_pago > 0 && (
            <p className="mt-3.5 neu-subtle px-3.5 py-2.5 text-xs font-medium text-[var(--neu-accent)]">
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
            onClick={abrirModalPago}
          >
            {cooldownLeft > 0 ? (
              <>
                <Clock className="h-4 w-4" aria-hidden="true" />
                Espera 00:{String(cooldownLeft).padStart(2, "0")} para reportar otro pago
              </>
            ) : (
              <>
                <CreditCard className="h-4 w-4" aria-hidden="true" />
                Reportar Pago
              </>
            )}
          </Button>
        )}
      </div>

      {/* Navegación por secciones del Portal Residente */}
      <Tabs
        ariaLabel="Secciones del portal residente"
        value={section}
        onChange={setSection}
        fullWidth
        items={[
          { value: "cuenta", label: "Mi Cuenta", icon: Wallet },
          {
            value: "pagar",
            label: "Dónde Pagar",
            icon: Landmark,
            badge: data.cuentas_bancarias?.length ?? 0,
          },
          {
            value: "comunidad",
            label: "Comunidad",
            icon: Users,
            badge: reuniones.length,
          },
          { value: "servicios", label: "Docs y Averías", icon: Wrench },
        ]}
      />

      {/* SECCIÓN 1: Mi Cuenta (Inmuebles + Historial) */}
      {section === "cuenta" && (
        <div className="space-y-5" role="tabpanel" aria-labelledby="tab-cuenta">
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
                          isLoading={downloading === `solv-${inm.id}`}
                          onClick={() =>
                            handleDownload(
                              `solv-${inm.id}`,
                              `/reportes/inmuebles/${inm.id}/solvencia/`,
                              `solvencia-${inm.identificador}.pdf`
                            )
                          }
                        >
                          <Award className="h-4 w-4 text-[var(--neu-accent)]" aria-hidden="true" />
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

          {/* Historial Tabs */}
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle>Historial</CardTitle>
                  <CardDescription>Avisos de cobro y pagos reportados</CardDescription>
                </div>
                <Tabs
                  ariaLabel="Historial residente"
                  value={tab}
                  onChange={setTab}
                  items={[
                    { value: "avisos", label: "Avisos", badge: data.avisos.length },
                    { value: "pagos", label: "Pagos", badge: data.pagos.length },
                  ]}
                />
              </div>
            </CardHeader>

            <CardContent>
              {tab === "avisos" ? (
                data.avisos.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="No tienes avisos de cobro emitidos"
                    description="Cuando la administración emita un periodo mensual aparecerá aquí."
                  />
                ) : (
                  <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {data.avisos.map((a) => (
                      <div key={a.id} className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between py-3.5">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 shrink-0 text-[var(--neu-text-secondary)]" aria-hidden="true" />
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
                            isLoading={downloading === `aviso-${a.id}`}
                            onClick={() =>
                              handleDownload(
                                `aviso-${a.id}`,
                                `/reportes/avisos/${a.id}/pdf/`,
                                `aviso-${a.numero_recibo}.pdf`
                              )
                            }
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                            PDF
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              ) : data.pagos.length === 0 ? (
                <EmptyState
                  icon={Receipt}
                  title="Aún no has reportado pagos"
                  description="Usa el botón Reportar Pago cuando realices tu transferencia o Pago Móvil."
                  action={
                    data.inmuebles.length > 0 && cooldownLeft === 0
                      ? {
                          label: "Reportar primer pago",
                          onClick: abrirModalPago,
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
                  {data.pagos.map((p) => (
                    <div key={p.id} className="py-3.5 space-y-2.5">
                      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Receipt className="h-4 w-4 shrink-0 text-[var(--neu-text-secondary)]" aria-hidden="true" />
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
                                <Clock className="h-3 w-3" aria-hidden="true" /> En revisión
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
                              isLoading={downloading === `recibo-${p.id}`}
                              onClick={() =>
                                handleDownload(
                                  `recibo-${p.id}`,
                                  `/reportes/pagos/${p.id}/recibo/`,
                                  `recibo-${p.id}.pdf`
                                )
                              }
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              Recibo
                            </Button>
                          )}
                        </div>
                      </div>
                      {p.motivo_rechazo && (
                        <p className="neu-subtle px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
                          Motivo de rechazo: {p.motivo_rechazo}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* SECCIÓN 2: Dónde Pagar (Cuentas Bancarias) */}
      {section === "pagar" && (
        <div role="tabpanel" aria-labelledby="tab-pagar">
          {data.cuentas_bancarias && data.cuentas_bancarias.length > 0 ? (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Landmark className="h-4 w-4 text-[var(--neu-accent)]" aria-hidden="true" />
                  Cuentas para Realizar tus Pagos
                </CardTitle>
                <CardDescription>
                  Copia los datos de Pago Móvil, transferencia o Zelle del condominio antes de reportar tu comprobante
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 sm:grid-cols-2">
                {data.cuentas_bancarias.map((c) => (
                  <div key={c.id} className="neu-subtle p-3.5 space-y-1.5 min-w-0">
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
                        {copiedCuentaId === c.id ? (
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        {copiedCuentaId === c.id ? "Copiado" : "Copiar"}
                      </button>
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : (
            <EmptyState
              icon={Landmark}
              title="Sin cuentas bancarias registradas"
              description="La administración aún no ha publicado las cuentas receptoras del condominio."
            />
          )}
        </div>
      )}

      {/* SECCIÓN 3: Comunidad (Reuniones, Buzón, Áreas y Votaciones) */}
      {section === "comunidad" && (
        <div className="space-y-5" role="tabpanel" aria-labelledby="tab-comunidad">
          {reuniones.length > 0 && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="flex items-center gap-2">
                  <CalendarDays className="h-4 w-4 text-[var(--neu-accent)]" aria-hidden="true" />
                  Próximas Reuniones ({reuniones.length})
                </CardTitle>
                <CardDescription>Confirma tu asistencia a las asambleas del condominio</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {reuniones.map((r) => (
                  <div
                    key={r.id}
                    className="neu-subtle p-4 space-y-2.5"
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
                        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                        {new Date(r.fecha_hora).toLocaleString("es-VE", { dateStyle: "medium", timeStyle: "short" })}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                        {r.lugar_o_enlace}
                      </span>
                    </p>
                    {r.orden_del_dia && (
                      <p className="rounded-xl bg-[var(--neu-bg)] p-2.5 text-xs text-[var(--neu-text-secondary)] whitespace-pre-line">
                        {r.orden_del_dia}
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button
                        size="sm"
                        variant={r.mi_confirmacion === "asistira" ? "secondary" : "primary"}
                        isLoading={confirmingReunionId === r.id}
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
                <CardDescription>Envía sugerencias, quejas o reportes a la junta</CardDescription>
              </div>
              <Button size="sm" variant="primary" onClick={() => setSugOpen(true)}>
                <MessageSquarePlus className="h-4 w-4" aria-hidden="true" />
                Nuevo Mensaje
              </Button>
            </CardHeader>
            <CardContent>
              {sugerencias.length === 0 ? (
                <EmptyState
                  icon={MessageSquarePlus}
                  title="Aún no has enviado mensajes"
                  description="Comunícate directamente con la administración o junta de condominio."
                  action={{ label: "Escribir mensaje", onClick: () => setSugOpen(true) }}
                />
              ) : (
                <div className="space-y-3">
                  {sugerencias.slice(0, 6).map((s) => (
                    <div
                      key={s.id}
                      className="neu-subtle p-3.5 space-y-2"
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
                        <div className="rounded-xl bg-[var(--neu-bg)] p-2.5 text-xs text-[var(--neu-text-primary)]">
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

          {condoId && <PortalAreasVotaciones condoId={condoId} inmuebles={data.inmuebles} />}
        </div>
      )}

      {/* SECCIÓN 4: Mantenimiento / Averías y Documentos Oficiales */}
      {section === "servicios" && (
        <div role="tabpanel" aria-labelledby="tab-servicios">
          {condoId && <PortalMantenimientoDocs condoId={condoId} inmuebles={data.inmuebles} />}
        </div>
      )}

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

      {/* Modal Reportar Pago (Único, Multi-Inmueble 1 comprobante, o Varios Pagos) */}
      <Dialog
        open={pagoOpen}
        onClose={() => setPagoOpen(false)}
        title="Reportar Pago"
        description="Puedes reportar un pago individual, dividir un comprobante entre tus propiedades o enviar varios pagos a la vez."
        maxWidthClass="max-w-xl"
      >
        <form onSubmit={handleReportarPago} className="space-y-4">
          <Tabs
            ariaLabel="Modo de reporte de pago"
            value={pagoModo}
            onChange={(m) => {
              setPagoModo(m);
              setPagoModalError(null);
            }}
            fullWidth
            items={[
              { value: "unico", label: "Un pago" },
              ...(data.inmuebles.length > 1
                ? [{ value: "multi_inmueble" as const, label: "Varios inmuebles" }]
                : []),
              { value: "varios_pagos", label: "Varios pagos" },
            ]}
          />

          {pagoModalError && (
            <div role="alert" className="neu-subtle flex items-start gap-2 px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{pagoModalError}</span>
            </div>
          )}

          {data.cuentas_bancarias && data.cuentas_bancarias.length > 0 && (
            <div className="neu-subtle p-3 space-y-1.5">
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

          {pagoModo !== "varios_pagos" ? (
            <>
              {pagoModo === "unico" && data.inmuebles.length > 1 && (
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

              {pagoModo === "multi_inmueble" ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <Label className="mb-0">Inmuebles a cubrir con este comprobante ({monedaOriginal}) *</Label>
                    <span className="text-xs font-semibold tabular-nums text-[var(--neu-accent)]">
                      Total: {formatMoney(multiTotalOriginal, monedaOriginal)}
                    </span>
                  </div>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {data.inmuebles.map((inm) => {
                      const entry = multiMontos[inm.id] ?? { activo: false, monto: "" };
                      return (
                        <div
                          key={inm.id}
                          className="neu-subtle flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <label className="flex items-center gap-2.5 cursor-pointer min-w-0">
                            <input
                              type="checkbox"
                              checked={entry.activo}
                              onChange={(e) =>
                                setMultiMontos((prev) => ({
                                  ...prev,
                                  [inm.id]: { ...entry, activo: e.target.checked },
                                }))
                              }
                              className="h-4 w-4 accent-[var(--neu-accent)]"
                            />
                            <span className="min-w-0">
                              <span className="block text-xs font-semibold text-[var(--neu-text-primary)] truncate">
                                {inm.label}
                              </span>
                              <span className="block text-[11px] text-[var(--neu-text-secondary)]">
                                Deuda: {formatMoney(inm.deuda_base, base)}
                              </span>
                            </span>
                          </label>
                          <Input
                            type="number"
                            step="0.01"
                            min="0.01"
                            disabled={!entry.activo}
                            aria-label={`Monto para ${inm.label}`}
                            value={entry.monto}
                            onChange={(e) =>
                              setMultiMontos((prev) => ({
                                ...prev,
                                [inm.id]: { ...entry, monto: e.target.value },
                              }))
                            }
                            placeholder={`Monto (${monedaOriginal})`}
                            className="sm:w-36"
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div>
                    <Label htmlFor="rp-fecha-multi">Fecha del Pago *</Label>
                    <Input
                      id="rp-fecha-multi"
                      type="date"
                      required
                      value={pagoFecha}
                      onChange={(e) => setPagoFecha(e.target.value)}
                    />
                  </div>
                </div>
              ) : (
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
              )}

              {/* Cálculo automático en tiempo real */}
              {estimado && (
                <div className="neu-subtle p-4">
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
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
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
            </>
          ) : (
            <div className="space-y-3">
              <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                {variosPagos.map((row, idx) => (
                  <div key={row.id} className="neu-subtle p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--neu-text-primary)]">Pago #{idx + 1}</span>
                      {variosPagos.length > 2 && (
                        <button
                          type="button"
                          onClick={() => setVariosPagos((prev) => prev.filter((r) => r.id !== row.id))}
                          aria-label={`Quitar pago ${idx + 1}`}
                          className="text-xs font-semibold text-[var(--neu-danger)] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          Quitar
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <Select
                        aria-label={`Inmueble pago ${idx + 1}`}
                        value={row.inmueble}
                        onChange={(e) =>
                          setVariosPagos((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, inmueble: e.target.value } : r))
                          )
                        }
                      >
                        {data.inmuebles.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.label}
                          </option>
                        ))}
                      </Select>
                      <Select
                        aria-label={`Método pago ${idx + 1}`}
                        value={row.metodo}
                        onChange={(e) =>
                          setVariosPagos((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, metodo: e.target.value as MetodoPago } : r))
                          )
                        }
                      >
                        {(Object.keys(METODO_LABELS) as MetodoPago[]).map((m) => (
                          <option key={m} value={m}>
                            {METODO_LABELS[m]}
                          </option>
                        ))}
                      </Select>
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        aria-label={`Monto pago ${idx + 1}`}
                        placeholder={`Monto (${METODO_MONEDA[row.metodo]})`}
                        value={row.monto}
                        onChange={(e) =>
                          setVariosPagos((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, monto: e.target.value } : r))
                          )
                        }
                      />
                      <Input
                        required
                        aria-label={`Referencia pago ${idx + 1}`}
                        placeholder="Referencia *"
                        value={row.referencia}
                        onChange={(e) =>
                          setVariosPagos((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, referencia: e.target.value } : r))
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setVariosPagos((prev) => [
                    ...prev,
                    {
                      id: generarUuid(),
                      inmueble: data.inmuebles[0]?.id ?? "",
                      metodo: "pago_movil",
                      monto: "",
                      referencia: "",
                      fecha_pago: new Date().toISOString().slice(0, 10),
                    },
                  ])
                }
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Agregar otro pago
              </Button>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPagoOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={submittingPago}
              disabled={submittingPago || cooldownLeft > 0}
            >
              {submittingPago
                ? "Enviando..."
                : cooldownLeft > 0
                  ? `Espera 00:${String(cooldownLeft).padStart(2, "0")}`
                  : pagoModo === "unico"
                    ? "Enviar Reporte de Pago"
                    : "Enviar Pagos"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

