"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Ban,
  Briefcase,
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  Plus,
  Users,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import {
  estimarEquivalenteBase,
  formatMoney,
  formatMonthYear,
  METODO_LABELS,
  METODO_MONEDA,
} from "@/lib/format";
import type {
  CargoEmpleado,
  CuentaBancariaCondominio,
  Empleado,
  FrecuenciaPagoEmpleado,
  MetodoPago,
  PagoNomina,
  Periodo,
  TasasSnapshot,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

export default function NominaPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [tab, setTab] = useState<"empleados" | "pagos">("empleados");
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [pagos, setPagos] = useState<PagoNomina[]>([]);
  const [periodos, setPeriodos] = useState<Periodo[]>([]);
  const [cuentas, setCuentas] = useState<CuentaBancariaCondominio[]>([]);
  const [tasas, setTasas] = useState<TasasSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal nuevo empleado
  const [empOpen, setEmpOpen] = useState(false);
  const [savingEmp, setSavingEmp] = useState(false);
  const [empForm, setEmpForm] = useState({
    nombre_completo: "",
    documento_identidad: "",
    cargo: "conserje" as CargoEmpleado,
    telefono: "",
    datos_pago: "",
    salario_mensual_base: "",
    frecuencia_pago: "quincenal" as FrecuenciaPagoEmpleado,
  });

  // Modal registrar pago de nómina
  const [pagoOpen, setPagoOpen] = useState(false);
  const [savingPago, setSavingPago] = useState(false);
  const [pagoForm, setPagoForm] = useState({
    empleado: "",
    fecha_pago: new Date().toISOString().slice(0, 10),
    concepto: "",
    metodo: "pago_movil" as MetodoPago,
    monto_original: "",
    referencia: "",
    periodo_id: "",
    cuenta_id: "",
  });

  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [anularPagoId, setAnularPagoId] = useState<string | null>(null);
  const [anulandoPago, setAnulandoPago] = useState(false);

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [eRes, pRes, perRes, tRes, ctaRes] = await Promise.all([
        api.get<Empleado[]>("/nomina/empleados/", { signal }),
        api.get<PagoNomina[]>("/nomina/pagos/", { signal }),
        api.get<Periodo[]>("/periodos/", { signal }),
        api.get<TasasSnapshot>("/tasas/hoy/", { signal }),
        api.get<CuentaBancariaCondominio[]>("/cuentas-bancarias/", { signal }).catch(() => ({
          data: [] as CuentaBancariaCondominio[],
        })),
      ]);
      if (signal?.aborted) return;
      setEmpleados(eRes.data);
      setPagos(pRes.data);
      setPeriodos(perRes.data.filter((p) => p.estado === "borrador"));
      setCuentas(ctaRes.data.filter((c) => c.activa));
      setTasas(tRes.data);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar la nómina.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  const monedaOriginal = METODO_MONEDA[pagoForm.metodo];
  const estimado = useMemo(() => {
    if (!tasas) return null;
    return estimarEquivalenteBase(pagoForm.monto_original, monedaOriginal, base, tasas);
  }, [pagoForm.monto_original, monedaOriginal, base, tasas]);

  function openPagoPara(emp?: Empleado) {
    setPagoForm({
      empleado: emp?.id ?? empleados.find((e) => e.activo)?.id ?? "",
      fecha_pago: new Date().toISOString().slice(0, 10),
      concepto: emp ? `Pago de nómina (${emp.frecuencia_label}) — ${emp.nombre_completo}` : "",
      metodo: "pago_movil",
      monto_original: "",
      referencia: "",
      periodo_id: periodos[0]?.id ?? "",
      cuenta_id: cuentas[0]?.id ?? "",
    });
    setPagoOpen(true);
  }

  async function handleCrearEmpleado(e: React.FormEvent) {
    e.preventDefault();
    setSavingEmp(true);
    setFeedback(null);
    try {
      await api.post("/nomina/empleados/", empForm);
      setEmpOpen(false);
      setEmpForm({
        nombre_completo: "",
        documento_identidad: "",
        cargo: "conserje",
        telefono: "",
        datos_pago: "",
        salario_mensual_base: "",
        frecuencia_pago: "quincenal",
      });
      setFeedback({ type: "success", text: "Empleado registrado correctamente (datos sensibles cifrados AES-256)." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el empleado.") });
    } finally {
      setSavingEmp(false);
    }
  }

  async function handleToggleActivo(emp: Empleado) {
    setFeedback(null);
    try {
      await api.patch(`/nomina/empleados/${emp.id}/`, { activo: !emp.activo });
      setFeedback({ type: "success", text: `Empleado ${emp.activo ? "desactivado" : "reactivado"}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar el empleado.") });
    }
  }

  async function handleRegistrarPago(e: React.FormEvent) {
    e.preventDefault();
    setSavingPago(true);
    setFeedback(null);
    try {
      await api.post("/nomina/pagos/", {
        empleado: pagoForm.empleado,
        fecha_pago: pagoForm.fecha_pago,
        concepto: pagoForm.concepto.trim(),
        metodo: pagoForm.metodo,
        moneda_original: monedaOriginal,
        monto_original: pagoForm.monto_original,
        referencia: pagoForm.referencia.trim(),
        ...(pagoForm.periodo_id ? { periodo_id: pagoForm.periodo_id } : {}),
        ...(pagoForm.cuenta_id ? { cuenta_id: pagoForm.cuenta_id } : {}),
      });
      setPagoOpen(false);
      setTab("pagos");
      setFeedback({
        type: "success",
        text: pagoForm.periodo_id
          ? "Pago de nómina registrado y cargado automáticamente como Gasto del periodo."
          : "Pago de nómina registrado correctamente.",
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el pago de nómina.") });
    } finally {
      setSavingPago(false);
    }
  }

  async function handleDescargarRecibo(pagoId: string) {
    setDownloadingId(pagoId);
    setFeedback(null);
    try {
      await downloadProtectedFile(`/nomina/pagos/${pagoId}/recibo/`, `recibo-nomina-${pagoId}.pdf`);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo descargar el recibo PDF de nómina.") });
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleConfirmAnularPago(motivo: string) {
    if (!anularPagoId) return;
    setAnulandoPago(true);
    setFeedback(null);
    try {
      await api.post(`/nomina/pagos/${anularPagoId}/anular/`, { motivo: motivo || "Anulado desde Nómina" });
      setAnularPagoId(null);
      setFeedback({ type: "success", text: "Pago de nómina anulado y registrado en auditoría." });
      await loadAll();
    } catch (err) {
      setAnularPagoId(null);
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo anular el pago.") });
    } finally {
      setAnulandoPago(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">Nómina y Personal</h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Administra empleados del condominio, registra pagos BCV y genera recibos PDF
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="neu-pressed inline-flex rounded-2xl p-1">
            <button
              type="button"
              onClick={() => setTab("empleados")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                tab === "empleados"
                  ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                  : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Personal ({empleados.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("pagos")}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                tab === "pagos"
                  ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                  : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              Pagos ({pagos.length})
            </button>
          </div>
          <Button variant="outline" size="sm" onClick={() => setEmpOpen(true)}>
            <Plus className="h-4 w-4" />
            Nuevo Empleado
          </Button>
          <Button variant="primary" size="sm" disabled={empleados.length === 0} onClick={() => openPagoPara()}>
            <CreditCard className="h-4 w-4" />
            Registrar Pago
          </Button>
        </div>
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

      {tab === "empleados" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Briefcase className="h-5 w-5 text-[var(--neu-accent)]" />
              Directorio de Personal ({empleados.length})
            </CardTitle>
            <CardDescription className="flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[var(--neu-accent)]" />
              Cédula, teléfono y datos bancarios almacenados cifrados con AES-256
            </CardDescription>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando personal...</p>
            ) : empleados.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-12 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">No hay empleados registrados</p>
                <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                  Registra conserjes, vigilantes o personal de mantenimiento para llevar su nómina.
                </p>
              </div>
            ) : (
              <div className="space-y-3.5">
                {empleados.map((emp) => (
                  <div
                    key={emp.id}
                    className={`rounded-2xl bg-[var(--neu-bg)] p-4 shadow-[var(--neu-elevation-sm)] flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between ${
                      !emp.activo ? "opacity-60" : ""
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-bold text-[var(--neu-text-primary)]">{emp.nombre_completo}</p>
                        <Badge variant="info">{emp.cargo_label}</Badge>
                        <Badge variant={emp.activo ? "success" : "danger"}>
                          {emp.activo ? "Activo" : "Inactivo"}
                        </Badge>
                      </div>
                      <p className="text-xs text-[var(--neu-text-secondary)]">
                        Salario mensual:{" "}
                        <strong className="text-[var(--neu-text-primary)] tabular-nums">
                          {formatMoney(emp.salario_mensual_base, base)}
                        </strong>{" "}
                        • Frecuencia: {emp.frecuencia_label}
                        {emp.documento_identidad ? ` • CI: ${emp.documento_identidad}` : ""}
                        {emp.telefono ? ` • Tel: ${emp.telefono}` : ""}
                      </p>
                      {emp.datos_pago && (
                        <p className="text-xs font-mono text-[var(--neu-text-secondary)] truncate">
                          Datos pago: {emp.datos_pago}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {emp.activo && (
                        <Button size="sm" variant="primary" onClick={() => openPagoPara(emp)}>
                          <CreditCard className="h-3.5 w-3.5" />
                          Pagar
                        </Button>
                      )}
                      <Button size="sm" variant="outline" onClick={() => handleToggleActivo(emp)}>
                        {emp.activo ? "Desactivar" : "Reactivar"}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle>Historial de Pagos de Nómina ({pagos.length})</CardTitle>
            <CardDescription>Registros auditables e inmutables (sin borrado físico)</CardDescription>
          </CardHeader>
          <CardContent>
            {pagos.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-12 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">Aún no hay pagos de nómina</p>
              </div>
            ) : (
              <ResponsiveTable caption="Historial de pagos de nómina y personal">
                <thead>
                  <tr className="text-xs uppercase text-[var(--neu-text-secondary)]">
                    <th scope="col" className="py-2.5 pr-3">Fecha</th>
                    <th scope="col" className="py-2.5 pr-3">Empleado / Concepto</th>
                    <th scope="col" className="hidden md:table-cell py-2.5 pr-4">Método / Ref</th>
                    <th scope="col" className="py-2.5 pr-3 text-right whitespace-nowrap">Monto ({base})</th>
                    <th scope="col" className="py-2.5 text-right">Acciones</th>
                  </tr>
                </thead>
                  <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                    {pagos.map((p) => (
                      <tr key={p.id} className={p.estado === "anulado" ? "opacity-60" : ""}>
                        <td className="py-3 pr-3 text-xs text-[var(--neu-text-secondary)] whitespace-nowrap">
                          {p.fecha_pago}
                        </td>
                        <td className="py-3 pr-3">
                          <p className="font-semibold text-[var(--neu-text-primary)]">
                            {p.empleado_nombre}{" "}
                            <span className="text-xs font-normal text-[var(--neu-text-secondary)]">
                              ({p.empleado_cargo})
                            </span>
                          </p>
                          <p className="text-xs text-[var(--neu-text-secondary)]">{p.concepto}</p>
                        </td>
                        <td className="hidden md:table-cell py-3 pr-4 text-xs text-[var(--neu-text-secondary)]">
                          {METODO_LABELS[p.metodo]} • <span className="font-mono">{p.referencia || "S/R"}</span>
                        </td>
                        <td className="py-3 pr-3 text-right font-bold tabular-nums whitespace-nowrap text-[var(--neu-text-primary)]">
                          {formatMoney(p.monto_equivalente_base, base)}
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {p.estado === "anulado" ? (
                              <Badge variant="danger">Anulado</Badge>
                            ) : (
                              <>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  disabled={downloadingId === p.id}
                                  onClick={() => handleDescargarRecibo(p.id)}
                                >
                                  <Download className="h-3.5 w-3.5" />
                                  {downloadingId === p.id ? "..." : "PDF"}
                                </Button>
                                <Button size="sm" variant="destructive" onClick={() => setAnularPagoId(p.id)}>
                                  <Ban className="h-3.5 w-3.5" />
                                  Anular
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
              </ResponsiveTable>
            )}
          </CardContent>
        </Card>
      )}

      {/* Modal Nuevo Empleado */}
      <Dialog
        open={empOpen}
        onClose={() => setEmpOpen(false)}
        title="Registrar Empleado / Personal"
        description="Los datos personales y bancarios se cifran automáticamente con AES-256."
      >
        <form onSubmit={handleCrearEmpleado} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="emp-nombre">Nombre Completo *</Label>
              <Input
                id="emp-nombre"
                required
                value={empForm.nombre_completo}
                onChange={(e) => setEmpForm({ ...empForm, nombre_completo: e.target.value })}
                placeholder="Ej. Pedro Pérez"
              />
            </div>
            <div>
              <Label htmlFor="emp-ci">Cédula / Documento (cifrado)</Label>
              <Input
                id="emp-ci"
                value={empForm.documento_identidad}
                onChange={(e) => setEmpForm({ ...empForm, documento_identidad: e.target.value })}
                placeholder="Ej. V-15222333"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="emp-cargo">Cargo</Label>
              <Select
                id="emp-cargo"
                value={empForm.cargo}
                onChange={(e) => setEmpForm({ ...empForm, cargo: e.target.value as CargoEmpleado })}
              >
                <option value="conserje">Conserje</option>
                <option value="vigilancia">Vigilancia / Seguridad</option>
                <option value="mantenimiento">Mantenimiento</option>
                <option value="jardineria">Jardinería</option>
                <option value="administracion">Administración</option>
                <option value="otro">Otro</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="emp-tel">Teléfono (cifrado)</Label>
              <Input
                id="emp-tel"
                value={empForm.telefono}
                onChange={(e) => setEmpForm({ ...empForm, telefono: e.target.value })}
                placeholder="Ej. 0414-5550101"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="emp-sal">Salario Mensual ({base}) *</Label>
              <Input
                id="emp-sal"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={empForm.salario_mensual_base}
                onChange={(e) => setEmpForm({ ...empForm, salario_mensual_base: e.target.value })}
                placeholder="200.00"
              />
            </div>
            <div>
              <Label htmlFor="emp-freq">Frecuencia de Pago</Label>
              <Select
                id="emp-freq"
                value={empForm.frecuencia_pago}
                onChange={(e) => setEmpForm({ ...empForm, frecuencia_pago: e.target.value as FrecuenciaPagoEmpleado })}
              >
                <option value="quincenal">Quincenal</option>
                <option value="mensual">Mensual</option>
                <option value="semanal">Semanal</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="emp-datos">Datos Bancarios / Pago Móvil (cifrado)</Label>
            <Textarea
              id="emp-datos"
              value={empForm.datos_pago}
              onChange={(e) => setEmpForm({ ...empForm, datos_pago: e.target.value })}
              placeholder="Ej. Banco Venezuela 0102... / Pago Móvil 0414..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEmpOpen(false)} disabled={savingEmp}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingEmp}>
              {savingEmp ? "Guardando..." : "Guardar Empleado"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Registrar Pago de Nómina */}
      <Dialog
        open={pagoOpen}
        onClose={() => setPagoOpen(false)}
        title="Registrar Pago de Nómina"
        description="Calcula automáticamente el equivalente en moneda base a la tasa BCV oficial."
      >
        <form onSubmit={handleRegistrarPago} className="space-y-4">
          <div>
            <Label htmlFor="pn-emp">Empleado *</Label>
            <Select
              id="pn-emp"
              required
              value={pagoForm.empleado}
              onChange={(e) => setPagoForm({ ...pagoForm, empleado: e.target.value })}
            >
              <option value="">Selecciona un empleado...</option>
              {empleados
                .filter((e) => e.activo)
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nombre_completo} ({e.cargo_label})
                  </option>
                ))}
            </Select>
          </div>

          <div>
            <Label htmlFor="pn-concepto">Concepto *</Label>
            <Input
              id="pn-concepto"
              required
              value={pagoForm.concepto}
              onChange={(e) => setPagoForm({ ...pagoForm, concepto: e.target.value })}
              placeholder="Ej. 1ra Quincena Diciembre"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pn-metodo">Método de Pago</Label>
              <Select
                id="pn-metodo"
                value={pagoForm.metodo}
                onChange={(e) => setPagoForm({ ...pagoForm, metodo: e.target.value as MetodoPago })}
              >
                {(Object.keys(METODO_LABELS) as MetodoPago[]).map((m) => (
                  <option key={m} value={m}>
                    {METODO_LABELS[m]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pn-fecha">Fecha de Pago *</Label>
              <Input
                id="pn-fecha"
                type="date"
                required
                value={pagoForm.fecha_pago}
                onChange={(e) => setPagoForm({ ...pagoForm, fecha_pago: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pn-monto">Monto ({monedaOriginal}) *</Label>
              <Input
                id="pn-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={pagoForm.monto_original}
                onChange={(e) => setPagoForm({ ...pagoForm, monto_original: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label htmlFor="pn-ref">Referencia</Label>
              <Input
                id="pn-ref"
                value={pagoForm.referencia}
                onChange={(e) => setPagoForm({ ...pagoForm, referencia: e.target.value })}
                placeholder="Ej. 00459821"
              />
            </div>
          </div>

          {estimado && (
            <div className="neu-pressed rounded-2xl p-3.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold text-[var(--neu-text-secondary)]">
                  Equivalente estimado ({base}):
                </span>
                <span className="text-base font-bold tabular-nums text-[var(--neu-accent)]">
                  {formatMoney(estimado.equivalente, base)}
                </span>
              </div>
              <p className="mt-1 text-[11px] font-mono text-[var(--neu-text-secondary)]">
                Factor BCV: {estimado.tasa}
              </p>
            </div>
          )}

          {cuentas.length > 0 && (
            <div>
              <Label htmlFor="pn-cuenta">Descontar de Cuenta Bancaria / Tesorería (opcional)</Label>
              <Select
                id="pn-cuenta"
                value={pagoForm.cuenta_id}
                onChange={(e) => setPagoForm({ ...pagoForm, cuenta_id: e.target.value })}
              >
                <option value="">No registrar egreso en Tesorería</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.banco_o_plataforma} — {c.titular}
                  </option>
                ))}
              </Select>
            </div>
          )}

          {periodos.length > 0 && (
            <div>
              <Label htmlFor="pn-periodo">Cargar también como Gasto en periodo borrador (opcional)</Label>
              <Select
                id="pn-periodo"
                value={pagoForm.periodo_id}
                onChange={(e) => setPagoForm({ ...pagoForm, periodo_id: e.target.value })}
              >
                <option value="">No cargar como gasto automáticamente</option>
                {periodos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatMonthYear(p.mes, p.anio)} (Borrador)
                  </option>
                ))}
              </Select>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPagoOpen(false)} disabled={savingPago}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingPago || !pagoForm.empleado}>
              {savingPago ? "Registrando..." : "Registrar Pago"}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(anularPagoId)}
        onClose={() => setAnularPagoId(null)}
        onConfirm={handleConfirmAnularPago}
        title="Anular Pago de Nómina"
        description="El pago quedará anulado de forma auditable (si generó un gasto en periodo borrador, también se anulará)."
        confirmLabel="Confirmar Anulación"
        variant="destructive"
        loading={anulandoPago}
        requireReason
        reasonLabel="Motivo de anulación"
        reasonPlaceholder="Ej. Monto incorrecto o referencia duplicada..."
      />
    </div>
  );
}
