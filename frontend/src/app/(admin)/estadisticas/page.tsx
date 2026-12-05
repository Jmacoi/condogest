"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  PiggyBank,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { formatMoney, formatRate, METODO_LABELS } from "@/lib/format";
import type { EstadisticasResponse, WidgetLayoutItem, WidgetSize } from "@/types/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";

const PIE_COLORS = ["#059669", "#0284c7", "#6366f1", "#d97706", "#e11d48", "#8b5cf6", "#14b8a6"];

function gridSpanClass(size: WidgetSize): string {
  if (size === "lg") return "lg:col-span-12";
  if (size === "md") return "lg:col-span-6";
  return "sm:col-span-1 lg:col-span-3";
}

export default function EstadisticasModularesPage() {
  const { activeMembresia } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const condoId = activeMembresia?.condominio.id;

  const [data, setData] = useState<EstadisticasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catTab, setCatTab] = useState<"grupo" | "tipo">("grupo");

  // Modal personalizar widgets
  const [configOpen, setConfigOpen] = useState(false);
  const [draftLayout, setDraftLayout] = useState<WidgetLayoutItem[]>([]);
  const [savingLayout, setSavingLayout] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<EstadisticasResponse>("/estadisticas/widgets/");
      setData(res.data);
      setDraftLayout(res.data.layout);
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudieron cargar las estadísticas."));
    } finally {
      setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function moveItem(index: number, delta: -1 | 1) {
    const next = [...draftLayout];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    setDraftLayout(next);
  }

  function resetDefault() {
    if (!data) return;
    setDraftLayout(
      data.catalogo.map((c) => ({
        id: c.id,
        visible: c.default_visible,
        size: c.default_size,
      }))
    );
  }

  async function savePreferences() {
    setSavingLayout(true);
    setFeedback(null);
    try {
      await api.put("/estadisticas/preferencias/", { layout: draftLayout });
      setConfigOpen(false);
      setFeedback("Configuración de widgets guardada.");
      await loadData();
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudieron guardar las preferencias."));
    } finally {
      setSavingLayout(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-72 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 lg:grid-cols-12">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800 lg:col-span-3" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40">
        <CardContent className="flex items-center gap-2 p-6 text-sm text-rose-800 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error || "Sin estadísticas disponibles."}</span>
        </CardContent>
      </Card>
    );
  }

  const base = data.moneda_base;
  const visibleItems = data.layout.filter((item) => item.visible);
  const catalogoMap = Object.fromEntries(data.catalogo.map((c) => [c.id, c]));

  const tooltipStyle = {
    borderRadius: "10px",
    border: isDark ? "1px solid #334155" : "1px solid #e2e8f0",
    backgroundColor: isDark ? "#0f172a" : "#ffffff",
    color: isDark ? "#f8fafc" : "#0f172a",
    fontSize: "12px",
  };
  const axisColor = isDark ? "#94a3b8" : "#475569";
  const gridColor = isDark ? "#1e293b" : "#e2e8f0";

  function renderWidget(item: WidgetLayoutItem) {
    const w = data!.widgets;

    if (item.id === "kpi_tasas_bcv" && w.kpi_tasas_bcv) {
      const t = w.kpi_tasas_bcv;
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium">Tasas BCV del Día</CardDescription>
            <DollarSign className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </CardHeader>
          <CardContent className="space-y-1">
            <div className="flex justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">USD / VES</span>
              <span className="font-bold tabular-nums">Bs. {formatRate(t.usd_ves)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">EUR / VES</span>
              <span className="font-semibold tabular-nums">Bs. {formatRate(t.eur_ves)}</span>
            </div>
            {t.eur_usd && (
              <p className="pt-1 text-xs text-slate-500 dark:text-slate-400 font-mono">Cruce EUR/USD: {t.eur_usd}</p>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.id === "kpi_recaudacion_mes" && w.kpi_recaudacion_mes) {
      const r = w.kpi_recaudacion_mes;
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium">Recaudación del Mes</CardDescription>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatMoney(r.recaudacion_mes_base, base)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {r.pagos_por_validar} pagos pendientes de conciliación
            </p>
          </CardContent>
        </Card>
      );
    }

    if (item.id === "kpi_morosidad" && w.kpi_morosidad) {
      const m = w.kpi_morosidad;
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium">Morosidad Global</CardDescription>
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums">{m.porcentaje_morosidad}%</p>
              <Badge variant={Number(m.porcentaje_morosidad) > 25 ? "danger" : "warning"}>
                {formatMoney(m.deuda_total_base, base)}
              </Badge>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {m.inmuebles_solventes}/{m.total_inmuebles} inmuebles solventes
            </p>
          </CardContent>
        </Card>
      );
    }

    if (item.id === "kpi_fondo_reserva" && w.kpi_fondo_reserva) {
      const f = w.kpi_fondo_reserva;
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium">Fondo de Reserva</CardDescription>
            <PiggyBank className="h-4 w-4 text-sky-600 dark:text-sky-400" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {formatMoney(f.acumulado_base, base)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Tasa configurada: {f.porcentaje_configurado}%
            </p>
          </CardContent>
        </Card>
      );
    }

    if (item.id === "chart_facturado_vs_recaudado" && w.chart_facturado_vs_recaudado) {
      const rows = w.chart_facturado_vs_recaudado.map((r) => ({
        periodo: r.periodo,
        Facturado: Number(r.facturado_base),
        Recaudado: Number(r.recaudado_base),
      }));
      return (
        <Card className="h-full">
          <CardHeader>
            <CardTitle>Facturado vs. Recaudado</CardTitle>
            <CardDescription>Evolución histórica en {base} (últimos 12 periodos)</CardDescription>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Sin periodos emitidos aún.</p>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis dataKey="periodo" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis tick={{ fill: axisColor, fontSize: 12 }} />
                    <Tooltip formatter={(val: number) => formatMoney(val, base)} contentStyle={tooltipStyle} />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Facturado" fill={isDark ? "#64748b" : "#1e293b"} radius={[6, 6, 0, 0]} maxBarSize={42} />
                    <Bar dataKey="Recaudado" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={42} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.id === "chart_morosidad_por_categoria" && w.chart_morosidad_por_categoria) {
      const mcat = w.chart_morosidad_por_categoria;
      const rows =
        catTab === "grupo"
          ? mcat.por_grupo.map((r) => ({ nombre: r.categoria, Deuda: Number(r.deuda_base), Facturado: Number(r.facturado_base) }))
          : mcat.por_tipo_unidad.map((r) => ({ nombre: r.tipo, Deuda: Number(r.deuda_base), Facturado: Number(r.facturado_base) }));
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-start justify-between gap-2">
            <div>
              <CardTitle>Morosidad por Categoría</CardTitle>
              <CardDescription>Comparativa por edificio/piso o tipo de unidad</CardDescription>
            </div>
            <div className="flex rounded-lg border border-slate-200 dark:border-slate-800 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setCatTab("grupo")}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  catTab === "grupo" ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950" : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Edificio / Zona
              </button>
              <button
                type="button"
                onClick={() => setCatTab("tipo")}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
                  catTab === "tipo" ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950" : "text-slate-600 dark:text-slate-400"
                }`}
              >
                Tipo Unidad
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Sin datos de facturación por categoría.</p>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} layout="vertical" margin={{ left: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis type="number" tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis type="category" dataKey="nombre" width={110} tick={{ fill: axisColor, fontSize: 11 }} />
                    <Tooltip formatter={(val: number) => formatMoney(val, base)} contentStyle={tooltipStyle} />
                    <Bar dataKey="Deuda" fill="#e11d48" radius={[0, 6, 6, 0]} maxBarSize={24} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.id === "chart_metodos_pago" && w.chart_metodos_pago) {
      const rows = w.chart_metodos_pago.map((m) => ({
        name: METODO_LABELS[m.metodo] ?? m.label,
        value: Number(m.total_base),
        porcentaje: m.porcentaje,
        cantidad: m.cantidad,
      }));
      return (
        <Card className="h-full">
          <CardHeader>
            <CardTitle>Métodos de Pago</CardTitle>
            <CardDescription>Distribución de ingresos aprobados en {base}</CardDescription>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <p className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">Sin pagos aprobados registrados.</p>
            ) : (
              <div className="grid items-center gap-4 sm:grid-cols-2">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={rows} dataKey="value" nameKey="name" innerRadius={48} outerRadius={80} paddingAngle={2}>
                        {rows.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatMoney(val, base)} contentStyle={tooltipStyle} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2 text-xs">
                  {rows.map((r, idx) => (
                    <div key={r.name} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                        />
                        <span className="truncate">{r.name}</span>
                      </span>
                      <span className="font-semibold tabular-nums shrink-0">{r.porcentaje}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    if (item.id === "table_antiguedad_saldos" && w.table_antiguedad_saldos) {
      const ag = w.table_antiguedad_saldos;
      return (
        <Card className="h-full">
          <CardHeader>
            <CardTitle>Antigüedad de Saldos (Aging Report)</CardTitle>
            <CardDescription>Distribución de cuentas por cobrar según días de mora y top morosos</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="grid gap-3 sm:grid-cols-5">
              {ag.rangos.map((r) => (
                <div
                  key={r.id}
                  className="rounded-xl border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950/60 p-3"
                >
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{r.label}</p>
                  <p className="mt-1 text-base font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatMoney(r.monto_base, base)}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{r.avisos} avisos</p>
                </div>
              ))}
            </div>

            {ag.top_morosos.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-4">Inmueble</th>
                      <th className="py-2 pr-4">Categoría</th>
                      <th className="py-2 pr-4">Propietario</th>
                      <th className="py-2 pr-4 text-right">Avisos</th>
                      <th className="py-2 pr-4 text-right">Días Mora</th>
                      <th className="py-2 text-right">Deuda ({base})</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {ag.top_morosos.map((m) => (
                      <tr key={m.inmueble_id}>
                        <td className="py-2.5 pr-4 font-semibold">{m.inmueble}</td>
                        <td className="py-2.5 pr-4 text-xs text-slate-500 dark:text-slate-400">{m.categoria}</td>
                        <td className="py-2.5 pr-4">{m.propietario}</td>
                        <td className="py-2.5 pr-4 text-right tabular-nums">{m.avisos}</td>
                        <td className="py-2.5 pr-4 text-right">
                          <Badge variant={m.max_dias_mora > 60 ? "danger" : m.max_dias_mora > 0 ? "warning" : "default"}>
                            {m.max_dias_mora} d
                          </Badge>
                        </td>
                        <td className="py-2.5 text-right font-bold tabular-nums">
                          {formatMoney(m.deuda_base, base)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      );
    }

    return null;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Estadísticas Modulares
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Activa, oculta, reordena y dimensiona tus indicadores financieros de{" "}
            <span className="font-medium text-slate-900 dark:text-slate-100">{activeMembresia?.condominio.nombre}</span>
          </p>
        </div>
        <Button
          variant="outline"
          onClick={() => {
            setDraftLayout(data.layout);
            setConfigOpen(true);
          }}
        >
          <SlidersHorizontal className="h-4 w-4" />
          Personalizar Widgets
        </Button>
      </div>

      {feedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 dark:border-emerald-800/70 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {visibleItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Todos los widgets están ocultos. Usa &quot;Personalizar Widgets&quot; para activar los que necesites.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-12">
          {visibleItems.map((item) => (
            <div key={item.id} className={gridSpanClass(item.size)}>
              {renderWidget(item)}
            </div>
          ))}
        </div>
      )}

      {/* Modal Personalizar Widgets */}
      <Dialog
        open={configOpen}
        onClose={() => setConfigOpen(false)}
        title="Personalizar Widgets de Estadísticas"
        description="El orden y visibilidad se guardan por usuario y condominio."
        maxWidthClass="max-w-2xl"
      >
        <div className="space-y-3">
          {draftLayout.map((item, idx) => {
            const meta = catalogoMap[item.id];
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <label className="flex items-start gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={item.visible}
                    onChange={(e) => {
                      const next = [...draftLayout];
                      next[idx] = { ...item, visible: e.target.checked };
                      setDraftLayout(next);
                    }}
                    className="mt-1 h-4 w-4 rounded border-slate-300"
                  />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">{meta?.titulo ?? item.id}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{meta?.descripcion}</p>
                  </div>
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <Select
                    aria-label={`Tamaño de ${meta?.titulo ?? item.id}`}
                    value={item.size}
                    onChange={(e) => {
                      const next = [...draftLayout];
                      next[idx] = { ...item, size: e.target.value as WidgetSize };
                      setDraftLayout(next);
                    }}
                    className="h-9 w-28 text-xs"
                  >
                    <option value="sm">Pequeño</option>
                    <option value="md">Mediano</option>
                    <option value="lg">Ancho</option>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    disabled={idx === 0}
                    onClick={() => moveItem(idx, -1)}
                    aria-label="Subir widget"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-9 w-9"
                    disabled={idx === draftLayout.length - 1}
                    onClick={() => moveItem(idx, 1)}
                    aria-label="Bajar widget"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
            <Button type="button" variant="ghost" size="sm" onClick={resetDefault}>
              <RotateCcw className="h-3.5 w-3.5" />
              Restablecer por defecto
            </Button>
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={() => setConfigOpen(false)}>
                Cancelar
              </Button>
              <Button type="button" variant="primary" onClick={savePreferences} disabled={savingLayout}>
                {savingLayout ? "Guardando..." : "Guardar Diseño"}
              </Button>
            </div>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
