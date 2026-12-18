"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  SlidersHorizontal,
  ArrowUp,
  ArrowDown,
  RotateCcw,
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
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { formatMoney, METODO_LABELS } from "@/lib/format";
import type { EstadisticasResponse, WidgetLayoutItem, WidgetSize } from "@/types/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Select } from "@/components/ui/input";
import { TasasBcvCard } from "@/components/finanzas/tasas-bcv-card";

const PIE_COLORS_LIGHT = ["#1f6e91", "#a4722e", "#116247", "#941e2c", "#5b6f8c", "#7a5016", "#4f8f86"];
const PIE_COLORS_DARK = ["#5ea2c1", "#dfb062", "#72e0b9", "#f89ba6", "#9fb3d1", "#f0ca86", "#7fc7bd"];

function gridSpanClass(size: WidgetSize): string {
  if (size === "lg") return "lg:col-span-12";
  if (size === "md") return "lg:col-span-6";
  return "sm:col-span-1 lg:col-span-3";
}

export default function EstadisticasModularesPage() {
  const { activeMembresia } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const PIE_COLORS = isDark ? PIE_COLORS_DARK : PIE_COLORS_LIGHT;
  const condoId = activeMembresia?.condominio.id;

  const [data, setData] = useState<EstadisticasResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [catTab, setCatTab] = useState<"grupo" | "tipo">("grupo");

  // Modal personalizar widgets
  const [configOpen, setConfigOpen] = useState(false);
  const [draftLayout, setDraftLayout] = useState<WidgetLayoutItem[]>([]);
  const [savingLayout, setSavingLayout] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.get<EstadisticasResponse>("/estadisticas/widgets/", { signal });
      if (signal?.aborted) return;
      setData(res.data);
      setDraftLayout(res.data.layout);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setError(extractErrorMessage(err, "No se pudieron cargar las estadísticas."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadData(controller.signal);
    return () => controller.abort();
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
    setSaveError(null);
    setFeedback(null);
    try {
      await api.put("/estadisticas/preferencias/", { layout: draftLayout });
      setConfigOpen(false);
      setFeedback("Configuración de widgets guardada.");
      await loadData();
    } catch (err) {
      setSaveError(extractErrorMessage(err, "No se pudieron guardar las preferencias."));
    } finally {
      setSavingLayout(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-9 w-72 animate-pulse rounded-2xl neu-pressed" />
        <div className="grid gap-5 lg:grid-cols-12">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-[22px] neu-surface lg:col-span-3" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="neu-pressed flex items-center gap-3 rounded-2xl p-4 text-sm font-medium text-[var(--neu-danger)]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{error || "Sin estadísticas disponibles."}</span>
          </div>
        </CardContent>
      </Card>
    );
  }

  const base = data.moneda_base;
  const visibleItems = data.layout.filter((item) => item.visible);
  const catalogoMap = Object.fromEntries(data.catalogo.map((c) => [c.id, c]));

  const tooltipStyle = {
    borderRadius: "16px",
    border: "1px solid var(--neu-border-muted)",
    backgroundColor: "var(--neu-bg)",
    boxShadow: "var(--neu-elevation-md)",
    color: "var(--neu-text-primary)",
    fontSize: "12px",
  };
  const tooltipItemStyle = {
    color: "var(--neu-text-primary)",
    fontWeight: 600,
  };
  const tooltipLabelStyle = {
    color: "var(--neu-text-secondary)",
    fontWeight: 600,
    marginBottom: "4px",
  };
  const barCursorStyle = {
    fill: isDark ? "rgba(248, 240, 224, 0.06)" : "rgba(26, 34, 30, 0.05)",
  };
  const axisColor = isDark ? "#c6c0b4" : "#48524c";
  const gridColor = isDark ? "#3f3c36" : "#cfc9bd";

  function renderWidget(item: WidgetLayoutItem) {
    const w = data!.widgets;

    if (item.id === "kpi_tasas_bcv" && w.kpi_tasas_bcv) {
      return (
        <TasasBcvCard
          tasas={w.kpi_tasas_bcv}
          showCruce
          onSynced={(updated) =>
            setData((prev) =>
              prev ? { ...prev, widgets: { ...prev.widgets, kpi_tasas_bcv: updated } } : prev
            )
          }
        />
      );
    }

    if (item.id === "kpi_recaudacion_mes" && w.kpi_recaudacion_mes) {
      const r = w.kpi_recaudacion_mes;
      return (
        <Card className="h-full">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">Recaudación del Mes</CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <TrendingUp className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-accent)]">
              {formatMoney(r.recaudacion_mes_base, base)}
            </p>
            <p className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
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
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">Morosidad Global</CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-danger)]">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">{m.porcentaje_morosidad}%</p>
              <Badge variant={Number(m.porcentaje_morosidad) > 25 ? "danger" : "warning"}>
                {formatMoney(m.deuda_total_base, base)}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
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
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">Fondo de Reserva</CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-info)]">
              <PiggyBank className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-info)]">
              {formatMoney(f.acumulado_base, base)}
            </p>
            <p className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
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
              <div className="neu-pressed rounded-2xl py-12 text-center text-sm text-[var(--neu-text-secondary)]">
                Sin periodos emitidos aún.
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                    <XAxis dataKey="periodo" axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <Tooltip
                      cursor={barCursorStyle}
                      formatter={(val: number) => formatMoney(val, base)}
                      contentStyle={tooltipStyle}
                      itemStyle={tooltipItemStyle}
                      labelStyle={tooltipLabelStyle}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px", color: "var(--neu-text-secondary)" }} />
                    <Bar dataKey="Facturado" fill={isDark ? "#a6a094" : "#48524c"} radius={[8, 8, 0, 0]} maxBarSize={42} />
                    <Bar dataKey="Recaudado" fill={isDark ? "#5ea2c1" : "#1f6e91"} radius={[8, 8, 0, 0]} maxBarSize={42} />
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
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <CardTitle>Morosidad por Categoría</CardTitle>
              <CardDescription>Comparativa por edificio/piso o tipo de unidad</CardDescription>
            </div>
            <div className="neu-pressed inline-flex rounded-2xl p-1 text-xs shrink-0">
              <button
                type="button"
                onClick={() => setCatTab("grupo")}
                className={`rounded-xl px-3 py-1.5 font-semibold transition-all cursor-pointer ${
                  catTab === "grupo"
                    ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                    : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
                }`}
              >
                Edificio / Zona
              </button>
              <button
                type="button"
                onClick={() => setCatTab("tipo")}
                className={`rounded-xl px-3 py-1.5 font-semibold transition-all cursor-pointer ${
                  catTab === "tipo"
                    ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                    : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
                }`}
              >
                Tipo Unidad
              </button>
            </div>
          </CardHeader>
          <CardContent>
            {rows.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-12 text-center text-sm text-[var(--neu-text-secondary)]">
                Sin datos de facturación por categoría.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} layout="vertical" margin={{ left: 10 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 12 }} />
                    <YAxis type="category" dataKey="nombre" width={110} axisLine={false} tickLine={false} tick={{ fill: axisColor, fontSize: 11 }} />
                    <Tooltip
                      cursor={barCursorStyle}
                      formatter={(val: number) => formatMoney(val, base)}
                      contentStyle={tooltipStyle}
                      itemStyle={tooltipItemStyle}
                      labelStyle={tooltipLabelStyle}
                    />
                    <Bar dataKey="Deuda" fill={isDark ? "#f89ba6" : "#941e2c"} radius={[0, 8, 8, 0]} maxBarSize={24} />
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
              <div className="neu-pressed rounded-2xl py-12 text-center text-sm text-[var(--neu-text-secondary)]">
                Sin pagos aprobados registrados.
              </div>
            ) : (
              <div className="grid items-center gap-4 sm:grid-cols-2">
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={rows}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={48}
                        outerRadius={80}
                        paddingAngle={rows.length > 1 ? 2 : 0}
                        stroke="none"
                      >
                        {rows.map((_, idx) => (
                          <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} stroke="none" />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(val: number) => formatMoney(val, base)}
                        labelFormatter={() => ""}
                        contentStyle={tooltipStyle}
                        itemStyle={tooltipItemStyle}
                        labelStyle={{ display: "none" }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <div className="space-y-2.5 text-xs">
                  {rows.map((r, idx) => (
                    <div key={r.name} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 truncate text-[var(--neu-text-primary)]">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                        />
                        <span className="truncate font-medium">{r.name}</span>
                      </span>
                      <span className="font-semibold tabular-nums shrink-0 text-[var(--neu-text-primary)]">
                        {r.porcentaje}%
                      </span>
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
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
              {ag.rangos.map((r) => (
                <div key={r.id} className="neu-pressed rounded-2xl p-3.5">
                  <p className="text-[11px] font-medium text-[var(--neu-text-secondary)]">{r.label}</p>
                  <p className="mt-1 text-base font-bold tabular-nums text-[var(--neu-text-primary)] whitespace-nowrap">
                    {formatMoney(r.monto_base, base)}
                  </p>
                  <p className="text-[11px] text-[var(--neu-text-secondary)]">{r.avisos} avisos</p>
                </div>
              ))}
            </div>

            {ag.top_morosos.length > 0 && (
              <ResponsiveTable caption="Principales inmuebles con mayor deuda pendiente">
                <thead>
                  <tr className="text-xs uppercase text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-2.5 pr-3">Inmueble</th>
                    <th scope="col" className="hidden sm:table-cell py-2.5 pr-4">Categoría</th>
                    <th scope="col" className="py-2.5 pr-3">Propietario</th>
                    <th scope="col" className="hidden sm:table-cell py-2.5 pr-4 text-right">Avisos</th>
                    <th scope="col" className="py-2.5 pr-3 text-right">Mora</th>
                    <th scope="col" className="py-2.5 text-right whitespace-nowrap">Deuda ({base})</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {ag.top_morosos.map((m) => (
                      <tr key={m.inmueble_id}>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-[var(--neu-text-primary)]">{m.inmueble}</p>
                          <p className="text-[11px] text-[var(--neu-text-secondary)] sm:hidden">
                            {m.categoria} • {m.avisos} {m.avisos === 1 ? "aviso" : "avisos"}
                          </p>
                        </td>
                        <td className="hidden sm:table-cell py-3 pr-4 text-xs text-[var(--neu-text-secondary)]">{m.categoria}</td>
                        <td className="py-3 pr-3 text-xs sm:text-sm text-[var(--neu-text-primary)]">{m.propietario}</td>
                        <td className="hidden sm:table-cell py-3 pr-4 text-right tabular-nums text-[var(--neu-text-primary)]">{m.avisos}</td>
                        <td className="py-3 pr-3 text-right whitespace-nowrap">
                          <Badge variant={m.max_dias_mora > 60 ? "danger" : m.max_dias_mora > 0 ? "warning" : "default"}>
                            {m.max_dias_mora} d
                          </Badge>
                        </td>
                        <td className="py-3 text-right font-bold tabular-nums whitespace-nowrap text-[var(--neu-text-primary)]">
                          {formatMoney(m.deuda_base, base)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </ResponsiveTable>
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
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Estadísticas Modulares
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Activa, oculta, reordena y dimensiona tus indicadores financieros de{" "}
            <span className="font-semibold text-[var(--neu-text-primary)]">{activeMembresia?.condominio.nombre}</span>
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
        <div className="neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-accent)]">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {visibleItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-sm text-[var(--neu-text-secondary)]">
              Todos los widgets están ocultos. Usa &quot;Personalizar Widgets&quot; para activar los que necesites.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-12">
          {visibleItems.map((item) => (
            <div key={item.id} className={`min-w-0 ${gridSpanClass(item.size)}`}>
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
          {saveError && (
            <div role="alert" className="neu-pressed flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{saveError}</span>
            </div>
          )}
          {draftLayout.map((item, idx) => {
            const meta = catalogoMap[item.id];
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 rounded-2xl bg-[var(--neu-bg)] p-4 shadow-[var(--neu-elevation-sm)] sm:flex-row sm:items-center sm:justify-between"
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
                    className="mt-1 h-4 w-4 rounded accent-[var(--neu-accent)] cursor-pointer"
                  />
                  <div>
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{meta?.titulo ?? item.id}</p>
                    <p className="text-xs text-[var(--neu-text-secondary)]">{meta?.descripcion}</p>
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
                    className="h-10 min-h-0 w-28 py-1.5 text-xs"
                  >
                    <option value="sm">Pequeño</option>
                    <option value="md">Mediano</option>
                    <option value="lg">Ancho</option>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="h-10 w-10 min-h-0"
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
                    className="h-10 w-10 min-h-0"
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

          <div className="flex flex-wrap items-center justify-between gap-2 pt-4">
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
