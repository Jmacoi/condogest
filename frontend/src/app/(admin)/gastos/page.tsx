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
} from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, formatMonthYear } from "@/lib/format";
import type { Gasto, GrupoInmueble, Inmueble, Periodo } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";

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

  const loadBase = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [pRes, iRes, gRes] = await Promise.all([
        api.get<Periodo[]>("/periodos/"),
        api.get<Inmueble[]>("/inmuebles/"),
        api.get<GrupoInmueble[]>("/grupos-inmuebles/"),
      ]);
      setPeriodos(pRes.data);
      setInmuebles(iRes.data);
      setGrupos(gRes.data);
      setSelectedPeriodoId((prev) =>
        pRes.data.some((p) => p.id === prev) ? prev : (pRes.data[0]?.id ?? "")
      );
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los periodos.") });
    } finally {
      setLoading(false);
    }
  }, [condoId]);

  const loadGastos = useCallback(async (periodoId: string) => {
    if (!periodoId) {
      setGastos([]);
      return;
    }
    try {
      const res = await api.get<Gasto[]>(`/gastos/?periodo=${periodoId}`);
      setGastos(res.data);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los gastos.") });
    }
  }, []);

  useEffect(() => {
    void loadBase();
  }, [loadBase]);

  useEffect(() => {
    void loadGastos(selectedPeriodoId);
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
      });
      setPeriodoOpen(false);
      await loadBase();
      setSelectedPeriodoId(res.data.id);
      setFeedback({ type: "success", text: `Periodo ${formatMonthYear(res.data.mes, res.data.anio)} creado en borrador.` });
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

  async function handleAnularGasto(gastoId: string) {
    setFeedback(null);
    try {
      await api.post(`/gastos/${gastoId}/anular/`, { motivo: "Anulado desde panel administrativo" });
      setFeedback({ type: "success", text: "Gasto anulado y registrado en auditoría." });
      await Promise.all([loadBase(), loadGastos(selectedPeriodoId)]);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo anular el gasto.") });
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

  const activos = gastos.filter((g) => !g.anulado);
  const totalActivos = activos.reduce((acc, g) => acc + Number(g.monto_base), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Gastos y Periodos</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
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

      {/* Selector de Periodos */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {periodos.map((p) => {
          const isSelected = p.id === selectedPeriodoId;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => setSelectedPeriodoId(p.id)}
              className={`rounded-xl border p-4 text-left transition-all cursor-pointer ${
                isSelected
                  ? "border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-950 shadow-sm"
                  : "border-slate-200 bg-white text-slate-900 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-100 dark:hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">{formatMonthYear(p.mes, p.anio)}</span>
                <Badge
                  variant={p.estado === "emitido" ? "success" : p.estado === "borrador" ? "warning" : "default"}
                >
                  {p.estado}
                </Badge>
              </div>
              <p className={`mt-2 text-lg font-bold tabular-nums ${isSelected ? "text-white dark:text-slate-950" : "text-slate-900 dark:text-slate-100"}`}>
                {formatMoney(p.total_gastos_base, base)}
              </p>
              <p className={`mt-0.5 text-xs ${isSelected ? "text-slate-300 dark:text-slate-600" : "text-slate-500 dark:text-slate-400"}`}>
                {p.cantidad_gastos} gastos • {p.cantidad_avisos} avisos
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
              <CardTitle className="flex items-center gap-2">
                <span>Gastos de {formatMonthYear(selectedPeriodo.mes, selectedPeriodo.anio)}</span>
                <Badge variant={selectedPeriodo.estado === "emitido" ? "success" : "warning"}>
                  {selectedPeriodo.estado}
                </Badge>
              </CardTitle>
              <CardDescription>
                Subtotal gastos activos: <strong className="text-slate-900 dark:text-slate-100">{formatMoney(totalActivos, base)}</strong>
                {condo && Number(condo.porcentaje_fondo_reserva) > 0 && (
                  <span> (+ {condo.porcentaje_fondo_reserva}% fondo de reserva al emitir)</span>
                )}
              </CardDescription>
            </div>

            {selectedPeriodo.estado === "borrador" && (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => setGastoOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Registrar Gasto
                </Button>
                <Button
                  variant="primary"
                  onClick={handleEmitirAvisos}
                  disabled={emitting || activos.length === 0}
                >
                  <Send className="h-4 w-4" />
                  {emitting ? "Emitiendo..." : "Emitir Avisos de Cobro"}
                </Button>
              </div>
            )}
          </CardHeader>

          <CardContent>
            {loading ? (
              <div className="py-10 text-center text-sm text-slate-500 dark:text-slate-400">Cargando gastos...</div>
            ) : gastos.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 py-12 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">No hay gastos cargados en este periodo</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Agrega los gastos del mes para poder emitir los avisos de cobro.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 pr-4">Categoría / Descripción</th>
                      <th className="py-3 pr-4">Proveedor</th>
                      <th className="py-3 pr-4">Reparto</th>
                      <th className="py-3 pr-4 text-right">Monto ({base})</th>
                      <th className="py-3 pr-4">Factura</th>
                      <th className="py-3 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {gastos.map((g) => (
                      <tr key={g.id} className={g.anulado ? "bg-slate-50/70 dark:bg-slate-950/40 opacity-60" : "hover:bg-slate-50/80 dark:hover:bg-slate-800/50"}>
                        <td className="py-3.5 pr-4">
                          <p className={`font-semibold ${g.anulado ? "line-through text-slate-500 dark:text-slate-500" : "text-slate-900 dark:text-slate-100"}`}>
                            {g.categoria}
                          </p>
                          {g.descripcion && <p className="text-xs text-slate-500 dark:text-slate-400">{g.descripcion}</p>}
                        </td>
                        <td className="py-3.5 pr-4 text-slate-700 dark:text-slate-300">{g.proveedor || "—"}</td>
                        <td className="py-3.5 pr-4">
                          <Badge variant="default">
                            {REPARTO_LABELS[g.tipo_reparto]}
                            {g.inmueble_label ? ` (${g.inmueble_label})` : ""}
                            {g.grupo_objetivo_label ? ` • ${g.grupo_objetivo_label}` : ""}
                          </Badge>
                        </td>
                        <td className="py-3.5 pr-4 text-right font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(g.monto_base, base)}
                        </td>
                        <td className="py-3.5 pr-4">
                          {g.archivo_factura_url ? (
                            <a
                              href={g.archivo_factura_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 dark:text-sky-400 hover:underline"
                            >
                              <FileText className="h-3.5 w-3.5" /> Ver factura
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400 dark:text-slate-500">Sin adjunto</span>
                          )}
                        </td>
                        <td className="py-3.5 text-right">
                          {g.anulado ? (
                            <Badge variant="danger">Anulado</Badge>
                          ) : selectedPeriodo.estado === "borrador" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleAnularGasto(g.id)}
                              className="text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-950/50"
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
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="py-12 text-center text-sm text-slate-500">
            Crea un periodo contable para comenzar a registrar gastos.
          </CardContent>
        </Card>
      )}

      {/* Modal Nuevo Periodo */}
      <Dialog open={periodoOpen} onClose={() => setPeriodoOpen(false)} title="Crear Periodo Contable">
        <form onSubmit={handleCreatePeriodo} className="space-y-4">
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
    </div>
  );
}

