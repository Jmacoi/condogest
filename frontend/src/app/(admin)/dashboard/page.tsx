"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  AlertTriangle,
  Clock,
  DollarSign,
  ArrowRight,
  Building,
  CheckCircle2,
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
} from "recharts";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { useTheme } from "@/lib/theme-context";
import { formatMoney, formatRate } from "@/lib/format";
import type { DashboardAdminData } from "@/types/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

export default function DashboardPage() {
  const { activeMembresia } = useAuth();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme === "dark";
  const condoId = activeMembresia?.condominio.id;
  const [data, setData] = useState<DashboardAdminData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!condoId) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get<DashboardAdminData>("/dashboard/")
      .then((res) => {
        if (!cancelled) setData(res.data);
      })
      .catch((err) => {
        if (!cancelled) setError(extractErrorMessage(err, "No se pudo cargar el dashboard."));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [condoId]);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-32 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card className="border-rose-200 bg-rose-50 dark:border-rose-900 dark:bg-rose-950/40">
        <CardContent className="p-6 text-sm text-rose-800 dark:text-rose-200">{error || "Sin datos disponibles."}</CardContent>
      </Card>
    );
  }

  const base = data.moneda_base;
  const chartData = data.serie_mensual.map((item) => ({
    periodo: item.periodo,
    Facturado: Number(item.facturado_base),
    Recaudado: Number(item.recaudado_base),
  }));
  const solventesPct =
    data.total_inmuebles > 0 ? Math.round((data.inmuebles_solventes / data.total_inmuebles) * 100) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Dashboard Ejecutivo</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Resumen financiero y cobranza de{" "}
            <span className="font-medium text-slate-900 dark:text-slate-100">{activeMembresia?.condominio.nombre}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/gastos">
            <Button variant="outline" size="sm">
              Cargar Gastos
            </Button>
          </Link>
          <Link href="/conciliacion">
            <Button size="sm">
              Conciliar Pagos
              {data.pagos_por_validar > 0 && (
                <span className="ml-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-bold text-slate-950">
                  {data.pagos_por_validar}
                </span>
              )}
            </Button>
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-slate-600 dark:text-slate-400">Tasas BCV del Día</CardDescription>
            <DollarSign className="h-4 w-4 text-slate-500 dark:text-slate-400" />
          </CardHeader>
          <CardContent>
            <div className="space-y-1">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">USD / VES</span>
                <span className="text-lg font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  Bs. {formatRate(data.tasas.usd_ves)}
                </span>
              </div>
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">EUR / VES</span>
                <span className="text-base font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                  Bs. {formatRate(data.tasas.eur_ves)}
                </span>
              </div>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              {data.tasas.fecha_usd ? `Actualizado: ${data.tasas.fecha_usd}` : "Sin tasa registrada"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-slate-600 dark:text-slate-400">Recaudación del Mes</CardDescription>
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatMoney(data.recaudacion_mes_base, base)}
            </p>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Pagos aprobados en moneda base ({base})
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-slate-600 dark:text-slate-400">Morosidad Global</CardDescription>
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          </CardHeader>
          <CardContent>
            <div className="flex items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{data.porcentaje_morosidad}%</p>
              <Badge variant={Number(data.porcentaje_morosidad) > 25 ? "danger" : "warning"}>
                {formatMoney(data.deuda_total_base, base)}
              </Badge>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              De {formatMoney(data.facturado_total_base, base)} facturados
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-slate-600 dark:text-slate-400">Pagos por Validar</CardDescription>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{data.pagos_por_validar}</p>
            <Link
              href="/conciliacion"
              className="mt-1.5 inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
            >
              Ir a bandeja de conciliación <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Gráficos y Estado de Inmuebles */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Facturado vs. Recaudado por Periodo</CardTitle>
            <CardDescription>Evolución en moneda base ({base}) de los últimos periodos emitidos</CardDescription>
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <div className="flex h-64 flex-col items-center justify-center rounded-lg border border-dashed border-slate-200 dark:border-slate-700 text-center">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">Aún no hay periodos emitidos</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Emite tu primer periodo en Gastos y Periodos para ver la tendencia de cobranza.
                </p>
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={isDark ? "#1e293b" : "#e2e8f0"} vertical={false} />
                    <XAxis dataKey="periodo" tick={{ fill: isDark ? "#94a3b8" : "#475569", fontSize: 12 }} />
                    <YAxis tick={{ fill: isDark ? "#94a3b8" : "#475569", fontSize: 12 }} />
                    <Tooltip
                      formatter={(val: number) => formatMoney(val, base)}
                      contentStyle={{
                        borderRadius: "10px",
                        border: isDark ? "1px solid #334155" : "1px solid #e2e8f0",
                        backgroundColor: isDark ? "#0f172a" : "#ffffff",
                        color: isDark ? "#f8fafc" : "#0f172a",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px" }} />
                    <Bar dataKey="Facturado" fill={isDark ? "#64748b" : "#1e293b"} radius={[6, 6, 0, 0]} maxBarSize={44} />
                    <Bar dataKey="Recaudado" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Estado de Inmuebles</CardTitle>
            <CardDescription>Distribución de solvencia actual</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 p-4 border border-slate-200/80 dark:bg-slate-950/60 dark:border-slate-800">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">
                  <Building className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total unidades</p>
                  <p className="text-xl font-bold tabular-nums text-slate-900 dark:text-slate-100">{data.total_inmuebles}</p>
                </div>
              </div>
              <Badge variant="success">{solventesPct}% solventes</Badge>
            </div>

            <div className="space-y-3">
              <div>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" /> Solventes
                  </span>
                  <span className="font-semibold tabular-nums">{data.inmuebles_solventes}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-emerald-600 transition-all duration-300"
                    style={{ width: `${solventesPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex justify-between text-sm">
                  <span className="flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-400">
                    <AlertTriangle className="h-4 w-4" /> Con deuda pendiente
                  </span>
                  <span className="font-semibold tabular-nums">{data.inmuebles_morosos}</span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-rose-500 transition-all duration-300"
                    style={{ width: `${100 - solventesPct}%` }}
                  />
                </div>
              </div>
            </div>

            <Link href="/inmuebles" className="block pt-2">
              <Button variant="outline" className="w-full">
                Gestionar Inmuebles
              </Button>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

