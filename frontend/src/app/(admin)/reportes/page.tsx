"use client";

import React, { useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, FileText, Download, Award, AlertCircle, Mail, CheckCircle2, Search } from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, formatMonthYear } from "@/lib/format";
import type { AvisoCobro, Inmueble, Pago, Periodo } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Select } from "@/components/ui/input";

export default function ReportesPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [gastosPeriodo, setGastosPeriodo] = useState("");
  const [avisos, setAvisos] = useState<AvisoCobro[]>([]);
  const [pagos, setPagos] = useState<Pago[]>([]);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchDoc, setSearchDoc] = useState("");
  const [avisosLimit, setAvisosLimit] = useState(20);
  const [pagosLimit, setPagosLimit] = useState(15);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [sendingKey, setSendingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!condoId) return;
    const controller = new AbortController();
    setLoading(true);
    setFeedback(null);
    setGastosPeriodo("");
    Promise.all([
      api.get<Periodo[]>("/periodos/", { signal: controller.signal }),
      api.get<AvisoCobro[]>("/avisos/", { signal: controller.signal }),
      api.get<Pago[]>("/pagos/?estado=aprobado", { signal: controller.signal }),
      api.get<Inmueble[]>("/inmuebles/", { signal: controller.signal }),
    ])
      .then(([pRes, aRes, pgRes, iRes]) => {
        if (controller.signal.aborted) return;
        setPeriodos(pRes.data);
        setAvisos(aRes.data);
        setPagos(pgRes.data);
        setInmuebles(iRes.data);
      })
      .catch((err) => {
        if (axios.isCancel(err) || controller.signal.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los reportes.") });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [condoId]);

  const filteredAvisos = useMemo(() => {
    const q = searchDoc.trim().toLowerCase();
    if (!q) return avisos;
    return avisos.filter(
      (a) =>
        a.inmueble_label.toLowerCase().includes(q) ||
        a.numero_recibo.toLowerCase().includes(q) ||
        a.periodo_label.toLowerCase().includes(q)
    );
  }, [avisos, searchDoc]);

  const filteredInmuebles = useMemo(() => {
    const q = searchDoc.trim().toLowerCase();
    if (!q) return inmuebles;
    return inmuebles.filter(
      (i) =>
        i.identificador.toLowerCase().includes(q) ||
        (i.torre_o_zona || "").toLowerCase().includes(q) ||
        (i.propietario_nombre || "").toLowerCase().includes(q)
    );
  }, [inmuebles, searchDoc]);

  const filteredPagos = useMemo(() => {
    const q = searchDoc.trim().toLowerCase();
    if (!q) return pagos;
    return pagos.filter(
      (p) =>
        p.inmueble_label.toLowerCase().includes(q) ||
        (p.referencia || "").toLowerCase().includes(q) ||
        p.fecha_pago.toLowerCase().includes(q)
    );
  }, [pagos, searchDoc]);

  async function runDownload(key: string, endpoint: string, filename: string) {
    setDownloading(key);
    setFeedback(null);
    try {
      await downloadProtectedFile(endpoint, filename);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo descargar el documento.") });
    } finally {
      setDownloading(null);
    }
  }

  async function runSendEmail(key: string, endpoint: string) {
    setSendingKey(key);
    setFeedback(null);
    try {
      const res = await api.post<{ detail: string }>(endpoint);
      setFeedback({ type: "success", text: res.data.detail || "Documento enviado por correo." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar el correo.") });
    } finally {
      setSendingKey(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">Centro de Reportes</h1>
        <p className="text-sm text-[var(--neu-text-secondary)]">
          Descarga reportes contables en Excel con fórmulas vivas y documentos ejecutivos en PDF
        </p>
      </div>

      {feedback && (
        <div
          role="status"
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

      {/* Balance Mensual PDF para Asambleas */}
      {periodos.length > 0 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-[var(--neu-accent)]" aria-hidden="true" />
                Balance Mensual / Estado de Ingresos y Egresos (PDF)
              </CardTitle>
              <CardDescription>
                Informe oficial para asambleas: gastos por categoría, saldos de Tesorería, Fondo de Reserva y morosidad.
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Select
                aria-label="Seleccionar periodo para Balance PDF"
                value={gastosPeriodo || periodos[0]?.id || ""}
                onChange={(e) => setGastosPeriodo(e.target.value)}
                className="w-full sm:w-64"
              >
                {periodos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatMonthYear(p.mes, p.anio)} ({p.estado})
                  </option>
                ))}
              </Select>
              <Button
                variant="primary"
                isLoading={downloading === "balance-pdf"}
                disabled={downloading === "balance-pdf"}
                onClick={() => {
                  const targetId = gastosPeriodo || periodos[0]?.id;
                  if (!targetId) return;
                  const per = periodos.find((p) => p.id === targetId);
                  const fname = per ? `balance-${per.anio}-${String(per.mes).padStart(2, "0")}.pdf` : "balance.pdf";
                  void runDownload("balance-pdf", `/reportes/periodos/${targetId}/balance-pdf/`, fname);
                }}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Descargar Balance PDF
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      {/* Reportes Excel */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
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
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-info)]">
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
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-text-secondary)]">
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
            <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-warning)]">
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

      {/* Buscador de documentos PDF */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs text-[var(--neu-text-secondary)]">
          Documentos disponibles: <strong>{avisos.length}</strong> avisos • <strong>{inmuebles.length}</strong> inmuebles •{" "}
          <strong>{pagos.length}</strong> recibos aprobados
        </p>
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
          <Input
            value={searchDoc}
            onChange={(e) => setSearchDoc(e.target.value)}
            placeholder="Filtrar por apto, recibo o referencia..."
            className="pl-10"
            aria-label="Filtrar documentos PDF"
          />
        </div>
      </div>

      {/* Documentos PDF */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--neu-text-secondary)]" />
              Avisos de Cobro (PDF)
            </CardTitle>
            <CardDescription>
              Mostrando {Math.min(avisosLimit, filteredAvisos.length)} de {filteredAvisos.length} avisos emitidos
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="space-y-3 py-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-12 animate-pulse rounded-2xl neu-pressed" />
                ))}
              </div>
            ) : filteredAvisos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
                No hay avisos emitidos que coincidan.
              </div>
            ) : (
              <div className="space-y-2">
                <div className="divide-y divide-[var(--neu-shadow-dark)]/25 max-h-80 overflow-y-auto pl-1 pr-4 py-1">
                  {filteredAvisos.slice(0, avisosLimit).map((a) => (
                    <div key={a.id} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--neu-text-primary)] truncate">
                          {a.inmueble_label} • #{a.numero_recibo}
                        </p>
                        <p className="text-xs text-[var(--neu-text-secondary)]">
                          Periodo {a.periodo_label} • {formatMoney(a.monto_total_base, base)}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={sendingKey === `mail-aviso-${a.id}`}
                          onClick={() => runSendEmail(`mail-aviso-${a.id}`, `/reportes/avisos/${a.id}/enviar-correo/`)}
                          title="Reenviar aviso por correo al residente"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {sendingKey === `mail-aviso-${a.id}` ? "..." : "Enviar"}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={downloading === `aviso-${a.id}`}
                          onClick={() =>
                            runDownload(`aviso-${a.id}`, `/reportes/avisos/${a.id}/pdf/`, `aviso-${a.numero_recibo}.pdf`)
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          PDF
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                {filteredAvisos.length > avisosLimit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full"
                    onClick={() => setAvisosLimit((prev) => prev + 25)}
                  >
                    Ver más avisos ({filteredAvisos.length - avisosLimit} restantes)
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Award className="h-4 w-4 text-[var(--neu-accent)]" />
              Cartas de Solvencia y Recibos (PDF)
            </CardTitle>
            <CardDescription>Solo los inmuebles solventes (sin deuda ni mora manual) pueden emitir solvencia</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {loading ? (
              <div className="space-y-3 py-2">
                {[1, 2, 3].map((n) => (
                  <div key={n} className="h-11 animate-pulse rounded-2xl neu-pressed" />
                ))}
              </div>
            ) : (
              <div className="divide-y divide-[var(--neu-shadow-dark)]/25 max-h-48 overflow-y-auto pl-1 pr-4 py-1">
                {filteredInmuebles.map((inm) => {
                  const solvente = !inm.es_moroso && Number(inm.deuda_base) <= 0;
                  return (
                    <div key={inm.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-[var(--neu-text-primary)] truncate">
                          {inm.torre_o_zona ? `${inm.torre_o_zona} ` : ""}
                          {inm.identificador}
                        </p>
                        <p className="text-xs text-[var(--neu-text-secondary)]">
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
            )}

            {filteredPagos.length > 0 && (
              <div className="pt-3">
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                  Recibos de Pago Aprobados ({Math.min(pagosLimit, filteredPagos.length)} de {filteredPagos.length})
                </p>
                <div className="divide-y divide-[var(--neu-shadow-dark)]/25 max-h-40 overflow-y-auto pl-1 pr-4 py-1">
                  {filteredPagos.slice(0, pagosLimit).map((p) => (
                    <div key={p.id} className="flex items-center justify-between gap-3 py-2">
                      <div className="min-w-0 text-xs">
                        <span className="font-semibold text-[var(--neu-text-primary)]">{p.inmueble_label}</span>
                        <span className="text-[var(--neu-text-secondary)]">
                          {" "}
                          • {p.fecha_pago} • {formatMoney(p.monto_equivalente_base, base)}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={sendingKey === `mail-rec-${p.id}`}
                          onClick={() => runSendEmail(`mail-rec-${p.id}`, `/reportes/pagos/${p.id}/enviar-recibo/`)}
                          title="Enviar recibo PDF por correo al residente"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          {sendingKey === `mail-rec-${p.id}` ? "..." : "Enviar"}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={downloading === `rec-${p.id}`}
                          onClick={() =>
                            runDownload(`rec-${p.id}`, `/reportes/pagos/${p.id}/recibo/`, `recibo-${p.id}.pdf`)
                          }
                        >
                          <Download className="h-3.5 w-3.5" />
                          Recibo
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
                {filteredPagos.length > pagosLimit && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="mt-1 w-full"
                    onClick={() => setPagosLimit((prev) => prev + 20)}
                  >
                    Ver más recibos ({filteredPagos.length - pagosLimit} restantes)
                  </Button>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

