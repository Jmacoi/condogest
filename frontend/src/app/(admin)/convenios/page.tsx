"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Handshake, Plus, CheckCircle2, XCircle, AlertTriangle, DollarSign } from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, METODO_LABELS } from "@/lib/format";
import type { CuentaBancariaCondominio, Inmueble, MetodoPago } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyState, TableSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

interface CuotaConvenio {
  id: string;
  numero: number;
  fecha_vencimiento: string;
  monto_base: string;
  monto_pagado_base: string;
  estado: "pendiente" | "parcial" | "pagada";
  fecha_pago: string | null;
}

interface ConvenioPago {
  id: string;
  inmueble: string;
  inmueble_label: string;
  deuda_acordada_base: string;
  monto_inicial_base: string;
  num_cuotas: number;
  frecuencia_dias: number;
  fecha_inicio: string;
  estado: "activo" | "cumplido" | "incumplido" | "cancelado";
  observaciones: string;
  total_pagado_cuotas_base: string;
  cuotas: CuotaConvenio[];
  creado_en: string;
}

const ESTADO_BADGE: Record<ConvenioPago["estado"], { label: string; variant: "default" | "success" | "danger" | "outline" }> = {
  activo: { label: "Activo", variant: "default" },
  cumplido: { label: "Cumplido", variant: "success" },
  incumplido: { label: "Incumplido", variant: "danger" },
  cancelado: { label: "Cancelado", variant: "outline" },
};

export default function ConveniosPage() {
  const { activeMembresia } = useAuth();
  const toast = useToast();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [convenios, setConvenios] = useState<ConvenioPago[]>([]);
  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [cuentas, setCuentas] = useState<CuentaBancariaCondominio[]>([]);
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    inmueble: "",
    deuda_acordada_base: "",
    monto_inicial_base: "0.00",
    num_cuotas: "3",
    frecuencia_dias: "30",
    fecha_inicio: new Date().toISOString().slice(0, 10),
    observaciones: "",
  });

  const [abonoTarget, setAbonoTarget] = useState<ConvenioPago | null>(null);
  const [abonoSaving, setAbonoSaving] = useState(false);
  const [abonoForm, setAbonoForm] = useState({
    monto_base: "",
    metodo: "efectivo_usd" as MetodoPago,
    referencia: "",
    cuenta_id: "",
    registrar_pago_contable: true,
  });

  const [estadoTarget, setEstadoTarget] = useState<{ convenio: ConvenioPago; estado: "incumplido" | "cancelado" } | null>(null);
  const [changingEstado, setChangingEstado] = useState(false);

  const loadData = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [convRes, inmRes, ctaRes] = await Promise.all([
        api.get<ConvenioPago[]>("/convenios/", { signal }),
        api.get<Inmueble[]>("/inmuebles/", { signal }),
        api.get<CuentaBancariaCondominio[]>("/cuentas-bancarias/", { signal }).catch(() => ({
          data: [] as CuentaBancariaCondominio[],
        })),
      ]);
      if (signal?.aborted) return;
      setConvenios(convRes.data);
      setInmuebles(inmRes.data);
      setCuentas(ctaRes.data.filter((c) => c.activa));
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      toast.error(extractErrorMessage(err, "No se pudieron cargar los convenios de pago."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId, toast]);

  useEffect(() => {
    const controller = new AbortController();
    void loadData(controller.signal);
    return () => controller.abort();
  }, [loadData]);

  async function handleCrear(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post("/convenios/", {
        inmueble: form.inmueble,
        deuda_acordada_base: form.deuda_acordada_base ? form.deuda_acordada_base : undefined,
        monto_inicial_base: form.monto_inicial_base || "0.00",
        num_cuotas: Number(form.num_cuotas),
        frecuencia_dias: Number(form.frecuencia_dias),
        fecha_inicio: form.fecha_inicio,
        observaciones: form.observaciones,
      });
      toast.success("Convenio de pago creado con calendario de cuotas.");
      setCreateOpen(false);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo crear el convenio de pago."));
    } finally {
      setSaving(false);
    }
  }

  async function handleAbonar(e: React.FormEvent) {
    e.preventDefault();
    if (!abonoTarget) return;
    setAbonoSaving(true);
    try {
      await api.post(`/convenios/${abonoTarget.id}/abonar/`, {
        monto_base: abonoForm.monto_base,
        metodo: abonoForm.registrar_pago_contable ? abonoForm.metodo : undefined,
        referencia: abonoForm.referencia,
        cuenta_id: abonoForm.cuenta_id || undefined,
        registrar_pago_contable: abonoForm.registrar_pago_contable,
      });
      toast.success("Abono registrado y cuotas actualizadas.");
      setAbonoTarget(null);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo registrar el abono."));
    } finally {
      setAbonoSaving(false);
    }
  }

  async function handleCambiarEstado(motivo?: string) {
    if (!estadoTarget) return;
    setChangingEstado(true);
    try {
      await api.post(`/convenios/${estadoTarget.convenio.id}/estado/`, {
        estado: estadoTarget.estado,
        motivo: motivo ?? "",
      });
      toast.success(`Convenio marcado como ${estadoTarget.estado}.`);
      setEstadoTarget(null);
      await loadData();
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo actualizar el estado del convenio."));
    } finally {
      setChangingEstado(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Convenios de Pago en Cuotas
          </h1>
          <p className="text-sm text-[var(--neu-text-muted)]">
            Acuerdos formales de pago para propietarios con morosidad acumulada.
          </p>
        </div>
        <Button
          variant="primary"
          onClick={() => {
            setForm((prev) => ({
              ...prev,
              inmueble: prev.inmueble || inmuebles[0]?.id || "",
            }));
            setCreateOpen(true);
          }}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          Nuevo Convenio
        </Button>
      </div>

      {loading && convenios.length === 0 ? (
        <TableSkeleton rows={3} cols={4} />
      ) : convenios.length === 0 ? (
        <EmptyState
          title="Sin convenios de pago"
          description="Crea un acuerdo de pago en cuotas para facilitar la recuperación de deuda de inmuebles morosos."
          action={
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Handshake className="h-4 w-4" aria-hidden="true" />
              Crear primer convenio
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5">
          {convenios.map((c) => {
            const pagadas = c.cuotas.filter((q) => q.estado === "pagada").length;
            const badge = ESTADO_BADGE[c.estado];
            return (
              <Card key={c.id}>
                <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <CardTitle>{c.inmueble_label}</CardTitle>
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                    </div>
                    <CardDescription>
                      Deuda acordada: <strong>{formatMoney(c.deuda_acordada_base, base)}</strong> · {c.num_cuotas} cuotas cada {c.frecuencia_dias} días · Inicio: {c.fecha_inicio}
                    </CardDescription>
                  </div>
                  {c.estado === "activo" && (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const nextCuota = c.cuotas.find((q) => q.estado !== "pagada");
                          const pendiente = nextCuota
                            ? (Number(nextCuota.monto_base) - Number(nextCuota.monto_pagado_base)).toFixed(2)
                            : "";
                          setAbonoForm({
                            monto_base: pendiente,
                            metodo: "efectivo_usd",
                            referencia: "",
                            cuenta_id: cuentas[0]?.id || "",
                            registrar_pago_contable: true,
                          });
                          setAbonoTarget(c);
                        }}
                      >
                        <DollarSign className="h-4 w-4" aria-hidden="true" />
                        Registrar Abono
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => setEstadoTarget({ convenio: c, estado: "incumplido" })}
                      >
                        <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                        Incumplido
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setEstadoTarget({ convenio: c, estado: "cancelado" })}
                      >
                        <XCircle className="h-4 w-4" aria-hidden="true" />
                        Cancelar
                      </Button>
                    </div>
                  )}
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-[var(--neu-text-muted)]">
                    <span>
                      Progreso: <strong>{pagadas} / {c.num_cuotas} cuotas pagadas</strong>
                    </span>
                    <span>
                      Abonado en cuotas: <strong>{formatMoney(c.total_pagado_cuotas_base, base)}</strong>
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {c.cuotas.map((q) => (
                      <div
                        key={q.id}
                        className="neu-subtle rounded-xl p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[var(--neu-text-primary)]">Cuota #{q.numero}</p>
                          <p className="text-[var(--neu-text-muted)]">Vence: {q.fecha_vencimiento}</p>
                        </div>
                        <div className="text-right">
                          <p className="font-bold tabular-nums">{formatMoney(q.monto_base, base)}</p>
                          <Badge
                            variant={
                              q.estado === "pagada" ? "success" : q.estado === "parcial" ? "warning" : "outline"
                            }
                          >
                            {q.estado === "pagada" ? (
                              <span className="inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3" /> Pagada
                              </span>
                            ) : q.estado === "parcial" ? (
                              `Parcial (${q.monto_pagado_base})`
                            ) : (
                              "Pendiente"
                            )}
                          </Badge>
                        </div>
                      </div>
                    ))}
                  </div>
                  {c.observaciones && (
                    <p className="text-xs text-[var(--neu-text-muted)] whitespace-pre-line">{c.observaciones}</p>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Modal crear convenio */}
      <Dialog
        open={createOpen}
        onClose={() => !saving && setCreateOpen(false)}
        title="Nuevo Convenio de Pago"
        description="Si dejas la deuda acordada vacía, se tomará automáticamente la deuda total vigente del inmueble."
      >
        <form onSubmit={handleCrear} className="space-y-4">
          <div>
            <Label htmlFor="cv-inmueble">Inmueble</Label>
            <Select
              id="cv-inmueble"
              required
              value={form.inmueble}
              onChange={(e) => setForm({ ...form, inmueble: e.target.value })}
            >
              <option value="">Selecciona inmueble</option>
              {inmuebles.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.torre_o_calle ? `${i.torre_o_calle} - ` : ""}{i.identificador}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="cv-deuda">Deuda acordada ({base}) — opcional</Label>
              <Input
                id="cv-deuda"
                type="number"
                step="0.01"
                min="0.01"
                placeholder="Auto (deuda actual)"
                value={form.deuda_acordada_base}
                onChange={(e) => setForm({ ...form, deuda_acordada_base: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="cv-inicial">Abono inicial ({base})</Label>
              <Input
                id="cv-inicial"
                type="number"
                step="0.01"
                min="0"
                value={form.monto_inicial_base}
                onChange={(e) => setForm({ ...form, monto_inicial_base: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="cv-cuotas">Nº de cuotas</Label>
              <Input
                id="cv-cuotas"
                type="number"
                min="1"
                max="60"
                required
                value={form.num_cuotas}
                onChange={(e) => setForm({ ...form, num_cuotas: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="cv-freq">Cada (días)</Label>
              <Input
                id="cv-freq"
                type="number"
                min="7"
                max="90"
                required
                value={form.frecuencia_dias}
                onChange={(e) => setForm({ ...form, frecuencia_dias: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="cv-inicio">Fecha inicio</Label>
              <Input
                id="cv-inicio"
                type="date"
                required
                value={form.fecha_inicio}
                onChange={(e) => setForm({ ...form, fecha_inicio: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="cv-obs">Observaciones</Label>
            <Textarea
              id="cv-obs"
              rows={2}
              value={form.observaciones}
              onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
              placeholder="Ej. Acuerdo firmado en Junta el 15/06..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={saving} disabled={saving}>
              Crear Convenio
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal registrar abono */}
      <Dialog
        open={Boolean(abonoTarget)}
        onClose={() => !abonoSaving && setAbonoTarget(null)}
        title={`Registrar Abono — ${abonoTarget?.inmueble_label ?? ""}`}
        description="El abono se aplicará en orden a las cuotas pendientes y puede registrar automáticamente el ingreso en Tesorería y FIFO."
      >
        <form onSubmit={handleAbonar} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="ab-monto">Monto abonado ({base})</Label>
              <Input
                id="ab-monto"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={abonoForm.monto_base}
                onChange={(e) => setAbonoForm({ ...abonoForm, monto_base: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ab-ref">Referencia (opcional)</Label>
              <Input
                id="ab-ref"
                value={abonoForm.referencia}
                onChange={(e) => setAbonoForm({ ...abonoForm, referencia: e.target.value })}
                placeholder="Ej. CUOTA-01"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-sm text-[var(--neu-text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={abonoForm.registrar_pago_contable}
              onChange={(e) => setAbonoForm({ ...abonoForm, registrar_pago_contable: e.target.checked })}
            />
            Registrar también como Pago Directo aprobado (actualiza deuda FIFO, Tesorería y Fondo de Reserva)
          </label>

          {abonoForm.registrar_pago_contable && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="ab-metodo">Método de pago</Label>
                <Select
                  id="ab-metodo"
                  value={abonoForm.metodo}
                  onChange={(e) => setAbonoForm({ ...abonoForm, metodo: e.target.value as MetodoPago })}
                >
                  {(Object.keys(METODO_LABELS) as MetodoPago[]).map((m) => (
                    <option key={m} value={m}>
                      {METODO_LABELS[m]}
                    </option>
                  ))}
                </Select>
              </div>
              {cuentas.length > 0 && (
                <div>
                  <Label htmlFor="ab-cuenta">Cuenta bancaria destino</Label>
                  <Select
                    id="ab-cuenta"
                    value={abonoForm.cuenta_id}
                    onChange={(e) => setAbonoForm({ ...abonoForm, cuenta_id: e.target.value })}
                  >
                    <option value="">Automática según método</option>
                    {cuentas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.banco_o_plataforma} — {c.titular}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setAbonoTarget(null)} disabled={abonoSaving}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={abonoSaving} disabled={abonoSaving}>
              Guardar Abono
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(estadoTarget)}
        onClose={() => setEstadoTarget(null)}
        onConfirm={handleCambiarEstado}
        title={estadoTarget?.estado === "incumplido" ? "Marcar convenio como incumplido" : "Cancelar convenio"}
        description="Esta acción cerrará el convenio activo y quedará registrada en la auditoría."
        confirmLabel="Confirmar"
        variant="destructive"
        loading={changingEstado}
        requireReason
        reasonLabel="Motivo"
        reasonPlaceholder="Ej. Más de 2 cuotas vencidas sin pago..."
      />
    </div>
  );
}
