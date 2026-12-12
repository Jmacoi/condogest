"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  TrendingUp,
  AlertTriangle,
  Clock,
  ArrowRight,
  Building,
  CheckCircle2,
  Mail,
  MailWarning,
  MessageSquareText,
  UserCheck,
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
import { formatMoney } from "@/lib/format";
import type { DashboardAdminData } from "@/types/api";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TasasBcvCard } from "@/components/finanzas/tasas-bcv-card";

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
        <div className="h-9 w-64 animate-pulse rounded-2xl neu-pressed" />
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-36 animate-pulse rounded-[22px] neu-surface" />
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="h-80 animate-pulse rounded-[22px] neu-surface lg:col-span-2" />
          <div className="h-80 animate-pulse rounded-[22px] neu-surface" />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="p-6">
          <div className="neu-pressed flex items-center gap-3 rounded-2xl p-4 text-sm font-medium text-[var(--neu-danger)]">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <span>{error || "Sin datos disponibles."}</span>
          </div>
        </CardContent>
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Dashboard Ejecutivo
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Resumen financiero y cobranza de{" "}
            <span className="font-semibold text-[var(--neu-text-primary)]">
              {activeMembresia?.condominio.nombre}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-3">
          <Link href="/gastos">
            <Button variant="outline" size="sm">
              Cargar Gastos
            </Button>
          </Link>
          <Link href="/conciliacion">
            <Button size="sm">
              Conciliar Pagos
              {data.pagos_por_validar > 0 && (
                <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold neu-pressed text-[var(--neu-warning)]">
                  {data.pagos_por_validar}
                </span>
              )}
            </Button>
          </Link>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <TasasBcvCard
          tasas={data.tasas}
          onSynced={(updated) => setData((prev) => (prev ? { ...prev, tasas: updated } : prev))}
        />

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Recaudación del Mes
            </CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <TrendingUp className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-accent)]">
              {formatMoney(data.recaudacion_mes_base, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">
              Pagos aprobados en moneda base ({base})
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Morosidad Global
            </CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-danger)]">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                {data.porcentaje_morosidad}%
              </p>
              <Badge variant={Number(data.porcentaje_morosidad) > 25 ? "danger" : "warning"}>
                {formatMoney(data.deuda_total_base, base)}
              </Badge>
            </div>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">
              De {formatMoney(data.facturado_total_base, base)} facturados
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Pagos por Validar
            </CardDescription>
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-warning)]">
              <Clock className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {data.pagos_por_validar}
            </p>
            <Link
              href="/conciliacion"
              className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
            >
              Ir a bandeja de conciliación <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Correos y Notificaciones Pendientes */}
      {data.correos_pendientes && (
        <Card>
          <CardHeader className="flex flex-col gap-2 pb-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex items-center gap-2 text-base">
                <Mail className="h-4 w-4 text-[var(--neu-accent)]" />
                Correos y Notificaciones Pendientes
              </CardTitle>
              <CardDescription>
                Resumen rápido de cobranzas por enviar, correos con error, buzón y solicitudes de vecinos
              </CardDescription>
            </div>
            <Badge
              variant={
                data.correos_pendientes.correos_fallidos > 0
                  ? "danger"
                  : data.correos_pendientes.total > 0
                    ? "warning"
                    : "success"
              }
              className="w-fit shrink-0"
            >
              {data.correos_pendientes.total === 0
                ? "Todo al día"
                : `${data.correos_pendientes.total} pendiente(s)`}
            </Badge>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              href="/morosidad"
              className="neu-pressed flex items-center justify-between gap-3 rounded-2xl p-3.5 transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--neu-text-secondary)]">Cobranza por enviar</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                  {data.correos_pendientes.morosos_sin_notificar}
                </p>
              </div>
              <MailWarning
                className={`h-5 w-5 shrink-0 ${
                  data.correos_pendientes.morosos_sin_notificar > 0
                    ? "text-[var(--neu-warning)]"
                    : "text-[var(--neu-text-secondary)]"
                }`}
              />
            </Link>

            <Link
              href="/morosidad"
              className="neu-pressed flex items-center justify-between gap-3 rounded-2xl p-3.5 transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--neu-text-secondary)]">Correos fallidos (30d)</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                  {data.correos_pendientes.correos_fallidos}
                </p>
              </div>
              <AlertTriangle
                className={`h-5 w-5 shrink-0 ${
                  data.correos_pendientes.correos_fallidos > 0
                    ? "text-[var(--neu-danger)]"
                    : "text-[var(--neu-text-secondary)]"
                }`}
              />
            </Link>

            <Link
              href="/comunidad"
              className="neu-pressed flex items-center justify-between gap-3 rounded-2xl p-3.5 transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--neu-text-secondary)]">Buzón sin responder</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                  {data.correos_pendientes.sugerencias_abiertas}
                </p>
              </div>
              <MessageSquareText
                className={`h-5 w-5 shrink-0 ${
                  data.correos_pendientes.sugerencias_abiertas > 0
                    ? "text-[var(--neu-info)]"
                    : "text-[var(--neu-text-secondary)]"
                }`}
              />
            </Link>

            <Link
              href="/inmuebles"
              className="neu-pressed flex items-center justify-between gap-3 rounded-2xl p-3.5 transition-transform hover:-translate-y-0.5"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium text-[var(--neu-text-secondary)]">Solicitudes vecinos</p>
                <p className="mt-0.5 text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                  {data.correos_pendientes.solicitudes_residentes}
                </p>
              </div>
              <UserCheck
                className={`h-5 w-5 shrink-0 ${
                  data.correos_pendientes.solicitudes_residentes > 0
                    ? "text-[var(--neu-accent)]"
                    : "text-[var(--neu-text-secondary)]"
                }`}
              />
            </Link>
          </CardContent>
        </Card>
      )}

      {/* Gráficos y Estado de Inmuebles */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle>Facturado vs. Recaudado por Periodo</CardTitle>
            <CardDescription>
              Evolución en moneda base ({base}) de los últimos periodos emitidos
            </CardDescription>
          </CardHeader>
          <CardContent>
            {chartData.length === 0 ? (
              <div className="neu-pressed flex h-64 flex-col items-center justify-center rounded-2xl p-6 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                  Aún no hay periodos emitidos
                </p>
                <p className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
                  Emite tu primer periodo en Gastos y Periodos para ver la tendencia de cobranza.
                </p>
              </div>
            ) : (
              <div className="h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke={isDark ? "#373c43" : "#cbd5e1"}
                      vertical={false}
                    />
                    <XAxis
                      dataKey="periodo"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: isDark ? "#cbd5e1" : "#475569", fontSize: 12 }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: isDark ? "#cbd5e1" : "#475569", fontSize: 12 }}
                    />
                    <Tooltip
                      formatter={(val: number) => formatMoney(val, base)}
                      contentStyle={{
                        borderRadius: "16px",
                        border: "none",
                        backgroundColor: "var(--neu-bg)",
                        boxShadow: "var(--neu-elevation-md)",
                        color: "var(--neu-text-primary)",
                        fontSize: "12px",
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: "12px", color: "var(--neu-text-secondary)" }} />
                    <Bar
                      dataKey="Facturado"
                      fill={isDark ? "#94a3b8" : "#334155"}
                      radius={[8, 8, 0, 0]}
                      maxBarSize={44}
                    />
                    <Bar
                      dataKey="Recaudado"
                      fill={isDark ? "#10b981" : "#065f46"}
                      radius={[8, 8, 0, 0]}
                      maxBarSize={44}
                    />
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
            <div className="neu-pressed flex items-center justify-between rounded-2xl p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-2xl neu-surface text-[var(--neu-accent)]">
                  <Building className="h-5 w-5" />
                </div>
                <div>
                  <p className="text-xs text-[var(--neu-text-secondary)]">Total unidades</p>
                  <p className="text-xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                    {data.total_inmuebles}
                  </p>
                </div>
              </div>
              <Badge variant="success">{solventesPct}% solventes</Badge>
            </div>

            <div className="space-y-4">
              <div>
                <div className="mb-2 flex justify-between text-sm">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--neu-accent)]">
                    <CheckCircle2 className="h-4 w-4" /> Solventes
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--neu-text-primary)]">
                    {data.inmuebles_solventes}
                  </span>
                </div>
                <div className="neu-pressed h-3 w-full overflow-hidden rounded-full p-0.5">
                  <div
                    className="h-full rounded-full bg-[var(--neu-accent)] transition-all duration-300"
                    style={{ width: `${solventesPct}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-2 flex justify-between text-sm">
                  <span className="flex items-center gap-1.5 font-semibold text-[var(--neu-danger)]">
                    <AlertTriangle className="h-4 w-4" /> Con deuda pendiente
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--neu-text-primary)]">
                    {data.inmuebles_morosos}
                  </span>
                </div>
                <div className="neu-pressed h-3 w-full overflow-hidden rounded-full p-0.5">
                  <div
                    className="h-full rounded-full bg-[var(--neu-danger)] transition-all duration-300"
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

