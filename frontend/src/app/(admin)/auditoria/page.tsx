"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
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
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input, Label, Select } from "@/components/ui/input";

const ACCION_LABELS: Record<string, string> = {
  aprobar: "Pago aprobado",
  aprobar_pago: "Pago aprobado",
  rechazar: "Pago rechazado",
  rechazar_pago: "Pago rechazado",
  anular: "Registro anulado",
  anular_gasto: "Gasto anulado",
  cambiar_plan: "Cambio de plan",
  crear_condominio: "Condominio creado",
  editar_condominio: "Condominio actualizado",
  eliminar_condominio: "Condominio eliminado",
  editar_inmueble: "Inmueble actualizado",
  eliminar_inmueble: "Inmueble eliminado",
  revocar_acceso_residente: "Acceso de residente revocado",
  designar_administrador: "Administrador / Junta designado",
  cambiar_rol_equipo: "Rol administrativo actualizado",
  revocar_rol_equipo: "Rol administrativo revocado",
  responder_sugerencia: "Sugerencia respondida",
  emitir_avisos: "Avisos de cobro emitidos",
  aplicar_saldo_a_favor: "Saldo a favor aplicado",
  aplicar_mora: "Recargo por mora aplicado",
  movimiento_ingreso: "Ingreso en tesorería",
  movimiento_egreso: "Egreso en tesorería",
  movimiento_ajuste: "Ajuste en tesorería",
  transferencia_tesoreria: "Transferencia entre cuentas",
  anular_movimiento_cuenta: "Movimiento bancario anulado",
  fondo_reserva_aporte: "Aporte al fondo de reserva",
  fondo_reserva_retiro: "Retiro del fondo de reserva",
  anular_fondo_reserva: "Movimiento de fondo anulado",
  crear_proveedor: "Proveedor registrado",
  crear_factura_proveedor: "Factura de proveedor registrada",
  pagar_factura_proveedor: "Factura de proveedor pagada",
  anular_factura_proveedor: "Factura de proveedor anulada",
  crear_ticket: "Avería reportada",
  actualizar_ticket: "Ticket de mantenimiento actualizado",
  publicar_documento: "Documento oficial publicado",
  solicitar_reserva_area: "Reserva de área solicitada",
  reserva_aprobar: "Reserva de área aprobada",
  reserva_rechazar: "Reserva de área rechazada",
  crear_votacion: "Votación creada",
};

const TABLA_LABELS: Record<string, string> = {
  condominios_inmueble: "Inmueble",
  condominios_condominio: "Condominio",
  condominios_cuentabancariacondominio: "Cuenta bancaria",
  pagos_pago: "Pago",
  finanzas_gasto: "Gasto",
  finanzas_periodo: "Periodo contable",
  finanzas_avisocobro: "Aviso de cobro",
  finanzas_movimientocuenta: "Libro de bancos",
  finanzas_movimientofondoreserva: "Fondo de reserva",
  finanzas_proveedor: "Proveedor",
  finanzas_facturaproveedor: "Factura de proveedor",
  comunidad_sugerencia: "Buzón de sugerencias",
  comunidad_reunioncondominio: "Reunión / Asamblea",
  comunidad_ticketmantenimiento: "Mantenimiento",
  comunidad_documentocondominio: "Documento oficial",
  comunidad_reservaareacomun: "Reserva de área común",
  comunidad_votacioncondominio: "Votación",
  usuarios_miembrocondominio: "Acceso de miembro",
  suscripciones_suscripcioncondominio: "Suscripción / Plan",
  nomina_pagonomina: "Pago de nómina",
  nomina_empleado: "Personal / Empleado",
};

const CAMPO_LABELS: Record<string, string> = {
  propietario: "Propietario",
  estado_ocupacion: "Ocupación",
  deuda_inicial_base: "Deuda inicial",
  moroso_manual: "Marcado con mora",
  saldo_a_favor_base: "Saldo a favor",
  estado: "Estado",
  motivo: "Motivo",
  monto: "Monto",
  monto_base: "Monto",
  monto_original: "Monto original",
  monto_total_base: "Total del aviso",
  moneda: "Moneda",
  concepto: "Concepto",
  cuenta: "Cuenta",
  origen: "Cuenta de origen",
  destino: "Cuenta de destino",
  usuario: "Usuario",
  rol: "Rol",
  activo: "Acceso activo",
  plan: "Plan",
  nombre: "Nombre",
  categoria: "Categoría",
  titulo: "Título",
  prioridad: "Prioridad",
  costo_estimado_base: "Costo estimado",
  referencia: "Referencia",
  avisos: "Avisos generados",
  total_base: "Total facturado",
  recargo_mora: "Recargo por mora",
  descuento: "Descuento aplicado",
  excedente_a_saldo: "Excedente a saldo a favor",
  deuda_inicial_aplicada: "Abono a deuda inicial",
  proveedor: "Proveedor",
  numero: "Número de factura",
  area: "Área común",
  fecha: "Fecha",
  inmueble: "Inmueble",
  modo_conteo: "Modo de conteo",
  anulado: "Anulado",
};

const VALOR_LABELS: Record<string, string> = {
  sin_inquilino: "Sin inquilino / Desocupado",
  ocupado: "Ocupado (Propietario)",
  alquilado: "Alquilado (Inquilino)",
  por_validar: "Por validar",
  aprobado: "Aprobado",
  aprobada: "Aprobada",
  rechazado: "Rechazado",
  rechazada: "Rechazada",
  pendiente: "Pendiente",
  pagada: "Pagada",
  pagado: "Pagado",
  anulado: "Anulado",
  anulada: "Anulada",
  activo: "Activo",
  borrador: "Borrador",
  emitido: "Emitido",
  cerrado: "Cerrado",
  abierto: "Abierto",
  en_proceso: "En proceso",
  resuelto: "Resuelto",
  respondida: "Respondida",
  en_revision: "En revisión",
  por_unidad: "Por unidad",
  por_alicuota: "Ponderado por alícuota (%)",
  administrador: "Administrador",
  junta: "Junta de Condominio",
  propietario: "Propietario",
  inquilino: "Inquilino",
};

function formatActionLabel(accion: string): string {
  if (ACCION_LABELS[accion]) return ACCION_LABELS[accion];
  const clean = accion.replace(/_/g, " ").trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : accion;
}

function formatTablaLabel(tabla: string): string {
  if (TABLA_LABELS[tabla]) return TABLA_LABELS[tabla];
  const parts = tabla.split("_");
  const tail = parts.length > 1 ? parts.slice(1).join(" ") : tabla;
  return tail.charAt(0).toUpperCase() + tail.slice(1);
}

function formatFieldLabel(key: string): string {
  if (CAMPO_LABELS[key]) return CAMPO_LABELS[key];
  const clean = key.replace(/_/g, " ").trim();
  return clean.charAt(0).toUpperCase() + clean.slice(1);
}

function formatValue(val: unknown): string {
  if (val === null || val === undefined || val === "") return "Sin asignar";
  if (typeof val === "boolean") return val ? "Sí" : "No";
  if (typeof val === "string") {
    return VALOR_LABELS[val] ?? val;
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return "Ninguno";
    if (val.every((x) => typeof x === "string" || typeof x === "number")) {
      return val.join(", ");
    }
    return `${val.length} elemento(s)`;
  }
  if (typeof val === "object") {
    return Object.entries(val as Record<string, unknown>)
      .map(([k, v]) => `${formatFieldLabel(k)}: ${formatValue(v)}`)
      .join(" • ");
  }
  return String(val);
}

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
  if (a.includes("aprobar") || a.includes("crear") || a.includes("emitir") || a.includes("pagar") || a.includes("ingreso"))
    return "success";
  if (a.includes("anular") || a.includes("rechazar") || a.includes("eliminar") || a.includes("revocar"))
    return "danger";
  if (a.includes("editar") || a.includes("actualizar") || a.includes("cambiar") || a.includes("mora"))
    return "warning";
  return "info";
}

function buildHumanDiff(
  antes: Record<string, unknown> | null,
  despues: Record<string, unknown> | null
): { changed: { label: string; before: string; after: string }[]; staticItems: { label: string; value: string }[] } {
  const changed: { label: string; before: string; after: string }[] = [];
  const staticItems: { label: string; value: string }[] = [];

  if (antes && despues) {
    const keys = Array.from(new Set([...Object.keys(antes), ...Object.keys(despues)]));
    for (const k of keys) {
      const bStr = formatValue(antes[k]);
      const aStr = formatValue(despues[k]);
      if (bStr !== aStr) {
        changed.push({ label: formatFieldLabel(k), before: bStr, after: aStr });
      } else {
        staticItems.push({ label: formatFieldLabel(k), value: aStr });
      }
    }
    return { changed, staticItems };
  }

  const single = despues || antes || {};
  for (const [k, v] of Object.entries(single)) {
    staticItems.push({ label: formatFieldLabel(k), value: formatValue(v) });
  }
  return { changed, staticItems };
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
  const selectedDiff = selected ? buildHumanDiff(selected.datos_anteriores, selected.datos_nuevos) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            <History className="h-6 w-6 text-[var(--neu-accent)]" />
            Registro de Auditoría
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Historial de actividad y cambios importantes en{" "}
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
          <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-12">
            <div className="lg:col-span-3">
              <Label htmlFor="aud-accion">Tipo de actividad</Label>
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
                    {formatActionLabel(a)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="lg:col-span-3">
              <Label htmlFor="aud-user">Realizado por</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="aud-user"
                  value={usuario}
                  onChange={(e) => {
                    setUsuario(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Nombre o email"
                  className="pl-10"
                />
              </div>
            </div>

            <div className="lg:col-span-2">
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

            <div className="lg:col-span-2">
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

            <div className="flex items-end lg:col-span-2">
              <Button
                type="button"
                variant="outline"
                disabled={!hasFilters}
                onClick={handleResetFilters}
                className="w-full"
              >
                <RotateCcw className="h-4 w-4" />
                Limpiar
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Tabla */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Movimientos Registrados ({data?.count ?? 0})</CardTitle>
            <CardDescription>
              Página {data?.page ?? 1} de {data?.total_pages ?? 1}
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--neu-text-secondary)]">
              Cargando historial de auditoría...
            </div>
          ) : !data || data.results.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-12 text-center">
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                No hay registros para los filtros seleccionados
              </p>
              <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                Las operaciones importantes (pagos, gastos, inmuebles, accesos y tesorería) se guardan automáticamente.
              </p>
            </div>
          ) : (
            <>
              <ResponsiveTable caption="Registro de auditoría y actividades del condominio">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-3 pr-3 whitespace-nowrap">Fecha</th>
                    <th scope="col" className="py-3 pr-3">Actividad</th>
                    <th scope="col" className="hidden sm:table-cell py-3 pr-3">Módulo</th>
                    <th scope="col" className="hidden md:table-cell py-3 pr-3">Responsable</th>
                    <th scope="col" className="py-3 text-right">Detalle</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {data.results.map((item) => (
                      <tr key={item.id}>
                        <td className="py-3.5 pr-3 text-xs tabular-nums whitespace-nowrap text-[var(--neu-text-secondary)]">
                          {formatDateTime(item.fecha_hora)}
                        </td>
                        <td className="py-3.5 pr-3">
                          <Badge variant={badgeVariantForAction(item.accion)}>
                            {formatActionLabel(item.accion)}
                          </Badge>
                          <p className="mt-1 text-[11px] text-[var(--neu-text-secondary)] md:hidden truncate max-w-[170px]">
                            {item.usuario_nombre || item.usuario_email}
                          </p>
                        </td>
                        <td className="hidden sm:table-cell py-3.5 pr-3 text-xs font-medium text-[var(--neu-text-primary)]">
                          {formatTablaLabel(item.tabla_afectada)}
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
                            title="Ver detalle del movimiento"
                            aria-label={`Ver detalle de ${formatActionLabel(item.accion)}`}
                            className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </ResponsiveTable>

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
        title={selected ? formatActionLabel(selected.accion) : "Detalle de Auditoría"}
        description={selected ? formatDateTime(selected.fecha_hora) : ""}
      >
        {selected && selectedDiff && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 neu-pressed rounded-2xl p-4">
              <div>
                <p className="text-[11px] font-medium text-[var(--neu-text-secondary)]">Realizado por</p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--neu-text-primary)] break-all">
                  {selected.usuario_nombre || selected.usuario_email}
                </p>
                <p className="text-[11px] text-[var(--neu-text-secondary)] break-all">{selected.usuario_email}</p>
              </div>
              <div>
                <p className="text-[11px] font-medium text-[var(--neu-text-secondary)]">Sección afectada</p>
                <p className="mt-0.5 text-sm font-semibold text-[var(--neu-text-primary)]">
                  {formatTablaLabel(selected.tabla_afectada)}
                </p>
                <p className="mt-0.5">
                  <Badge variant={badgeVariantForAction(selected.accion)} className="text-[11px]">
                    {formatActionLabel(selected.accion)}
                  </Badge>
                </p>
              </div>
            </div>

            {selectedDiff.changed.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--neu-text-primary)]">Cambios realizados</p>
                <div className="space-y-2">
                  {selectedDiff.changed.map((ch) => (
                    <div key={ch.label} className="neu-pressed rounded-2xl px-3.5 py-2.5 space-y-1">
                      <p className="text-[11px] font-semibold text-[var(--neu-text-secondary)]">{ch.label}</p>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="line-through text-[var(--neu-text-secondary)]">{ch.before}</span>
                        <ArrowRight className="h-3.5 w-3.5 text-[var(--neu-accent)] shrink-0" />
                        <span className="font-semibold text-[var(--neu-accent)]">{ch.after}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {selectedDiff.staticItems.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-semibold text-[var(--neu-text-secondary)]">
                  {selectedDiff.changed.length > 0 ? "Otros datos del registro" : "Resumen de la operación"}
                </p>
                <div className="neu-pressed rounded-2xl p-3.5 grid gap-2.5 sm:grid-cols-2">
                  {selectedDiff.staticItems.map((it) => (
                    <div key={it.label} className="min-w-0">
                      <p className="text-[11px] text-[var(--neu-text-secondary)]">{it.label}</p>
                      <p className="font-medium text-[var(--neu-text-primary)] break-words">{it.value}</p>
                    </div>
                  ))}
                </div>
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
