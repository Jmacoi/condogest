"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Send,
  Ban,
  FileText,
  Calendar,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Lock,
  Copy,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, formatMonthYear } from "@/lib/format";
import type { Gasto, GrupoInmueble, Inmueble, Periodo } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { EmptyState, TableSkeleton } from "@/components/ui/states";

const REPARTO_LABELS: Record<Gasto["tipo_reparto"], string> = {
  alicuota: "Por Alícuota",
  cuota_fija: "Cuota Fija",
  individual: "Individual",
};

export default function GastosPeriodosPage() {
  const { activeMembresia } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;
  const base = condo?.moneda_base ?? "USD";

  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [selectedPeriodoId, setSelectedPeriodoId] = useState<string>("");
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [grupos, setGrupos] = useState<GrupoInmueble[]>([]);
  const [loading, setLoading] = useState(true);
  const [emitting, setEmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal nuevo periodo
  const now = new Date();
  const [periodoOpen, setPeriodoOpen] = useState(false);
  const [nuevoAnio, setNuevoAnio] = useState(String(now.getFullYear()));
  const [nuevoMes, setNuevoMes] = useState(String(now.getMonth() + 1));
  const [nuevoTipoCuota, setNuevoTipoCuota] = useState<"ordinaria" | "extraordinaria">("ordinaria");
  const [nuevoTitulo, setNuevoTitulo] = useState("");
  const [creatingPeriodo, setCreatingPeriodo] = useState(false);

  // Modal nuevo gasto
  const [gastoOpen, setGastoOpen] = useState(false);
  const [savingGasto, setSavingGasto] = useState(false);
  const [gastoForm, setGastoForm] = useState({
    categoria: "",
    proveedor: "",
    descripcion: "",
    monto_base: "",
    tipo_reparto: "alicuota" as Gasto["tipo_reparto"],
    inmueble: "",
    grupo_objetivo: "",
  });
  const [facturaFile, setFacturaFile] = useState<File | null>(null);
  const [confirmEmitOpen, setConfirmEmitOpen] = useState(false);
  const [confirmCerrarOpen, setConfirmCerrarOpen] = useState(false);
  const [closingPeriodo, setClosingPeriodo] = useState(false);
  const [cloningGastos, setCloningGastos] = useState(false);
  const [anularGastoId, setAnularGastoId] = useState<string | null>(null);
  const [anulandoGasto, setAnulandoGasto] = useState(false);

  const loadBase = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [pRes, iRes, gRes] = await Promise.all([
        api.get<Periodo[]>("/periodos/", { signal }),
        api.get<Inmueble[]>("/inmuebles/", { signal }),
        api.get<GrupoInmueble[]>("/grupos-inmuebles/", { signal }),
      ]);
      if (signal?.aborted) return;
      setPeriodos(pRes.data);
      setInmuebles(iRes.data);
      setGrupos(gRes.data);
      setSelectedPeriodoId((prev) =>
        pRes.data.some((p) => p.id === prev) ? prev : (pRes.data[0]?.id ?? "")
      );
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los periodos.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  const loadGastos = useCallback(async (periodoId: string, signal?: AbortSignal) => {
    if (!periodoId) {
      setGastos([]);
      return;
    }
    try {
      const res = await api.get<Gasto[]>(`/gastos/?periodo=${periodoId}`, { signal });
      if (!signal?.aborted) setGastos(res.data);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los gastos.") });
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setSelectedPeriodoId("");
    setGastos([]);
    setFeedback(null);
    void loadBase(controller.signal);
    return () => controller.abort();
  }, [loadBase]);

  useEffect(() => {
    const controller = new AbortController();
    void loadGastos(selectedPeriodoId, controller.signal);
    return () => controller.abort();
  }, [selectedPeriodoId, loadGastos]);

  const selectedPeriodo = useMemo(
    () => periodos.find((p) => p.id === selectedPeriodoId) ?? null,
    [periodos, selectedPeriodoId]
  );

  async function handleCreatePeriodo(e: React.FormEvent) {
    e.preventDefault();
    setCreatingPeriodo(true);
    setFeedback(null);
    try {
      const res = await api.post<Periodo>("/periodos/", {
        anio: Number(nuevoAnio),
        mes: Number(nuevoMes),
        tipo_cuota: nuevoTipoCuota,
        titulo: nuevoTipoCuota === "extraordinaria" ? nuevoTitulo.trim() : "",
      });
      setPeriodoOpen(false);
      setNuevoTipoCuota("ordinaria");
      setNuevoTitulo("");
      await loadBase();
      setSelectedPeriodoId(res.data.id);
      setFeedback({
        type: "success",
        text: `${res.data.tipo_cuota === "extraordinaria" ? "Cuota Extraordinaria" : "Periodo"} ${formatMonthYear(res.data.mes, res.data.anio)} creado en borrador.`,
      });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear el periodo.") });
    } finally {
      setCreatingPeriodo(false);
    }
  }

  async function handleCreateGasto(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPeriodoId) return;
    setSavingGasto(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("periodo", selectedPeriodoId);
      fd.append("categoria", gastoForm.categoria);
      fd.append("proveedor", gastoForm.proveedor);
      fd.append("descripcion", gastoForm.descripcion);
      fd.append("monto_base", gastoForm.monto_base);
      fd.append("tipo_reparto", gastoForm.tipo_reparto);
      if (gastoForm.tipo_reparto === "individual" && gastoForm.inmueble) {
        fd.append("inmueble", gastoForm.inmueble);
      } else if (gastoForm.tipo_reparto !== "individual" && gastoForm.grupo_objetivo) {
        fd.append("grupo_objetivo", gastoForm.grupo_objetivo);
      }
      if (facturaFile) {
        fd.append("archivo_factura", facturaFile);
      }
      await api.post("/gastos/", fd);
      setGastoOpen(false);
      setGastoForm({
        categoria: "",
        proveedor: "",
        descripcion: "",
        monto_base: "",
        tipo_reparto: "alicuota",
        inmueble: "",
        grupo_objetivo: "",
      });
      setFacturaFile(null);
      setFeedback({ type: "success", text: "Gasto registrado correctamente." });
      await Promise.all([loadBase(), loadGastos(selectedPeriodoId)]);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el gasto.") });
    } finally {
      setSavingGasto(false);
    }
  }

  async function handleConfirmAnularGasto(motivo: string) {
    if (!anularGastoId) return;
    setAnulandoGasto(true);
    setFeedback(null);
    try {
      await api.post(`/gastos/${anularGastoId}/anular/`, { motivo: motivo || "Anulado desde panel administrativo" });
      setAnularGastoId(null);
      setFeedback({ type: "success", text: "Gasto anulado y registrado en auditoría." });
      await Promise.all([loadBase(), loadGastos(selectedPeriodoId)]);
    } catch (err) {
      setAnularGastoId(null);
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo anular el gasto.") });
    } finally {
      setAnulandoGasto(false);
    }
  }

  async function handleEmitirAvisos() {
    if (!selectedPeriodo) return;
    setEmitting(true);
    setFeedback(null);
    try {
      const res = await api.post<{ avisos_creados: number; total_emitido_base: string }>(
        `/periodos/${selectedPeriodo.id}/emitir/`
      );
      setConfirmEmitOpen(false);
      setFeedback({
        type: "success",
        text: `Periodo emitido: se generaron ${res.data.avisos_creados} avisos por un total de ${formatMoney(res.data.total_emitido_base, base)}.`,
      });
      await loadBase();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron emitir los avisos de cobro.") });
    } finally {
      setEmitting(false);
    }
  }

  async function handleClonarGastosAnterior() {
    if (!selectedPeriodo) return;
    setCloningGastos(true);
    setFeedback(null);
    try {
      const res = await api.post<{ origen_label: string; clonados: number; total_clonado_base: string }>(
        `/periodos/${selectedPeriodo.id}/clonar-gastos/`
      );
      setFeedback({
        type: "success",
        text: `Se clonaron ${res.data.clonados} gastos comunes desde ${res.data.origen_label} (${formatMoney(res.data.total_clonado_base, base)}).`,
      });
      await Promise.all([loadBase(), loadGastos(selectedPeriodoId)]);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron clonar los gastos del periodo anterior.") });
    } finally {
      setCloningGastos(false);
    }
  }

  async function handleCerrarPeriodo() {
    if (!selectedPeriodo) return;
    setClosingPeriodo(true);
    setFeedback(null);
    try {
      const res = await api.post<{ recaudado_base: string; pendiente_base: string }>(
        `/periodos/${selectedPeriodo.id}/cerrar/`
      );
      setConfirmCerrarOpen(false);
      setFeedback({
        type: "success",
        text: `Periodo cerrado contablemente. Recaudado: ${formatMoney(res.data.recaudado_base, base)} • Pendiente: ${formatMoney(res.data.pendiente_base, base)}.`,
      });
      await loadBase();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cerrar el periodo.") });
    } finally {
      setClosingPeriodo(false);
    }
  }

  const activos = gastos.filter((g) => !g.anulado);
  const totalActivos = activos.reduce((acc, g) => acc + Number(g.monto_base), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">Gastos y Periodos</h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Carga la relación de gastos mensuales y emite los avisos de cobro en {base}
          </p>
        </div>
        <Button variant="outline" onClick={() => setPeriodoOpen(true)}>
          <Calendar className="h-4 w-4" />
          Nuevo Periodo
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

      {/* Selector de Periodos */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {periodos.map((p) => {
          const isSelected = p.id === selectedPeriodoId;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPeriodoId(p.id)}
              className={`rounded-[22px] p-4 text-left transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2 ${
                isSelected
                  ? "neu-pressed"
                  : "neu-surface hover:shadow-[var(--neu-elevation-lg)]"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-sm font-semibold ${
                    isSelected ? "text-[var(--neu-accent)]" : "text-[var(--neu-text-primary)]"
                  }`}
                >
                  {formatMonthYear(p.mes, p.anio)}
                </span>
                <Badge
                  variant={p.estado === "emitido" ? "success" : p.estado === "borrador" ? "warning" : "default"}
                >
                  {p.estado}
                </Badge>
              </div>
              {p.tipo_cuota === "extraordinaria" && (
                <div className="mt-1.5 flex items-center gap-1.5">
                  <Badge variant="info" className="text-[11px]">
                    Extraordinaria
                  </Badge>
                  {p.titulo && (
                    <span className="text-[11px] text-[var(--neu-text-secondary)] truncate">{p.titulo}</span>
                  )}
                </div>
              )}
              <p className="mt-2.5 text-lg font-bold tabular-nums text-[var(--neu-text-primary)]">
                {formatMoney(p.total_gastos_base, base)}
              </p>
              <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">
                {p.cantidad_gastos} {p.cantidad_gastos === 1 ? "gasto" : "gastos"} • {p.cantidad_avisos}{" "}
                {p.cantidad_avisos === 1 ? "aviso" : "avisos"}
              </p>
            </button>
          );
        })}
      </div>

      {/* Detalle del Periodo Seleccionado */}
      {selectedPeriodo ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex flex-wrap items-center gap-2">
                <span>Gastos de {formatMonthYear(selectedPeriodo.mes, selectedPeriodo.anio)}</span>
                <Badge variant={selectedPeriodo.estado === "emitido" ? "success" : "warning"}>
                  {selectedPeriodo.estado}
                </Badge>
              </CardTitle>
              <CardDescription>
                Subtotal gastos activos:{" "}
                <strong className="font-semibold text-[var(--neu-text-primary)]">
                  {formatMoney(totalActivos, base)}
                </strong>
                {condo && Number(condo.porcentaje_fondo_reserva) > 0 && (
                  <span> (+ {condo.porcentaje_fondo_reserva}% fondo de reserva al emitir)</span>
                )}
              </CardDescription>
            </div>

            {selectedPeriodo.estado === "borrador" && (
              <div className="flex flex-wrap gap-2.5">
                {periodos.length > 1 && (
                  <Button
                    variant="outline"
                    onClick={handleClonarGastosAnterior}
                    isLoading={cloningGastos}
                    disabled={cloningGastos || emitting}
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    Clonar Mes Anterior
                  </Button>
                )}
                <Button variant="outline" onClick={() => setGastoOpen(true)}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Registrar Gasto
                </Button>
                <Button
                  variant="primary"
                  onClick={() => setConfirmEmitOpen(true)}
                  disabled={emitting || activos.length === 0}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  {emitting ? "Emitiendo..." : "Emitir Avisos de Cobro"}
                </Button>
              </div>
            )}

            {selectedPeriodo.estado === "emitido" && (
              <Button variant="outline" onClick={() => setConfirmCerrarOpen(true)} disabled={closingPeriodo}>
                <Lock className="h-4 w-4" aria-hidden="true" />
                Cerrar Periodo
              </Button>
            )}
          </CardHeader>

          <CardContent>
            {loading && gastos.length === 0 ? (
              <TableSkeleton rows={5} cols={4} />
            ) : gastos.length === 0 ? (
              <EmptyState
                title="No hay gastos cargados en este periodo"
                description="Agrega los gastos del mes para poder emitir los avisos de cobro."
                action={
                  selectedPeriodo.estado === "borrador"
                    ? { label: "Registrar primer gasto", onClick: () => setGastoOpen(true) }
                    : undefined
                }
              />
            ) : (
              <ResponsiveTable caption={`Gastos de ${formatMonthYear(selectedPeriodo.mes, selectedPeriodo.anio)}`}>
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-3 pr-3">Categoría / Descripción</th>
                    <th scope="col" className="hidden md:table-cell py-3 pr-4">Proveedor</th>
                    <th scope="col" className="hidden sm:table-cell py-3 pr-4">Reparto</th>
                    <th scope="col" className="py-3 pr-3 text-right whitespace-nowrap">Monto ({base})</th>
                    <th scope="col" className="hidden lg:table-cell py-3 pr-4">Factura</th>
                    <th scope="col" className="py-3 text-right">Acción</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {gastos.map((g) => (
                      <tr key={g.id} className={g.anulado ? "opacity-60" : "transition-colors"}>
                        <td className="py-3.5 pr-3">
                          <p
                            className={`font-semibold ${
                              g.anulado
                                ? "line-through text-[var(--neu-text-secondary)]"
                                : "text-[var(--neu-text-primary)]"
                            }`}
                          >
                            {g.categoria}
                          </p>
                          {g.descripcion && (
                            <p className="text-xs text-[var(--neu-text-secondary)]">{g.descripcion}</p>
                          )}
                          <p className="text-[11px] text-[var(--neu-text-secondary)] sm:hidden">
                            {REPARTO_LABELS[g.tipo_reparto]}
                            {g.proveedor ? ` • ${g.proveedor}` : ""}
                          </p>
                        </td>
                        <td className="hidden md:table-cell py-3.5 pr-4 text-[var(--neu-text-secondary)]">{g.proveedor || "—"}</td>
                        <td className="hidden sm:table-cell py-3.5 pr-4">
                          <Badge variant="default">
                            {REPARTO_LABELS[g.tipo_reparto]}
                            {g.inmueble_label ? ` (${g.inmueble_label})` : ""}
                            {g.grupo_objetivo_label ? ` • ${g.grupo_objetivo_label}` : ""}
                          </Badge>
                        </td>
                        <td className="py-3.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--neu-text-primary)]">
                          {formatMoney(g.monto_base, base)}
                        </td>
                        <td className="hidden lg:table-cell py-3.5 pr-4">
                          {g.archivo_factura_url ? (
                            <a
                              href={g.archivo_factura_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--neu-info)] hover:underline whitespace-nowrap"
                            >
                              <FileText className="h-3.5 w-3.5" /> Ver factura
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-[var(--neu-text-secondary)]">Sin adjunto</span>
                          )}
                        </td>
                        <td className="py-3.5 text-right whitespace-nowrap">
                          {g.anulado ? (
                            <Badge variant="danger">Anulado</Badge>
                          ) : selectedPeriodo.estado === "borrador" ? (
                            <Button
                              variant="destructive"
                              size="sm"
                              onClick={() => setAnularGastoId(g.id)}
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Anular
                            </Button>
                          ) : (
                            <Badge variant="success">Facturado</Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-12 text-center text-sm text-[var(--neu-text-secondary)]">
            Crea un periodo contable para comenzar a registrar gastos.
          </CardContent>
        </Card>
      )}

      {/* Modal Nuevo Periodo */}
      <Dialog open={periodoOpen} onClose={() => setPeriodoOpen(false)} title="Crear Periodo Contable">
        <form onSubmit={handleCreatePeriodo} className="space-y-4">
          <div>
            <Label htmlFor="p-tipo">Tipo de Cuota</Label>
            <Select
              id="p-tipo"
              value={nuevoTipoCuota}
              onChange={(e) => setNuevoTipoCuota(e.target.value as "ordinaria" | "extraordinaria")}
            >
              <option value="ordinaria">Cuota Ordinaria (gastos mensuales)</option>
              <option value="extraordinaria">Cuota Extraordinaria (proyecto o fondo especial)</option>
            </Select>
          </div>
          {nuevoTipoCuota === "extraordinaria" && (
            <div>
              <Label htmlFor="p-titulo">Concepto / Título de la Cuota Extraordinaria</Label>
              <Input
                id="p-titulo"
                maxLength={120}
                value={nuevoTitulo}
                onChange={(e) => setNuevoTitulo(e.target.value)}
                placeholder="Ej. Pintura de fachada / Reparación de ascensor"
              />
            </div>
          )}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <Label htmlFor="p-mes">Mes</Label>
              <Select id="p-mes" value={nuevoMes} onChange={(e) => setNuevoMes(e.target.value)}>
                {Array.from({ length: 12 }, (_, idx) => idx + 1).map((m) => (
                  <option key={m} value={m}>
                    {formatMonthYear(m, Number(nuevoAnio)).split(" ")[0]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="p-anio">Año</Label>
              <Input
                id="p-anio"
                type="number"
                min="2020"
                max="2100"
                required
                value={nuevoAnio}
                onChange={(e) => setNuevoAnio(e.target.value)}
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPeriodoOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={creatingPeriodo}>
              {creatingPeriodo ? "Creando..." : "Crear Periodo"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Nuevo Gasto */}
      <Dialog
        open={gastoOpen}
        onClose={() => setGastoOpen(false)}
        title="Registrar Gasto del Periodo"
        description={`El monto se registra en moneda base (${base}).`}
      >
        <form onSubmit={handleCreateGasto} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="g-cat">Categoría *</Label>
              <Input
                id="g-cat"
                required
                value={gastoForm.categoria}
                onChange={(e) => setGastoForm({ ...gastoForm, categoria: e.target.value })}
                placeholder="Ej. Mantenimiento Ascensores"
              />
            </div>
            <div>
              <Label htmlFor="g-monto">Monto ({base}) *</Label>
              <Input
                id="g-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={gastoForm.monto_base}
                onChange={(e) => setGastoForm({ ...gastoForm, monto_base: e.target.value })}
                placeholder="0.00"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="g-prov">Proveedor</Label>
              <Input
                id="g-prov"
                value={gastoForm.proveedor}
                onChange={(e) => setGastoForm({ ...gastoForm, proveedor: e.target.value })}
                placeholder="Ej. Elevadores C.A."
              />
            </div>
            <div>
              <Label htmlFor="g-rep">Tipo de Reparto *</Label>
              <Select
                id="g-rep"
                value={gastoForm.tipo_reparto}
                onChange={(e) =>
                  setGastoForm({ ...gastoForm, tipo_reparto: e.target.value as Gasto["tipo_reparto"] })
                }
              >
                <option value="alicuota">Por Alícuota</option>
                <option value="cuota_fija">Cuota Fija (partes iguales)</option>
                <option value="individual">Individual (1 inmueble)</option>
              </Select>
            </div>
          </div>

          {gastoForm.tipo_reparto === "individual" ? (
            <div>
              <Label htmlFor="g-inm">Inmueble Asignado *</Label>
              <Select
                id="g-inm"
                required
                value={gastoForm.inmueble}
                onChange={(e) => setGastoForm({ ...gastoForm, inmueble: e.target.value })}
              >
                <option value="">Selecciona un inmueble...</option>
                {inmuebles.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.torre_o_zona ? `${i.torre_o_zona} - ` : ""}
                    {i.identificador}
                  </option>
                ))}
              </Select>
            </div>
          ) : grupos.length > 0 ? (
            <div>
              <Label htmlFor="g-grupo">Aplicar solo a Categoría / Edificio (opcional)</Label>
              <Select
                id="g-grupo"
                value={gastoForm.grupo_objetivo}
                onChange={(e) => setGastoForm({ ...gastoForm, grupo_objetivo: e.target.value })}
              >
                <option value="">Todo el condominio</option>
                {grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.ruta_completa}
                  </option>
                ))}
              </Select>
            </div>
          ) : null}

          <div>
            <Label htmlFor="g-desc">Descripción</Label>
            <Textarea
              id="g-desc"
              value={gastoForm.descripcion}
              onChange={(e) => setGastoForm({ ...gastoForm, descripcion: e.target.value })}
              placeholder="Detalle de la factura o servicio..."
            />
          </div>

          <div>
            <Label htmlFor="g-file">Adjuntar Factura (PDF o Imagen, opcional)</Label>
            <Input
              id="g-file"
              type="file"
              accept=".pdf,image/*"
              onChange={(e) => setFacturaFile(e.target.files?.[0] ?? null)}
              className="pt-1.5"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setGastoOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={savingGasto}>
              {savingGasto ? "Guardando..." : "Guardar Gasto"}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={confirmEmitOpen}
        onClose={() => setConfirmEmitOpen(false)}
        onConfirm={handleEmitirAvisos}
        title="Confirmar Emisión de Avisos"
        description={`Se cerrará el borrador del periodo ${selectedPeriodo ? formatMonthYear(selectedPeriodo.mes, selectedPeriodo.anio) : ""}, se generarán los avisos de cobro y se enviarán las notificaciones configuradas. Esta acción es irreversible.`}
        confirmLabel="Emitir Avisos"
        variant="primary"
        loading={emitting}
      />

      <ConfirmDialog
        open={confirmCerrarOpen}
        onClose={() => setConfirmCerrarOpen(false)}
        onConfirm={handleCerrarPeriodo}
        title="Cerrar Periodo Contablemente"
        description={
          selectedPeriodo
            ? `¿Deseas cerrar el periodo ${formatMonthYear(selectedPeriodo.mes, selectedPeriodo.anio)}? El estado cambiará a 'cerrado' y quedará congelado en auditoría.`
            : ""
        }
        confirmLabel="Cerrar Periodo"
        variant="primary"
        loading={closingPeriodo}
      />

      <ConfirmDialog
        open={Boolean(anularGastoId)}
        onClose={() => setAnularGastoId(null)}
        onConfirm={handleConfirmAnularGasto}
        title="Anular Gasto"
        description="El gasto quedará marcado como anulado en el registro contable y quedará trazado en auditoría."
        confirmLabel="Confirmar Anulación"
        variant="destructive"
        loading={anulandoGasto}
        requireReason
        reasonLabel="Motivo de anulación"
        reasonPlaceholder="Ej. Factura duplicada o monto corregido..."
      />
    </div>
  );
}

