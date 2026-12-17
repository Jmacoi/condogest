"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  FileText,
  Pencil,
  Plus,
  Truck,
  Upload,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, formatMonthYear } from "@/lib/format";
import type {
  FacturaProveedor,
  MonedaOriginal,
  Periodo,
  Proveedor,
  TesoreriaResumen,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

const CATEGORIAS_PROVEEDOR = [
  "Vigilancia y Seguridad",
  "Ascensores",
  "Electricidad",
  "Plomería e Hidroneumático",
  "Limpieza y Jardinería",
  "Fumigación",
  "Mantenimiento General",
  "Servicios Públicos",
  "Otro",
];

export default function ProveedoresPage() {
  const { activeMembresia } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;
  const base = condo?.moneda_base ?? "USD";
  const canWrite = activeMembresia?.rol === "administrador" || activeMembresia?.rol === "superadmin";

  const [tab, setTab] = useState<"facturas" | "directorio">("facturas");
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [facturas, setFacturas] = useState<FacturaProveedor[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [tesoreria, setTesoreria] = useState<TesoreriaResumen | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterEstado, setFilterEstado] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal Proveedor
  const [provOpen, setProvOpen] = useState(false);
  const [editingProv, setEditingProv] = useState<Proveedor | null>(null);
  const [savingProv, setSavingProv] = useState(false);
  const [provForm, setProvForm] = useState({
    nombre: "",
    rif_o_documento: "",
    categoria: "Mantenimiento General",
    telefono: "",
    email: "",
    datos_pago: "",
  });

  // Modal Factura
  const [facOpen, setFacOpen] = useState(false);
  const [savingFac, setSavingFac] = useState(false);
  const [facFile, setFacFile] = useState<File | null>(null);
  const [facForm, setFacForm] = useState({
    proveedor: "",
    numero_factura: "",
    fecha_emision: todayISO(),
    fecha_vencimiento: todayISO(),
    concepto: "",
    moneda_original: base as MonedaOriginal,
    monto_original: "",
  });

  // Modal Pagar Factura
  const [payingFac, setPayingFac] = useState<FacturaProveedor | null>(null);
  const [savingPay, setSavingPay] = useState(false);
  const [payForm, setPayForm] = useState({
    fecha_pago: todayISO(),
    referencia_pago: "",
    cuenta_id: "",
    periodo_id: "",
  });

  // Modal Anular Factura
  const [anularFac, setAnularFac] = useState<FacturaProveedor | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState("");
  const [anulando, setAnulando] = useState(false);

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const q = filterEstado ? `?estado=${filterEstado}` : "";
        const [pRes, fRes, perRes, tRes] = await Promise.all([
          api.get<Proveedor[]>("/proveedores/", { signal }),
          api.get<FacturaProveedor[]>(`/facturas-proveedores/${q}`, { signal }),
          api.get<Periodo[]>("/periodos/", { signal }).catch(() => ({ data: [] as Periodo[] })),
          api.get<TesoreriaResumen>("/tesoreria/resumen/", { signal }).catch(() => ({ data: null as TesoreriaResumen | null })),
        ]);
        if (signal?.aborted) return;
        setProveedores(pRes.data);
        setFacturas(fRes.data);
        setPeriodos(perRes.data);
        setTesoreria(tRes.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar Proveedores y CxP.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId, filterEstado]
  );

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const periodosBorrador = useMemo(() => periodos.filter((p) => p.estado === "borrador"), [periodos]);
  const facturasPendientes = useMemo(() => facturas.filter((f) => f.estado === "pendiente"), [facturas]);
  const totalPorPagar = useMemo(
    () => facturasPendientes.reduce((acc, f) => acc + Number(f.monto_equivalente_base), 0),
    [facturasPendientes]
  );
  const proximasOVencidas = useMemo(
    () => facturasPendientes.filter((f) => f.dias_para_vencer !== null && f.dias_para_vencer <= 7),
    [facturasPendientes]
  );
  const proveedoresActivos = useMemo(() => proveedores.filter((p) => p.activo), [proveedores]);

  function openNewProv() {
    setEditingProv(null);
    setProvForm({
      nombre: "",
      rif_o_documento: "",
      categoria: "Mantenimiento General",
      telefono: "",
      email: "",
      datos_pago: "",
    });
    setProvOpen(true);
  }

  function openEditProv(p: Proveedor) {
    setEditingProv(p);
    setProvForm({
      nombre: p.nombre,
      rif_o_documento: p.rif_o_documento || "",
      categoria: p.categoria || "Mantenimiento General",
      telefono: p.telefono || "",
      email: p.email || "",
      datos_pago: p.datos_pago || "",
    });
    setProvOpen(true);
  }

  async function handleSaveProv(e: React.FormEvent) {
    e.preventDefault();
    setSavingProv(true);
    setFeedback(null);
    try {
      if (editingProv) {
        await api.patch(`/proveedores/${editingProv.id}/`, provForm);
        setFeedback({ type: "success", text: "Proveedor actualizado correctamente." });
      } else {
        await api.post("/proveedores/", provForm);
        setFeedback({ type: "success", text: "Proveedor registrado con datos cifrados AES-256." });
      }
      setProvOpen(false);
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar el proveedor.") });
    } finally {
      setSavingProv(false);
    }
  }

  function openNewFactura() {
    setFacFile(null);
    setFacForm({
      proveedor: proveedoresActivos[0]?.id || proveedores[0]?.id || "",
      numero_factura: "",
      fecha_emision: todayISO(),
      fecha_vencimiento: todayISO(),
      concepto: "",
      moneda_original: base,
      monto_original: "",
    });
    setFacOpen(true);
  }

  async function handleSaveFactura(e: React.FormEvent) {
    e.preventDefault();
    setSavingFac(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("proveedor", facForm.proveedor);
      fd.append("numero_factura", facForm.numero_factura.trim());
      fd.append("fecha_emision", facForm.fecha_emision);
      fd.append("fecha_vencimiento", facForm.fecha_vencimiento);
      fd.append("concepto", facForm.concepto.trim());
      fd.append("moneda_original", facForm.moneda_original);
      fd.append("monto_original", facForm.monto_original);
      if (facFile) {
        fd.append("archivo_factura", facFile);
      }
      await api.post("/facturas-proveedores/", fd);
      setFacOpen(false);
      setFeedback({ type: "success", text: "Factura de proveedor registrada en Cuentas por Pagar." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar la factura.") });
    } finally {
      setSavingFac(false);
    }
  }

  function openPayModal(f: FacturaProveedor) {
    setPayingFac(f);
    setPayForm({
      fecha_pago: todayISO(),
      referencia_pago: "",
      cuenta_id: tesoreria?.cuentas[0]?.id || "",
      periodo_id: periodosBorrador[0]?.id || "",
    });
  }

  async function handleConfirmPay(e: React.FormEvent) {
    e.preventDefault();
    if (!payingFac) return;
    setSavingPay(true);
    setFeedback(null);
    try {
      await api.post(`/facturas-proveedores/${payingFac.id}/pagar/`, {
        fecha_pago: payForm.fecha_pago,
        referencia_pago: payForm.referencia_pago.trim(),
        cuenta_id: payForm.cuenta_id || null,
        periodo_id: payForm.periodo_id || null,
      });
      setPayingFac(null);
      setFeedback({
        type: "success",
        text: "Pago registrado correctamente. Se actualizaron Gastos y Tesorería según las opciones elegidas.",
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el pago.") });
    } finally {
      setSavingPay(false);
    }
  }

  async function handleConfirmAnular(e: React.FormEvent) {
    e.preventDefault();
    if (!anularFac) return;
    setAnulando(true);
    setFeedback(null);
    try {
      await api.post(`/facturas-proveedores/${anularFac.id}/anular/`, {
        motivo: motivoAnulacion.trim(),
      });
      setAnularFac(null);
      setMotivoAnulacion("");
      setFeedback({ type: "success", text: "Factura anulada correctamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo anular la factura.") });
    } finally {
      setAnulando(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            <Truck className="h-6 w-6 text-[var(--neu-accent)]" />
            Proveedores y Cuentas por Pagar
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Directorio cifrado, control de facturas con adjuntos y pago integrado a Gastos y Tesorería
          </p>
        </div>
        {canWrite && (
          <div className="flex flex-wrap gap-2.5">
            <Button variant="outline" onClick={openNewProv}>
              <Plus className="h-4 w-4" />
              Nuevo Proveedor
            </Button>
            <Button variant="primary" disabled={proveedores.length === 0} onClick={openNewFactura}>
              <FileText className="h-4 w-4" />
              Registrar Factura
            </Button>
          </div>
        )}
      </div>

      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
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

      {proximasOVencidas.length > 0 && (
        <div className="neu-pressed flex items-start gap-3 rounded-2xl px-4 py-3.5 text-sm text-[var(--neu-warning)]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            Tienes <strong>{proximasOVencidas.length} factura(s)</strong> vencida(s) o por vencer en los próximos 7 días.
          </p>
        </div>
      )}

      {/* KPIs */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Por Pagar ({base})
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-danger)]">
              <CreditCard className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-danger)]">
              {formatMoney(totalPorPagar, base)}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">
              {facturasPendientes.length} factura(s) pendiente(s)
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Vencidas / Próximas (≤7d)
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-warning)]">
              <AlertTriangle className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-warning)]">
              {proximasOVencidas.length}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">Requieren atención prioritaria</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Proveedores Activos
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <Truck className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {proveedoresActivos.length}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">
              {proveedores.length} registrado(s) en total
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
              Facturas Registradas
            </CardDescription>
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <FileText className="h-4 w-4" />
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {facturas.length}
            </p>
            <p className="mt-2 text-xs text-[var(--neu-text-secondary)]">Respaldo documental auditable</p>
          </CardContent>
        </Card>
      </div>

      {/* Pestañas */}
      <div className="grid grid-cols-2 gap-3 max-w-md">
        <button
          type="button"
          onClick={() => setTab("facturas")}
          className={`min-h-11 rounded-2xl px-4 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
            tab === "facturas" ? "neu-pressed text-[var(--neu-accent)]" : "neu-button text-[var(--neu-text-secondary)]"
          }`}
        >
          <FileText className="h-4 w-4 shrink-0" />
          <span>Cuentas por Pagar ({facturas.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab("directorio")}
          className={`min-h-11 rounded-2xl px-4 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
            tab === "directorio" ? "neu-pressed text-[var(--neu-accent)]" : "neu-button text-[var(--neu-text-secondary)]"
          }`}
        >
          <Truck className="h-4 w-4 shrink-0" />
          <span>Proveedores ({proveedores.length})</span>
        </button>
      </div>

      {tab === "facturas" ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Facturas de Proveedores</CardTitle>
              <CardDescription>Al registrar el pago puedes cargar el gasto al periodo y descontarlo de Tesorería en un clic</CardDescription>
            </div>
            <Select
              value={filterEstado}
              onChange={(e) => setFilterEstado(e.target.value)}
              aria-label="Filtrar por estado"
              className="w-full sm:w-44"
            >
              <option value="">Todos los estados</option>
              <option value="pendiente">Pendientes</option>
              <option value="pagada">Pagadas</option>
              <option value="anulada">Anuladas</option>
            </Select>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando facturas...</p>
            ) : facturas.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
                No hay facturas registradas en Cuentas por Pagar.
              </div>
            ) : (
              <ResponsiveTable caption="Facturas de proveedores y cuentas por pagar">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-3 pr-3">Factura / Proveedor</th>
                    <th scope="col" className="hidden sm:table-cell py-3 pr-3 whitespace-nowrap">Vencimiento</th>
                    <th scope="col" className="py-3 pr-3 text-right whitespace-nowrap">Monto ({base})</th>
                    <th scope="col" className="py-3 text-right">Acciones</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {facturas.map((f) => {
                      const vencida = f.dias_para_vencer !== null && f.dias_para_vencer < 0;
                      const porVencer = f.dias_para_vencer !== null && f.dias_para_vencer >= 0 && f.dias_para_vencer <= 7;
                      return (
                        <tr key={f.id} className={f.estado === "anulada" ? "opacity-60" : ""}>
                          <td className="py-3.5 pr-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="font-semibold text-[var(--neu-text-primary)]">
                                {f.proveedor_nombre} • #{f.numero_factura}
                              </p>
                              {f.archivo_factura_url && (
                                <a
                                  href={f.archivo_factura_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--neu-accent)] hover:underline"
                                >
                                  Adjunto <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                            <p className="text-xs text-[var(--neu-text-secondary)]">{f.concepto}</p>
                            {f.estado === "pagada" && f.fecha_pago && (
                              <p className="text-[11px] text-[var(--neu-accent)]">
                                Pagada el {f.fecha_pago}
                                {f.referencia_pago ? ` • Ref: ${f.referencia_pago}` : ""}
                              </p>
                            )}
                            {f.estado === "anulada" && f.motivo_anulacion && (
                              <p className="text-[11px] text-[var(--neu-danger)]">Anulada: {f.motivo_anulacion}</p>
                            )}
                          </td>
                          <td className="hidden sm:table-cell py-3.5 pr-3 text-xs tabular-nums whitespace-nowrap">
                            <span className="text-[var(--neu-text-secondary)]">{f.fecha_vencimiento}</span>
                            {vencida && (
                              <Badge variant="danger" className="ml-2 text-[10px]">
                                Vencida
                              </Badge>
                            )}
                            {porVencer && (
                              <Badge variant="warning" className="ml-2 text-[10px]">
                                En {f.dias_para_vencer}d
                              </Badge>
                            )}
                          </td>
                          <td className="py-3.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--neu-text-primary)]">
                            {formatMoney(f.monto_equivalente_base, base)}
                            {f.moneda_original !== base && (
                              <span className="block text-[11px] font-normal text-[var(--neu-text-secondary)]">
                                {formatMoney(f.monto_original, f.moneda_original)}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-2">
                              <Badge
                                variant={
                                  f.estado === "pagada" ? "success" : f.estado === "anulada" ? "default" : "warning"
                                }
                              >
                                {f.estado === "pagada" ? "Pagada" : f.estado === "anulada" ? "Anulada" : "Pendiente"}
                              </Badge>
                              {canWrite && f.estado === "pendiente" && (
                                <>
                                  <Button size="sm" variant="primary" onClick={() => openPayModal(f)}>
                                    Pagar
                                  </Button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setMotivoAnulacion("");
                                      setAnularFac(f);
                                    }}
                                    title="Anular factura"
                                    aria-label={`Anular factura ${f.numero_factura}`}
                                    className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                                  >
                                    <Ban className="h-4 w-4" />
                                  </button>
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Directorio de Proveedores</CardTitle>
            <CardDescription>RIF, teléfonos y datos bancarios de pago protegidos con cifrado AES-256</CardDescription>
          </CardHeader>
          <CardContent>
            {proveedores.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
                Aún no hay proveedores registrados.
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {proveedores.map((p) => (
                  <div key={p.id} className="neu-pressed rounded-2xl p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold text-[var(--neu-text-primary)]">{p.nombre}</p>
                        <Badge variant={p.activo ? "success" : "default"} className="text-[10px]">
                          {p.activo ? "Activo" : "Inactivo"}
                        </Badge>
                      </div>
                      {p.categoria && <p className="text-xs font-medium text-[var(--neu-accent)]">{p.categoria}</p>}
                      {p.rif_o_documento && (
                        <p className="text-xs font-mono text-[var(--neu-text-secondary)]">RIF/Doc: {p.rif_o_documento}</p>
                      )}
                      {p.telefono && <p className="text-xs text-[var(--neu-text-secondary)]">Tel: {p.telefono}</p>}
                      {p.email && <p className="text-xs text-[var(--neu-text-secondary)] truncate">{p.email}</p>}
                      {p.datos_pago && (
                        <p className="mt-1.5 text-[11px] text-[var(--neu-text-secondary)] whitespace-pre-line">
                          {p.datos_pago}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-2">
                      <span className="text-xs font-semibold text-[var(--neu-text-secondary)] tabular-nums">
                        Por pagar: {formatMoney(p.saldo_pendiente_base, base)}
                      </span>
                      {canWrite && (
                        <button
                          type="button"
                          onClick={() => openEditProv(p)}
                          title="Editar proveedor"
                          aria-label={`Editar ${p.nombre}`}
                          className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-text-secondary)]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Modal Proveedor */}
      <Dialog
        open={provOpen}
        onClose={() => setProvOpen(false)}
        title={editingProv ? `Editar ${editingProv.nombre}` : "Nuevo Proveedor"}
        description="El RIF, teléfono y datos de pago se cifran automáticamente con AES-256."
      >
        <form onSubmit={handleSaveProv} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-nom">Nombre o Razón Social *</Label>
              <Input
                id="pr-nom"
                required
                value={provForm.nombre}
                onChange={(e) => setProvForm({ ...provForm, nombre: e.target.value })}
                placeholder="Ej. Ascensores Caracas C.A."
              />
            </div>
            <div>
              <Label htmlFor="pr-cat">Categoría</Label>
              <Select
                id="pr-cat"
                value={provForm.categoria}
                onChange={(e) => setProvForm({ ...provForm, categoria: e.target.value })}
              >
                {CATEGORIAS_PROVEEDOR.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-rif">RIF / Documento (cifrado)</Label>
              <Input
                id="pr-rif"
                value={provForm.rif_o_documento}
                onChange={(e) => setProvForm({ ...provForm, rif_o_documento: e.target.value })}
                placeholder="Ej. J-40123456-7"
              />
            </div>
            <div>
              <Label htmlFor="pr-tel">Teléfono (cifrado)</Label>
              <Input
                id="pr-tel"
                value={provForm.telefono}
                onChange={(e) => setProvForm({ ...provForm, telefono: e.target.value })}
                placeholder="Ej. +58 412 5551234"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="pr-email">Correo electrónico</Label>
            <Input
              id="pr-email"
              type="email"
              value={provForm.email}
              onChange={(e) => setProvForm({ ...provForm, email: e.target.value })}
              placeholder="facturacion@proveedor.ve"
            />
          </div>

          <div>
            <Label htmlFor="pr-datos">Datos bancarios / Pago Móvil / Zelle (cifrado)</Label>
            <Textarea
              id="pr-datos"
              value={provForm.datos_pago}
              onChange={(e) => setProvForm({ ...provForm, datos_pago: e.target.value })}
              placeholder="Banco, número de cuenta, Pago Móvil o Zelle..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setProvOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingProv}>
              {savingProv ? "Guardando..." : "Guardar Proveedor"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Registrar Factura */}
      <Dialog
        open={facOpen}
        onClose={() => setFacOpen(false)}
        title="Registrar Factura de Proveedor"
        description="Adjunta el PDF o foto de la factura para respaldo contable."
      >
        <form onSubmit={handleSaveFactura} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="fac-prov">Proveedor *</Label>
              <Select
                id="fac-prov"
                required
                value={facForm.proveedor}
                onChange={(e) => setFacForm({ ...facForm, proveedor: e.target.value })}
              >
                <option value="">Selecciona proveedor</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="fac-num">Número de Factura *</Label>
              <Input
                id="fac-num"
                required
                value={facForm.numero_factura}
                onChange={(e) => setFacForm({ ...facForm, numero_factura: e.target.value })}
                placeholder="Ej. FAC-00412"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="fac-em">Fecha de Emisión *</Label>
              <Input
                id="fac-em"
                type="date"
                required
                value={facForm.fecha_emision}
                onChange={(e) => setFacForm({ ...facForm, fecha_emision: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="fac-venc">Fecha de Vencimiento *</Label>
              <Input
                id="fac-venc"
                type="date"
                required
                value={facForm.fecha_vencimiento}
                onChange={(e) => setFacForm({ ...facForm, fecha_vencimiento: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="fac-mon">Moneda *</Label>
              <Select
                id="fac-mon"
                value={facForm.moneda_original}
                onChange={(e) => setFacForm({ ...facForm, moneda_original: e.target.value as MonedaOriginal })}
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="VES">VES (Bs. — tasa BCV)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="fac-monto">Monto ({facForm.moneda_original}) *</Label>
              <Input
                id="fac-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={facForm.monto_original}
                onChange={(e) => setFacForm({ ...facForm, monto_original: e.target.value })}
                placeholder="0.00"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="fac-conc">Concepto *</Label>
            <Input
              id="fac-conc"
              required
              value={facForm.concepto}
              onChange={(e) => setFacForm({ ...facForm, concepto: e.target.value })}
              placeholder="Ej. Mantenimiento preventivo mensual ascensores"
            />
          </div>

          <div>
            <Label htmlFor="fac-file" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Factura adjunta (PDF o imagen, máx. 10 MB)
            </Label>
            <Input
              id="fac-file"
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(e) => setFacFile(e.target.files?.[0] ?? null)}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setFacOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingFac}>
              {savingFac ? "Guardando..." : "Registrar Factura"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Pagar Factura */}
      <Dialog
        open={Boolean(payingFac)}
        onClose={() => setPayingFac(null)}
        title="Registrar Pago de Factura"
        description={
          payingFac
            ? `${payingFac.proveedor_nombre} • #${payingFac.numero_factura} (${formatMoney(payingFac.monto_equivalente_base, base)})`
            : ""
        }
      >
        <form onSubmit={handleConfirmPay} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pay-fecha">Fecha de pago *</Label>
              <Input
                id="pay-fecha"
                type="date"
                required
                value={payForm.fecha_pago}
                onChange={(e) => setPayForm({ ...payForm, fecha_pago: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="pay-ref">Referencia bancaria</Label>
              <Input
                id="pay-ref"
                value={payForm.referencia_pago}
                onChange={(e) => setPayForm({ ...payForm, referencia_pago: e.target.value })}
                placeholder="Ej. ZEL-88412"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="pay-cta">Descontar de Cuenta Bancaria / Caja Chica (opcional)</Label>
            <Select
              id="pay-cta"
              value={payForm.cuenta_id}
              onChange={(e) => setPayForm({ ...payForm, cuenta_id: e.target.value })}
            >
              <option value="">No registrar egreso automático en Tesorería</option>
              {(tesoreria?.cuentas ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.banco_o_plataforma} ({c.moneda_cuenta}) — Saldo: {formatMoney(c.saldo_base, base)}
                </option>
              ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="pay-per">Cargar como Gasto en Periodo en Borrador (opcional)</Label>
            <Select
              id="pay-per"
              value={payForm.periodo_id}
              onChange={(e) => setPayForm({ ...payForm, periodo_id: e.target.value })}
            >
              <option value="">No generar gasto automático en periodo</option>
              {periodosBorrador.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatMonthYear(p.mes, p.anio)} (Borrador)
                </option>
              ))}
            </Select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPayingFac(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingPay}>
              {savingPay ? "Procesando..." : "Confirmar Pago"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Anular Factura */}
      <Dialog
        open={Boolean(anularFac)}
        onClose={() => setAnularFac(null)}
        title="Anular Factura de Proveedor"
        description={anularFac ? `Factura #${anularFac.numero_factura} de ${anularFac.proveedor_nombre}` : ""}
      >
        <form onSubmit={handleConfirmAnular} className="space-y-4">
          <div>
            <Label htmlFor="anf-mot">Motivo de anulación *</Label>
            <Input
              id="anf-mot"
              required
              value={motivoAnulacion}
              onChange={(e) => setMotivoAnulacion(e.target.value)}
              placeholder="Ej. Factura reemplazada por nota de crédito"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAnularFac(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="destructive" disabled={anulando}>
              {anulando ? "Anulando..." : "Confirmar Anulación"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
