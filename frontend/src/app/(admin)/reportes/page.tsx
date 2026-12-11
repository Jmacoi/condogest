"use client";

import React, { useEffect, useState } from "react";
import { FileSpreadsheet, FileText, Download, Award, AlertCircle } from "lucide-react";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, formatMonthYear } from "@/lib/format";
import type { AvisoCobro, Inmueble, Pago, Periodo } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select } from "@/components/ui/input";

export default function ReportesPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [gastosPeriodo, setGastosPeriodo] = useState("");
  const [avisos, setAvisos] = useState<AvisoCobro[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!condoId) return;
    let cancelled = false;
    Promise.all([
      api.get<Periodo[]>("/periodos/"),
      api.get<AvisoCobro[]>("/avisos/"),
      api.get<Pago[]>("/pagos/?estado=aprobado"),
      api.get<Inmueble[]>("/inmuebles/"),
    ])
      .then(([pRes, aRes, pgRes, iRes]) => {
        if (cancelled) return;
        setPeriodos(pRes.data);
        setAvisos(aRes.data);
        setPagos(pgRes.data);
        setInmuebles(iRes.data);
      })
      .catch((err) => {
        if (!cancelled) setError(extractErrorMessage(err, "No se pudieron cargar los reportes."));
      });
    return () => {
      cancelled = true;
    };
  }, [condoId]);

  async function runDownload(key: string, endpoint: string, filename: string) {
    setDownloading(key);
    setError(null);
    try {
      await downloadProtectedFile(endpoint, filename);
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo descargar el documento."));
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">Centro de Reportes</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Descarga reportes contables en Excel con fórmulas vivas y documentos ejecutivos en PDF
        </p>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-800/70 dark:bg-rose-950/50 px-4 py-3 text-sm text-rose-800 dark:text-rose-200">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Reportes Excel */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 mb-2">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <CardTitle>Cuadro de Morosidad</CardTitle>
            <CardDescription>Deuda pendiente por inmueble con totales y fórmulas Excel.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="w-full"
              disabled={downloading === "morosidad"}
              onClick={() => runDownload("morosidad", "/reportes/morosidad.xlsx", "morosidad.xlsx")}
            >
              <Download className="h-4 w-4" />
              {downloading === "morosidad" ? "Generando..." : "Descargar Excel (.xlsx)"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-400 mb-2">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <CardTitle>Relación de Gastos</CardTitle>
            <CardDescription>Detalle contable de gastos por periodo o acumulado.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Select
              value={gastosPeriodo}
              onChange={(e) => setGastosPeriodo(e.target.value)}
              aria-label="Filtrar gastos por periodo"
            >
              <option value="">Todos los periodos</option>
              {periodos.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatMonthYear(p.mes, p.anio)}
                </option>
              ))}
            </Select>
            <Button
              variant="outline"
              className="w-full"
              disabled={downloading === "gastos"}
              onClick={() =>
                runDownload(
                  "gastos",
                  gastosPeriodo ? `/reportes/gastos.xlsx?periodo=${gastosPeriodo}` : "/reportes/gastos.xlsx",
                  "gastos.xlsx"
                )
              }
            >
              <Download className="h-4 w-4" />
              {downloading === "gastos" ? "Generando..." : "Descargar Excel (.xlsx)"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 mb-2">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <CardTitle>Pagos Conciliados</CardTitle>
            <CardDescription>Histórico de pagos aprobados con tasas BCV y equivalentes.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="w-full"
              disabled={downloading === "pagos"}
              onClick={() => runDownload("pagos", "/reportes/pagos.xlsx", "pagos-conciliados.xlsx")}
            >
              <Download className="h-4 w-4" />
              {downloading === "pagos" ? "Generando..." : "Descargar Excel (.xlsx)"}
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400 mb-2">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <CardTitle>Directorio Inmuebles</CardTitle>
            <CardDescription>Unidades, propietarios, alícuotas, saldos y estado de solvencia.</CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="outline"
              className="w-full"
              disabled={downloading === "inmuebles"}
              onClick={() => runDownload("inmuebles", "/reportes/inmuebles.xlsx", "inmuebles.xlsx")}
            >
              <Download className="h-4 w-4" />
              {downloading === "inmuebles" ? "Generando..." : "Descargar Excel (.xlsx)"}
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Documentos PDF */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-600 dark:text-slate-400" />
              Avisos de Cobro (PDF)
            </CardTitle>
            <CardDescription>Últimos avisos emitidos con equivalentes BCV al día</CardDescription>
          </CardHeader>
          <CardContent>
            {avisos.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500 dark:text-slate-400">No hay avisos emitidos.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto pl-1 pr-4 py-1">
                {avisos.slice(0, 15).map((a) => (
                  <div key={a.id} className="flex items-center justify-between gap-3 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {a.inmueble_label} • #{a.numero_recibo}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Periodo {a.periodo_label} • {formatMoney(a.monto_total_base, base)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      className="shrink-0"
                      disabled={downloading === `aviso-${a.id}`}
                      onClick={() =>
                        runDownload(`aviso-${a.id}`, `/reportes/avisos/${a.id}/pdf/`, `aviso-${a.numero_recibo}.pdf`)
                      }
                    >
                      <Download className="h-3.5 w-3.5" />
                      PDF
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              Cartas de Solvencia y Recibos (PDF)
            </CardTitle>
            <CardDescription>Solo los inmuebles con deuda 0,00 pueden emitir solvencia</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto pl-1 pr-4 py-1">
              {inmuebles.map((inm) => {
                const solvente = Number(inm.deuda_base) <= 0;
                return (
                  <div key={inm.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {inm.torre_o_zona ? `${inm.torre_o_zona} ` : ""}
                        {inm.identificador}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Deuda: {formatMoney(inm.deuda_base, base)}
                      </p>
                    </div>
                    {solvente ? (
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        disabled={downloading === `solv-${inm.id}`}
                        onClick={() =>
                          runDownload(
                            `solv-${inm.id}`,
                            `/reportes/inmuebles/${inm.id}/solvencia/`,
                            `solvencia-${inm.identificador}.pdf`
                          )
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        Solvencia
                      </Button>
                    ) : (
                      <Badge variant="danger" className="shrink-0">Con deuda</Badge>
                    )}
                  </div>
                );
              })}
            </div>

            {pagos.length > 0 && (
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Recibos de Pago Aprobados
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto pl-1 pr-4 py-1">
                  {pagos.slice(0, 8).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0 text-xs">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">{p.inmueble_label}</span>
                        <span className="text-slate-500 dark:text-slate-400">
                          {" "}
                          • {p.fecha_pago} • {formatMoney(p.monto_equivalente_base, base)}
                        </span>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="shrink-0"
                        disabled={downloading === `rec-${p.id}`}
                        onClick={() =>
                          runDownload(`rec-${p.id}`, `/reportes/pagos/${p.id}/recibo/`, `recibo-${p.id}.pdf`)
                        }
                      >
                        <Download className="h-3.5 w-3.5" />
                        Recibo
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

