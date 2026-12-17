"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Ban,
  CheckCircle2,
  Download,
  Landmark,
  PiggyBank,
  Plus,
  RotateCcw,
  Wallet,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney } from "@/lib/format";
import type {
  MonedaOriginal,
  MovimientoCuenta,
  MovimientoFondoReserva,
  TesoreriaResumen,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input, Label, Select } from "@/components/ui/input";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

export default function TesoreriaPage() {
  const { activeMembresia } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;
  const base = condo?.moneda_base ?? "USD";
  const canWrite = activeMembresia?.rol === "administrador" || activeMembresia?.rol === "superadmin";

  const [tab, setTab] = useState<"bancos" | "fondo">("bancos");
  const [resumen, setResumen] = useState<TesoreriaResumen | null>(null);
  const [movimientos, setMovimientos] = useState<MovimientoCuenta[]>([]);
  const [fondoMovs, setFondoMovs] = useState<MovimientoFondoReserva[]>([]);
  const [loading, setLoading] = useState(true);
  const [downloadingXlsx, setDownloadingXlsx] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Filtros Libro de Bancos
  const [filterCuenta, setFilterCuenta] = useState("");
  const [filterTipo, setFilterTipo] = useState("");
  const [filterDesde, setFilterDesde] = useState("");
  const [filterHasta, setFilterHasta] = useState("");

  // Modal Nuevo Movimiento Cuenta
  const [movOpen, setMovOpen] = useState(false);
  const [savingMov, setSavingMov] = useState(false);
  const [movForm, setMovForm] = useState({
    cuenta: "",
    cuenta_destino: "",
    tipo: "ingreso" as "ingreso" | "egreso" | "transferencia" | "ajuste",
    moneda_original: base as MonedaOriginal,
    monto_original: "",
    fecha: todayISO(),
    concepto: "",
    referencia: "",
  });

  // Modal Fondo de Reserva
  const [fondoOpen, setFondoOpen] = useState(false);
  const [savingFondo, setSavingFondo] = useState(false);
  const [fondoForm, setFondoForm] = useState({
    tipo: "aporte" as "aporte" | "retiro",
    monto_base: "",
    fecha: todayISO(),
    concepto: "",
    cuenta: "",
  });

  // Modal Anular
  const [anularTarget, setAnularTarget] = useState<{
    kind: "cuenta" | "fondo";
    id: string;
    label: string;
  } | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState("");
  const [anulando, setAnulando] = useState(false);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const params = new URLSearchParams();
        if (filterCuenta) params.set("cuenta", filterCuenta);
        if (filterTipo) params.set("tipo", filterTipo);
        if (filterDesde) params.set("desde", filterDesde);
        if (filterHasta) params.set("hasta", filterHasta);
        const qStr = params.toString() ? `?${params.toString()}` : "";

        const [rRes, mRes, fRes] = await Promise.all([
          api.get<TesoreriaResumen>("/tesoreria/resumen/", { signal }),
          api.get<MovimientoCuenta[]>(`/tesoreria/movimientos/${qStr}`, { signal }),
          api.get<MovimientoFondoReserva[]>("/tesoreria/fondo-reserva/", { signal }),
        ]);
        if (signal?.aborted) return;
        setResumen(rRes.data);
        setMovimientos(mRes.data);
        setFondoMovs(fRes.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar Tesorería.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId, filterCuenta, filterTipo, filterDesde, filterHasta]
  );

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  function openNewMovModal(cuentaId?: string) {
    const defaultCuenta = cuentaId || resumen?.cuentas[0]?.id || "";
    const ctaObj = resumen?.cuentas.find((c) => c.id === defaultCuenta);
    setMovForm({
      cuenta: defaultCuenta,
      cuenta_destino: "",
      tipo: "ingreso",
      moneda_original: ctaObj?.moneda_cuenta ?? base,
      monto_original: "",
      fecha: todayISO(),
      concepto: "",
      referencia: "",
    });
    setMovOpen(true);
  }

  async function handleCreateMov(e: React.FormEvent) {
    e.preventDefault();
    setSavingMov(true);
    setFeedback(null);
    try {
      await api.post("/tesoreria/movimientos/", {
        cuenta: movForm.cuenta,
        cuenta_destino: movForm.tipo === "transferencia" ? movForm.cuenta_destino : null,
        tipo: movForm.tipo,
        moneda_original: movForm.moneda_original,
        monto_original: movForm.monto_original,
        fecha: movForm.fecha,
        concepto: movForm.concepto.trim(),
        referencia: movForm.referencia.trim(),
      });
      setMovOpen(false);
      setFeedback({ type: "success", text: "Movimiento registrado correctamente en el Libro de Bancos." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el movimiento.") });
    } finally {
      setSavingMov(false);
    }
  }

  async function handleCreateFondo(e: React.FormEvent) {
    e.preventDefault();
    setSavingFondo(true);
    setFeedback(null);
    try {
      await api.post("/tesoreria/fondo-reserva/", {
        tipo: fondoForm.tipo,
        monto_base: fondoForm.monto_base,
        fecha: fondoForm.fecha,
        concepto: fondoForm.concepto.trim(),
        cuenta: fondoForm.cuenta || null,
      });
      setFondoOpen(false);
      setFondoForm({ tipo: "aporte", monto_base: "", fecha: todayISO(), concepto: "", cuenta: "" });
      setFeedback({ type: "success", text: "Movimiento del Fondo de Reserva registrado correctamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar en el Fondo de Reserva.") });
    } finally {
      setSavingFondo(false);
    }
  }

  async function handleConfirmAnular(e: React.FormEvent) {
    e.preventDefault();
    if (!anularTarget) return;
    setAnulando(true);
    setFeedback(null);
    try {
      const url =
        anularTarget.kind === "cuenta"
          ? `/tesoreria/movimientos/${anularTarget.id}/anular/`
          : `/tesoreria/fondo-reserva/${anularTarget.id}/anular/`;
      await api.post(url, { motivo: motivoAnulacion.trim() });
      setAnularTarget(null);
      setMotivoAnulacion("");
      setFeedback({ type: "success", text: "Movimiento anulado correctamente (registro inmutable auditado)." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo anular el movimiento.") });
    } finally {
      setAnulando(false);
    }
  }

  async function handleExportExcel() {
    setDownloadingXlsx(true);
    setFeedback(null);
    try {
      await downloadProtectedFile("/reportes/libro-bancos.xlsx", "libro-bancos.xlsx");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo exportar el Libro de Bancos.") });
    } finally {
      setDownloadingXlsx(false);
    }
  }

  const cuentas = resumen?.cuentas ?? [];
  const hasFilters = Boolean(filterCuenta || filterTipo || filterDesde || filterHasta);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            <Landmark className="h-6 w-6 text-[var(--neu-accent)]" />
            Tesorería, Bancos y Fondo de Reserva
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Control real de saldos por cuenta bancaria, caja chica y fondo de reserva de{" "}
            <span className="font-semibold text-[var(--neu-text-primary)]">{condo?.nombre}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" disabled={downloadingXlsx} onClick={handleExportExcel}>
            <Download className="h-4 w-4" />
            {downloadingXlsx ? "Exportando..." : "Exportar Excel"}
          </Button>
          {canWrite && (
            <>
              <Button variant="outline" onClick={() => setFondoOpen(true)}>
                <PiggyBank className="h-4 w-4" />
                Fondo de Reserva
              </Button>
              <Button variant="primary" disabled={cuentas.length === 0} onClick={() => openNewMovModal()}>
                <Plus className="h-4 w-4" />
                Nuevo Movimiento
              </Button>
            </>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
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

      {/* KPIs principales */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Total en Cuentas ({base})
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <Wallet className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {formatMoney(resumen?.total_cuentas_base ?? 0, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">
              {cuentas.length} cuenta(s) registrada(s)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Fondo de Reserva ({base})
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <PiggyBank className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-accent)]">
              {formatMoney(resumen?.fondo_reserva.saldo_base ?? 0, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)] tabular-nums">
              Aportes: {formatMoney(resumen?.fondo_reserva.aportes_base ?? 0, base)} • Retiros:{" "}
              {formatMoney(resumen?.fondo_reserva.retiros_base ?? 0, base)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Ingresos Activos
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <ArrowDownLeft className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {formatMoney(resumen?.total_ingresos_base ?? 0, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">Entradas y ajustes</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Egresos Activos
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-danger)]">
              <ArrowUpRight className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {formatMoney(resumen?.total_egresos_base ?? 0, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">Salidas y gastos</p>
          </CardContent>
        </Card>
      </div>

      {/* Saldos por Cuenta */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Saldos por Cuenta Bancaria y Caja Chica</CardTitle>
            <CardDescription>
              Cada cuenta refleja su saldo exacto en moneda base ({base}) y moneda original
            </CardDescription>
          </div>
          <Link href="/plan" className="neu-button min-h-10 px-3.5 py-1.5 text-xs font-semibold">
            Gestionar Cuentas Bancarias
          </Link>
        </CardHeader>
        <CardContent>
          {cuentas.length === 0 ? (
            <div className="neu-pressed rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                Aún no has configurado cuentas bancarias o caja chica
              </p>
              <p className="text-xs text-[var(--neu-text-secondary)]">
                Registra al menos una cuenta en <strong>Plan y Seguridad</strong> para comenzar a llevar el Libro de Bancos.
              </p>
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {cuentas.map((cta) => (
                <div key={cta.id} className="neu-pressed rounded-2xl p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-sm text-[var(--neu-text-primary)] truncate">
                        {cta.banco_o_plataforma}
                      </p>
                      <Badge variant={cta.activa ? "info" : "default"} className="shrink-0 text-[10px]">
                        {cta.moneda_cuenta}
                      </Badge>
                    </div>
                    <p className="text-xs text-[var(--neu-text-secondary)] truncate">{cta.tipo_label}</p>
                    <p className="mt-2.5 text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                      {formatMoney(cta.saldo_base, base)}
                    </p>
                    {cta.moneda_cuenta !== base && (
                      <p className="text-xs text-[var(--neu-text-secondary)] tabular-nums">
                        Orig.: {formatMoney(cta.saldo_original, cta.moneda_cuenta)}
                      </p>
                    )}
                  </div>
                  {canWrite && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openNewMovModal(cta.id)}
                      className="w-full"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Registrar movimiento
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Selector de pestaña */}
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <button
          type="button"
          onClick={() => setTab("bancos")}
          className={`min-h-11 rounded-2xl px-4 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
            tab === "bancos" ? "neu-pressed text-[var(--neu-accent)]" : "neu-button text-[var(--neu-text-secondary)]"
          }`}
        >
          <ArrowLeftRight className="h-4 w-4 shrink-0" />
          <span>Libro de Bancos ({movimientos.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("fondo")}
          className={`min-h-11 rounded-2xl px-4 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
            tab === "fondo" ? "neu-pressed text-[var(--neu-accent)]" : "neu-button text-[var(--neu-text-secondary)]"
          }`}
        >
          <PiggyBank className="h-4 w-4 shrink-0" />
          <span>Fondo de Reserva ({fondoMovs.length})</span>
        </button>
      </div>

      {tab === "bancos" ? (
        <Card>
          <CardHeader>
            <CardTitle>Movimientos Bancarios y de Caja Chica</CardTitle>
            <CardDescription>Registros inmutables (nunca se eliminan, solo se anulan con motivo auditable)</CardDescription>
            <div className="grid gap-3 pt-3 sm:grid-cols-2 lg:grid-cols-5">
              <Select
                value={filterCuenta}
                onChange={(e) => setFilterCuenta(e.target.value)}
                aria-label="Filtrar por cuenta"
              >
                <option value="">Todas las cuentas</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco_o_plataforma} ({c.moneda_cuenta})
                  </option>
                ))}
              </Select>
              <Select
                value={filterTipo}
                onChange={(e) => setFilterTipo(e.target.value)}
                aria-label="Filtrar por tipo"
              >
                <option value="">Todos los tipos</option>
                <option value="ingreso">Ingreso</option>
                <option value="egreso">Egreso</option>
                <option value="transferencia_entrada">Transferencia (Entrada)</option>
                <option value="transferencia_salida">Transferencia (Salida)</option>
                <option value="ajuste">Ajuste</option>
              </Select>
              <Input
                type="date"
                value={filterDesde}
                onChange={(e) => setFilterDesde(e.target.value)}
                aria-label="Desde"
              />
              <Input
                type="date"
                value={filterHasta}
                onChange={(e) => setFilterHasta(e.target.value)}
                aria-label="Hasta"
              />
              <Button
                type="button"
                variant="outline"
                disabled={!hasFilters}
                onClick={() => {
                  setFilterCuenta("");
                  setFilterTipo("");
                  setFilterDesde("");
                  setFilterHasta("");
                }}
              >
                <RotateCcw className="h-4 w-4" />
                Limpiar
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando movimientos...</p>
            ) : movimientos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
                No hay movimientos registrados para los filtros actuales.
              </div>
            ) : (
              <ResponsiveTable caption="Movimientos bancarios de tesorería">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-3 pr-3">Fecha</th>
                    <th scope="col" className="py-3 pr-3">Cuenta / Concepto</th>
                    <th scope="col" className="hidden sm:table-cell py-3 pr-3">Tipo</th>
                    <th scope="col" className="py-3 pr-3 text-right whitespace-nowrap">Monto ({base})</th>
                    <th scope="col" className="py-3 text-right">Estado</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {movimientos.map((m) => {
                      const esSalida = m.tipo === "egreso" || m.tipo === "transferencia_salida";
                      const anulado = m.estado === "anulado";
                      return (
                        <tr key={m.id} className={anulado ? "opacity-60" : ""}>
                          <td className="py-3.5 pr-3 text-xs tabular-nums whitespace-nowrap text-[var(--neu-text-secondary)]">
                            {m.fecha}
                          </td>
                          <td className="py-3.5 pr-3 min-w-0">
                            <p className="font-semibold text-[var(--neu-text-primary)]">{m.concepto}</p>
                            <p className="text-xs text-[var(--neu-text-secondary)]">
                              {m.cuenta_label}
                              {m.referencia ? ` • Ref: ${m.referencia}` : ""}
                            </p>
                            {anulado && m.motivo_anulacion && (
                              <p className="text-[11px] text-[var(--neu-danger)]">Anulado: {m.motivo_anulacion}</p>
                            )}
                          </td>
                          <td className="hidden sm:table-cell py-3.5 pr-3 whitespace-nowrap">
                            <Badge variant={esSalida ? "danger" : "success"}>{m.tipo_label}</Badge>
                          </td>
                          <td
                            className={`py-3.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                              anulado
                                ? "line-through text-[var(--neu-text-secondary)]"
                                : esSalida
                                  ? "text-[var(--neu-danger)]"
                                  : "text-[var(--neu-accent)]"
                            }`}
                          >
                            {esSalida ? "-" : "+"}
                            {formatMoney(m.monto_equivalente_base, base)}
                            {m.moneda_original !== base && (
                              <span className="block text-[11px] font-normal text-[var(--neu-text-secondary)]">
                                {formatMoney(m.monto_original, m.moneda_original)}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Badge variant={anulado ? "default" : "info"}>{anulado ? "Anulado" : "Activo"}</Badge>
                              {canWrite && !anulado && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMotivoAnulacion("");
                                    setAnularTarget({ kind: "cuenta", id: m.id, label: m.concepto });
                                  }}
                                  title="Anular movimiento"
                                  aria-label={`Anular ${m.concepto}`}
                                  className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                                >
                                  <Ban className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Movimientos del Fondo de Reserva</CardTitle>
              <CardDescription>
                Saldo disponible:{" "}
                <strong className="text-[var(--neu-accent)]">
                  {formatMoney(resumen?.fondo_reserva.saldo_base ?? 0, base)}
                </strong>{" "}
                — los retiros superiores al saldo están bloqueados automáticamente
              </CardDescription>
            </div>
            {canWrite && (
              <Button size="sm" variant="primary" onClick={() => setFondoOpen(true)}>
                <Plus className="h-4 w-4" />
                Aporte / Retiro
              </Button>
            )}
          </CardHeader>
          <CardContent>
            {fondoMovs.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
                Aún no hay movimientos registrados en el Fondo de Reserva.
              </div>
            ) : (
              <ResponsiveTable caption="Movimientos del fondo de reserva">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-3 pr-3">Fecha</th>
                    <th scope="col" className="py-3 pr-3">Concepto</th>
                    <th scope="col" className="hidden sm:table-cell py-3 pr-3">Tipo</th>
                    <th scope="col" className="py-3 pr-3 text-right whitespace-nowrap">Monto ({base})</th>
                    <th scope="col" className="py-3 text-right">Estado</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {fondoMovs.map((fm) => {
                      const esRetiro = fm.tipo === "retiro";
                      const anulado = fm.estado === "anulado";
                      return (
                        <tr key={fm.id} className={anulado ? "opacity-60" : ""}>
                          <td className="py-3.5 pr-3 text-xs tabular-nums whitespace-nowrap text-[var(--neu-text-secondary)]">
                            {fm.fecha}
                          </td>
                          <td className="py-3.5 pr-3">
                            <p className="font-semibold text-[var(--neu-text-primary)]">{fm.concepto}</p>
                            {fm.cuenta_label && (
                              <p className="text-xs text-[var(--neu-text-secondary)]">{fm.cuenta_label}</p>
                            )}
                            {anulado && fm.motivo_anulacion && (
                              <p className="text-[11px] text-[var(--neu-danger)]">Anulado: {fm.motivo_anulacion}</p>
                            )}
                          </td>
                          <td className="hidden sm:table-cell py-3.5 pr-3">
                            <Badge variant={esRetiro ? "warning" : "success"}>
                              {esRetiro ? "Retiro" : "Aporte"}
                            </Badge>
                          </td>
                          <td
                            className={`py-3.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap ${
                              anulado
                                ? "line-through text-[var(--neu-text-secondary)]"
                                : esRetiro
                                  ? "text-[var(--neu-danger)]"
                                  : "text-[var(--neu-accent)]"
                            }`}
                          >
                            {esRetiro ? "-" : "+"}
                            {formatMoney(fm.monto_base, base)}
                          </td>
                          <td className="py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Badge variant={anulado ? "default" : "info"}>{anulado ? "Anulado" : "Activo"}</Badge>
                              {canWrite && !anulado && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMotivoAnulacion("");
                                    setAnularTarget({ kind: "fondo", id: fm.id, label: fm.concepto });
                                  }}
                                  title="Anular movimiento"
                                  aria-label={`Anular ${fm.concepto}`}
                                  className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                                >
                                  <Ban className="h-4 w-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      )}

      {/* Modal Nuevo Movimiento Bancario */}
      <Dialog
        open={movOpen}
        onClose={() => setMovOpen(false)}
        title="Registrar Movimiento de Tesorería"
        description="Registra ingresos, egresos, ajustes o transferencias entre cuentas del condominio."
      >
        <form onSubmit={handleCreateMov} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="mov-tipo">Tipo de movimiento *</Label>
              <Select
                id="mov-tipo"
                value={movForm.tipo}
                onChange={(e) =>
                  setMovForm({
                    ...movForm,
                    tipo: e.target.value as "ingreso" | "egreso" | "transferencia" | "ajuste",
                  })
                }
              >
                <option value="ingreso">Ingreso</option>
                <option value="egreso">Egreso</option>
                <option value="transferencia">Transferencia entre cuentas</option>
                <option value="ajuste">Ajuste de saldo</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="mov-fecha">Fecha *</Label>
              <Input
                id="mov-fecha"
                type="date"
                required
                value={movForm.fecha}
                onChange={(e) => setMovForm({ ...movForm, fecha: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="mov-cta">
                {movForm.tipo === "transferencia" ? "Cuenta de origen *" : "Cuenta *"}
              </Label>
              <Select
                id="mov-cta"
                required
                value={movForm.cuenta}
                onChange={(e) => {
                  const ctaObj = cuentas.find((c) => c.id === e.target.value);
                  setMovForm({
                    ...movForm,
                    cuenta: e.target.value,
                    moneda_original: ctaObj?.moneda_cuenta ?? movForm.moneda_original,
                  });
                }}
              >
                <option value="">Selecciona una cuenta</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco_o_plataforma} ({c.moneda_cuenta})
                  </option>
                ))}
              </Select>
            </div>

            {movForm.tipo === "transferencia" ? (
              <div>
                <Label htmlFor="mov-cta-dest">Cuenta de destino *</Label>
                <Select
                  id="mov-cta-dest"
                  required
                  value={movForm.cuenta_destino}
                  onChange={(e) => setMovForm({ ...movForm, cuenta_destino: e.target.value })}
                >
                  <option value="">Selecciona destino</option>
                  {cuentas
                    .filter((c) => c.id !== movForm.cuenta)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.banco_o_plataforma} ({c.moneda_cuenta})
                      </option>
                    ))}
                </Select>
              </div>
            ) : (
              <div>
                <Label htmlFor="mov-moneda">Moneda del movimiento *</Label>
                <Select
                  id="mov-moneda"
                  value={movForm.moneda_original}
                  onChange={(e) => setMovForm({ ...movForm, moneda_original: e.target.value as MonedaOriginal })}
                >
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="VES">VES (Bs. — convierte a BCV)</option>
                </Select>
              </div>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="mov-monto">Monto ({movForm.moneda_original}) *</Label>
              <Input
                id="mov-monto"
                type="number"
                step="0.01"
                required
                value={movForm.monto_original}
                onChange={(e) => setMovForm({ ...movForm, monto_original: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label htmlFor="mov-ref">Referencia (opcional)</Label>
              <Input
                id="mov-ref"
                maxLength={80}
                value={movForm.referencia}
                onChange={(e) => setMovForm({ ...movForm, referencia: e.target.value })}
                placeholder="Ej. TRF-99812"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="mov-conc">Concepto *</Label>
            <Input
              id="mov-conc"
              required
              maxLength={255}
              value={movForm.concepto}
              onChange={(e) => setMovForm({ ...movForm, concepto: e.target.value })}
              placeholder="Ej. Reposición de caja chica / Pago servicio eléctrico"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setMovOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingMov}>
              {savingMov ? "Guardando..." : "Registrar Movimiento"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Fondo de Reserva */}
      <Dialog
        open={fondoOpen}
        onClose={() => setFondoOpen(false)}
        title="Movimiento del Fondo de Reserva"
        description={`Saldo actual disponible: ${formatMoney(resumen?.fondo_reserva.saldo_base ?? 0, base)}`}
      >
        <form onSubmit={handleCreateFondo} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="fr-tipo">Operación *</Label>
              <Select
                id="fr-tipo"
                value={fondoForm.tipo}
                onChange={(e) => setFondoForm({ ...fondoForm, tipo: e.target.value as "aporte" | "retiro" })}
              >
                <option value="aporte">Aporte al Fondo de Reserva</option>
                <option value="retiro">Retiro justificado</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="fr-fecha">Fecha *</Label>
              <Input
                id="fr-fecha"
                type="date"
                required
                value={fondoForm.fecha}
                onChange={(e) => setFondoForm({ ...fondoForm, fecha: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="fr-monto">Monto ({base}) *</Label>
              <Input
                id="fr-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={fondoForm.monto_base}
                onChange={(e) => setFondoForm({ ...fondoForm, monto_base: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label htmlFor="fr-cta">Cuenta asociada (opcional)</Label>
              <Select
                id="fr-cta"
                value={fondoForm.cuenta}
                onChange={(e) => setFondoForm({ ...fondoForm, cuenta: e.target.value })}
              >
                <option value="">Sin cuenta específica</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco_o_plataforma} ({c.moneda_cuenta})
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="fr-conc">Concepto / Justificación *</Label>
            <Input
              id="fr-conc"
              required
              maxLength={255}
              value={fondoForm.concepto}
              onChange={(e) => setFondoForm({ ...fondoForm, concepto: e.target.value })}
              placeholder="Ej. Aporte mensual 10% o Reparación emergencia bomba de agua"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setFondoOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingFondo}>
              {savingFondo ? "Guardando..." : "Guardar Movimiento"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Anular */}
      <Dialog
        open={Boolean(anularTarget)}
        onClose={() => setAnularTarget(null)}
        title="Anular Movimiento"
        description={anularTarget ? `Se anulará "${anularTarget.label}". Si es una transferencia, se anulan ambos lados.` : ""}
      >
        <form onSubmit={handleConfirmAnular} className="space-y-4">
          <div>
            <Label htmlFor="anular-motivo">Motivo de anulación *</Label>
            <Input
              id="anular-motivo"
              required
              maxLength={255}
              value={motivoAnulacion}
              onChange={(e) => setMotivoAnulacion(e.target.value)}
              placeholder="Ej. Monto duplicado o error de carga"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAnularTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={anulando}>
              {anulando ? "Anulando..." : "Confirmar Anulación"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
