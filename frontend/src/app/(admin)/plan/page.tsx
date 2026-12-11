"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldCheck,
  Lock,
  Check,
  Plus,
  Landmark,
  CheckCircle2,
  AlertCircle,
  Ban,
} from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type {
  CuentaBancariaCondominio,
  SuscripcionActualResponse,
  TipoCuentaBancaria,
} from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";

const TIPO_CUENTA_LABELS: Record<TipoCuentaBancaria, string> = {
  pago_movil: "Pago Móvil (Bs.)",
  transferencia_ves: "Transferencia Bancaria (Bs.)",
  zelle: "Zelle (USD)",
  usdt: "USDT (Cripto)",
  transferencia_eur: "Transferencia (EUR)",
};

export default function PlanYSeguridadPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;

  const [data, setData] = useState<SuscripcionActualResponse | null>(null);
  const [cuentas, setCuentas] = useState<CuentaBancariaCondominio[]>([]);
  const [loading, setLoading] = useState(true);
  const [changingPlan, setChangingPlan] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal nueva cuenta bancaria cifrada
  const [cuentaOpen, setCuentaOpen] = useState(false);
  const [savingCuenta, setSavingCuenta] = useState(false);
  const [cuentaForm, setCuentaForm] = useState({
    banco_o_plataforma: "",
    tipo: "pago_movil" as TipoCuentaBancaria,
    titular: "",
    titular_documento: "",
    numero_o_dato: "",
    nota_interna: "",
  });

  const loadAll = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [sRes, cRes] = await Promise.all([
        api.get<SuscripcionActualResponse>("/suscripcion/actual/"),
        api.get<CuentaBancariaCondominio[]>("/cuentas-bancarias/"),
      ]);
      setData(sRes.data);
      setCuentas(cRes.data);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar la información del plan.") });
    } finally {
      setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleCambiarPlan(codigo: string) {
    setChangingPlan(codigo);
    setFeedback(null);
    try {
      await api.post("/suscripcion/cambiar/", { plan_codigo: codigo });
      setFeedback({ type: "success", text: "Plan del condominio actualizado correctamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cambiar de plan.") });
    } finally {
      setChangingPlan(null);
    }
  }

  async function handleCrearCuenta(e: React.FormEvent) {
    e.preventDefault();
    setSavingCuenta(true);
    setFeedback(null);
    try {
      await api.post("/cuentas-bancarias/", cuentaForm);
      setCuentaOpen(false);
      setCuentaForm({
        banco_o_plataforma: "",
        tipo: "pago_movil",
        titular: "",
        titular_documento: "",
        numero_o_dato: "",
        nota_interna: "",
      });
      setFeedback({ type: "success", text: "Cuenta receptora registrada y cifrada en base de datos." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar la cuenta bancaria.") });
    } finally {
      setSavingCuenta(false);
    }
  }

  async function handleDesactivarCuenta(id: string) {
    setFeedback(null);
    try {
      await api.post(`/cuentas-bancarias/${id}/desactivar/`);
      setFeedback({ type: "success", text: "Cuenta bancaria desactivada." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo desactivar la cuenta.") });
    }
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-44 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  const { suscripcion, planes } = data;
  const esIlimitado = suscripcion.limite_inmuebles === 0;
  const pctBarra = esIlimitado ? 15 : Math.min(100, suscripcion.porcentaje_uso);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Plan SaaS y Seguridad
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Gestiona el cupo de casas/apartamentos/locales y las cuentas receptoras cifradas
          </p>
        </div>
        <Badge variant="success" className="w-fit py-1 px-3">
          <Lock className="h-3.5 w-3.5" /> Cifrado AES-256 + Argon2 activo
        </Badge>
      </div>

      {feedback && (
        <div
          role="status"
          className={`flex items-center gap-2.5 rounded-xl border px-4 py-3 text-sm ${
            feedback.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-200"
              : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-200"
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

      {/* Uso Actual */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
              Plan Actual: {suscripcion.plan.nombre}
            </CardTitle>
            <CardDescription>{suscripcion.plan.descripcion}</CardDescription>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
              ${suscripcion.plan.precio_mensual_base} <span className="text-xs font-normal text-slate-500">/ mes</span>
            </p>
            <Badge variant={suscripcion.estado === "activa" ? "success" : "warning"}>
              Estado: {suscripcion.estado}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex justify-between text-sm">
            <span className="font-medium text-slate-700 dark:text-slate-300">Unidades registradas</span>
            <span className="font-bold tabular-nums">
              {suscripcion.inmuebles_usados} / {esIlimitado ? "Ilimitadas" : suscripcion.limite_inmuebles}
            </span>
          </div>
          <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                !esIlimitado && pctBarra >= 90 ? "bg-rose-500" : "bg-emerald-600"
              }`}
              style={{ width: `${pctBarra}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Catálogo de Planes */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        {planes.map((plan) => {
          const isCurrent = plan.codigo === suscripcion.plan.codigo;
          return (
            <Card
              key={plan.id}
              className={
                isCurrent
                  ? "border-emerald-600 ring-1 ring-emerald-600 dark:border-emerald-500 dark:ring-emerald-500"
                  : ""
              }
            >
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{plan.nombre}</CardTitle>
                  {isCurrent && <Badge variant="success">Actual</Badge>}
                </div>
                <p className="pt-2 text-2xl font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  ${plan.precio_mensual_base}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400"> USD/mes</span>
                </p>
                <CardDescription className="text-xs">{plan.descripcion}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {plan.max_inmuebles === 0
                        ? "Inmuebles y negocios ilimitados"
                        : `Hasta ${plan.max_inmuebles} casas / aptos / locales`}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {plan.permite_notificacion_morosos
                        ? "Cobranza automática con PDF adjunto"
                        : "Avisos PDF y Excel básicos"}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>
                      {plan.permite_estadisticas_avanzadas
                        ? "Estadísticas modulares avanzadas"
                        : "Dashboard ejecutivo estándar"}
                    </span>
                  </li>
                </ul>

                <Button
                  variant={isCurrent ? "outline" : "primary"}
                  size="sm"
                  className="w-full"
                  disabled={isCurrent || changingPlan !== null}
                  onClick={() => handleCambiarPlan(plan.codigo)}
                >
                  {isCurrent
                    ? "Plan Activo"
                    : changingPlan === plan.codigo
                      ? "Actualizando..."
                      : "Seleccionar Plan"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Cuentas Bancarias Cifradas */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              Cuentas Receptoras de Pago (Cifradas en Reposo)
            </CardTitle>
            <CardDescription>
              Los números de cuenta, teléfonos Pago Móvil y RIF/cédula se almacenan encriptados con AES-256
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => setCuentaOpen(true)}>
            <Plus className="h-4 w-4" />
            Nueva Cuenta
          </Button>
        </CardHeader>
        <CardContent>
          {cuentas.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
              Aún no has registrado cuentas bancarias receptoras para este condominio.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {cuentas.map((c) => (
                <div
                  key={c.id}
                  className={`flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                    !c.activa ? "opacity-55" : ""
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{c.banco_o_plataforma}</p>
                      <Badge variant="default">{TIPO_CUENTA_LABELS[c.tipo]}</Badge>
                      {!c.activa && <Badge variant="danger">Inactiva</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                      Titular: <strong>{c.titular}</strong>
                      {c.titular_documento ? ` (${c.titular_documento})` : ""} • Dato:{" "}
                      <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                        {c.numero_o_dato}
                      </span>
                    </p>
                  </div>
                  {c.activa && (
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-rose-600 dark:text-rose-400"
                      onClick={() => handleDesactivarCuenta(c.id)}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Desactivar
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Modal Nueva Cuenta Bancaria */}
      <Dialog
        open={cuentaOpen}
        onClose={() => setCuentaOpen(false)}
        title="Registrar Cuenta Receptora Cifrada"
        description="Los datos sensibles se cifran automáticamente antes de guardarse en PostgreSQL."
      >
        <form onSubmit={handleCrearCuenta} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="cb-banco">Banco o Plataforma *</Label>
              <Input
                id="cb-banco"
                required
                value={cuentaForm.banco_o_plataforma}
                onChange={(e) => setCuentaForm({ ...cuentaForm, banco_o_plataforma: e.target.value })}
                placeholder="Ej. Banco Mercantil / Zelle"
              />
            </div>
            <div>
              <Label htmlFor="cb-tipo">Tipo *</Label>
              <Select
                id="cb-tipo"
                value={cuentaForm.tipo}
                onChange={(e) => setCuentaForm({ ...cuentaForm, tipo: e.target.value as TipoCuentaBancaria })}
              >
                {(Object.keys(TIPO_CUENTA_LABELS) as TipoCuentaBancaria[]).map((k) => (
                  <option key={k} value={k}>
                    {TIPO_CUENTA_LABELS[k]}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="cb-titular">Titular *</Label>
              <Input
                id="cb-titular"
                required
                value={cuentaForm.titular}
                onChange={(e) => setCuentaForm({ ...cuentaForm, titular: e.target.value })}
                placeholder="Ej. Condominio Res. El Parque"
              />
            </div>
            <div>
              <Label htmlFor="cb-doc">RIF / Cédula (cifrado)</Label>
              <Input
                id="cb-doc"
                value={cuentaForm.titular_documento}
                onChange={(e) => setCuentaForm({ ...cuentaForm, titular_documento: e.target.value })}
                placeholder="Ej. J-30123456-7"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="cb-dato">Número de Cuenta / Teléfono / Correo Zelle (cifrado) *</Label>
            <Input
              id="cb-dato"
              required
              value={cuentaForm.numero_o_dato}
              onChange={(e) => setCuentaForm({ ...cuentaForm, numero_o_dato: e.target.value })}
              placeholder="Ej. 0414-5550101 o pagos@condo.ve"
            />
          </div>

          <div>
            <Label htmlFor="cb-nota">Nota interna (cifrada, opcional)</Label>
            <Textarea
              id="cb-nota"
              value={cuentaForm.nota_interna}
              onChange={(e) => setCuentaForm({ ...cuentaForm, nota_interna: e.target.value })}
              placeholder="Instrucciones o referencia interna..."
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCuentaOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingCuenta}>
              {savingCuenta ? "Cifrando y guardando..." : "Guardar Cuenta"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
