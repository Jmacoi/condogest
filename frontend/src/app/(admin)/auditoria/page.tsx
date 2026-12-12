"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  History,
  RotateCcw,
  Search,
  ShieldCheck,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { AuditLogItem, AuditLogResponse } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString("es-VE", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function badgeVariantForAction(accion: string): "success" | "danger" | "warning" | "info" | "default" {
  const a = accion.toLowerCase();
  if (a.includes("aprobar") || a.includes("crear") || a.includes("emitir") || a.includes("pagar")) return "success";
  if (a.includes("anular") || a.includes("rechazar") || a.includes("eliminar")) return "danger";
  if (a.includes("editar") || a.includes("actualizar")) return "warning";
  return "info";
}

export default function AuditoriaPage() {
  const { activeMembresia } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;

  const [data, setData] = useState<AuditLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [accion, setAccion] = useState("");
  const [usuario, setUsuario] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [page, setPage] = useState(1);

  const [selected, setSelected] = useState<AuditLogItem | null>(null);

  const fetchLogs = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (accion) params.set("accion", accion);
        if (usuario.trim()) params.set("usuario", usuario.trim());
        if (desde) params.set("desde", desde);
        if (hasta) params.set("hasta", hasta);
        params.set("page", String(page));
        params.set("page_size", "25");

        const res = await api.get<AuditLogResponse>(`/auditoria/?${params.toString()}`, { signal });
        if (signal?.aborted) return;
        setData(res.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setError(extractErrorMessage(err, "No se pudo cargar el registro de auditoría."));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId, accion, usuario, desde, hasta, page]
  );

  useEffect(() => {
    const controller = new AbortController();
    void fetchLogs(controller.signal);
    return () => controller.abort();
  }, [fetchLogs]);

  function handleResetFilters() {
    setAccion("");
    setUsuario("");
    setDesde("");
    setHasta("");
    setPage(1);
  }

  const hasFilters = Boolean(accion || usuario.trim() || desde || hasta);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            <History className="h-6 w-6 text-[var(--neu-accent)]" />
            Registro de Auditoría
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Historial inmutable de operaciones financieras y administrativas en{" "}
            <span className="font-semibold text-[var(--neu-text-primary)]">{condo?.nombre}</span>
          </p>
        </div>
        <Badge variant="info" className="self-start sm:self-auto">
          <ShieldCheck className="mr-1 h-3.5 w-3.5" />
          Solo lectura • Inmutable
        </Badge>
      </div>

      {error && (
        <div
          role="alert"
          className="neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Filtros */}
      <Card>
        <CardContent className="pt-5 sm:pt-6">
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <Label htmlFor="aud-accion">Acción</Label>
              <Select
                id="aud-accion"
                value={accion}
                onChange={(e) => {
                  setAccion(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">Todas las acciones</option>
                {(data?.acciones_disponibles ?? []).map((a) => (
                  <option key={a} value={a}>
                    {a}
                  </option>
                ))}
              </Select>
            </div>

            <div>
              <Label htmlFor="aud-user">Usuario</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="aud-user"
                  value={usuario}
                  onChange={(e) => {
                    setUsuario(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Correo o nombre..."
                  className="pl-10"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="aud-desde">Desde</Label>
              <Input
                id="aud-desde"
                type="date"
                value={desde}
                onChange={(e) => {
                  setDesde(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div>
              <Label htmlFor="aud-hasta">Hasta</Label>
              <Input
                id="aud-hasta"
                type="date"
                value={hasta}
                onChange={(e) => {
                  setHasta(e.target.value);
                  setPage(1);
                }}
              />
            </div>

            <div className="flex items-end">
              <Button
                type="button"
                variant="outline"
                disabled={!hasFilters}
                onClick={handleResetFilters}
                className="w-full"
              >
                <RotateCcw className="h-4 w-4" />
                Limpiar filtros
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabla */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Eventos Registrados ({data?.count ?? 0})</CardTitle>
            <CardDescription>
              Página {data?.page ?? 1} de {data?.total_pages ?? 1}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--neu-text-secondary)]">
              Cargando eventos de auditoría...
            </div>
          ) : !data || data.results.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-12 text-center">
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                No hay registros de auditoría para los filtros seleccionados
              </p>
              <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                Las operaciones críticas (pagos, gastos, períodos, nómina, eliminaciones) se registran automáticamente.
              </p>
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                      <th className="py-3 pr-3 whitespace-nowrap">Fecha</th>
                      <th className="py-3 pr-3">Acción</th>
                      <th className="hidden sm:table-cell py-3 pr-3">Entidad</th>
                      <th className="hidden md:table-cell py-3 pr-3">Usuario</th>
                      <th className="py-3 text-right">Detalle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {data.results.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3.5 pr-3 text-xs tabular-nums whitespace-nowrap text-[var(--neu-text-secondary)]">
                          {formatDateTime(item.fecha_hora)}
                        </td>
                        <td className="py-3.5 pr-3">
                          <Badge variant={badgeVariantForAction(item.accion)}>{item.accion}</Badge>
                          <p className="mt-1 text-[11px] text-[var(--neu-text-secondary)] md:hidden truncate max-w-[160px]">
                            {item.usuario_nombre || item.usuario_email}
                          </p>
                        </td>
                        <td className="hidden sm:table-cell py-3.5 pr-3 font-mono text-xs text-[var(--neu-text-primary)]">
                          {item.tabla_afectada}
                        </td>
                        <td className="hidden md:table-cell py-3.5 pr-3">
                          <p className="text-xs font-semibold text-[var(--neu-text-primary)] truncate max-w-[200px]">
                            {item.usuario_nombre || "—"}
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-secondary)] truncate max-w-[200px]">
                            {item.usuario_email}
                          </p>
                        </td>
                        <td className="py-3.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelected(item)}
                            title="Ver detalle del evento"
                            aria-label={`Ver detalle de ${item.accion}`}
                            className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {data.total_pages > 1 && (
                <div className="mt-5 flex items-center justify-between gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    Anterior
                  </Button>
                  <span className="text-xs font-medium text-[var(--neu-text-secondary)] tabular-nums">
                    Página {data.page} de {data.total_pages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={data.page >= data.total_pages}
                    onClick={() => setPage((p) => Math.min(data.total_pages, p + 1))}
                  >
                    Siguiente
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Detalle de Auditoría`}
        description={selected ? `${selected.accion} • ${formatDateTime(selected.fecha_hora)}` : ""}
      >
        {selected && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 neu-pressed rounded-2xl p-3.5">
              <div>
                <p className="text-[var(--neu-text-secondary)]">Usuario</p>
                <p className="font-semibold text-[var(--neu-text-primary)] break-all">
                  {selected.usuario_nombre || selected.usuario_email}
                </p>
                <p className="text-[11px] text-[var(--neu-text-secondary)] break-all">{selected.usuario_email}</p>
              </div>
              <div>
                <p className="text-[var(--neu-text-secondary)]">Tabla / Registro</p>
                <p className="font-mono font-semibold text-[var(--neu-text-primary)]">{selected.tabla_afectada}</p>
                <p className="font-mono text-[10px] text-[var(--neu-text-secondary)] break-all">
                  {selected.registro_id}
                </p>
              </div>
            </div>

            {selected.datos_anteriores && (
              <div>
                <p className="mb-1.5 font-semibold text-[var(--neu-text-secondary)]">Datos anteriores</p>
                <pre className="neu-pressed max-h-48 overflow-auto rounded-2xl p-3 font-mono text-[11px] text-[var(--neu-text-primary)]">
                  {JSON.stringify(selected.datos_anteriores, null, 2)}
                </pre>
              </div>
            )}

            {selected.datos_nuevos && (
              <div>
                <p className="mb-1.5 font-semibold text-[var(--neu-text-secondary)]">Datos nuevos</p>
                <pre className="neu-pressed max-h-48 overflow-auto rounded-2xl p-3 font-mono text-[11px] text-[var(--neu-text-primary)]">
                  {JSON.stringify(selected.datos_nuevos, null, 2)}
                </pre>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <Button type="button" variant="outline" onClick={() => setSelected(null)}>
                Cerrar
              </Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
