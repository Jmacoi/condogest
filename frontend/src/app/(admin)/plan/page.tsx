"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Lock,
  Check,
  Plus,
  Landmark,
  CheckCircle2,
  AlertCircle,
  Ban,
  AlertTriangle,
  Mail,
  Send,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type {
  ConfiguracionCorreo,
  CuentaBancariaCondominio,
  PlanSuscripcion,
  ProveedorCorreo,
  SuscripcionActualResponse,
  TipoCuentaBancaria,
} from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EquipoAdminCard } from "@/components/condominio/equipo-admin-card";

const TIPO_CUENTA_LABELS: Record<TipoCuentaBancaria, string> = {
  pago_movil: "Pago Móvil (Bs.)",
  transferencia_ves: "Transferencia Bancaria (Bs.)",
  zelle: "Zelle (USD)",
  usdt: "USDT (Cripto)",
  transferencia_eur: "Transferencia (EUR)",
};

export default function PlanYSeguridadPage() {
  const router = useRouter();
  const { user, activeMembresia, applyUser, refreshMe } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const isDemo = Boolean(activeMembresia?.condominio.es_demo);
  const emailSinVerificar = user?.email_verificado === false;

  const [data, setData] = useState<SuscripcionActualResponse | null>(null);
  const [cuentas, setCuentas] = useState<CuentaBancariaCondominio[]>([]);
  const [loading, setLoading] = useState(true);
  const [changingPlan, setChangingPlan] = useState<string | null>(null);
  const [demoPlanToConfirm, setDemoPlanToConfirm] = useState<PlanSuscripcion | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Configuración de correo (Fase 17)
  const [correoCfg, setCorreoCfg] = useState<ConfiguracionCorreo | null>(null);
  const [correoForm, setCorreoForm] = useState({
    proveedor: "sistema" as ProveedorCorreo,
    nombre_remitente: "",
    correo_respuesta: "",
    remitente_personalizado: "",
    api_key: "",
    smtp_host: "",
    smtp_port: 587,
    smtp_user: "",
    smtp_password: "",
    smtp_use_tls: true,
    enviar_aviso_al_emitir: true,
    enviar_recibo_al_aprobar: true,
    notificar_pago_rechazado: true,
    adjuntar_pdf: true,
  });
  const [savingCorreo, setSavingCorreo] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testingCorreo, setTestingCorreo] = useState(false);

  // Modal nueva cuenta bancaria cifrada
  const [cuentaOpen, setCuentaOpen] = useState(false);
  const [savingCuenta, setSavingCuenta] = useState(false);
  const [cuentaModalError, setCuentaModalError] = useState<string | null>(null);
  const [deactivatingCuenta, setDeactivatingCuenta] = useState<CuentaBancariaCondominio | null>(null);
  const [deactivatingLoading, setDeactivatingLoading] = useState(false);
  const [cuentaForm, setCuentaForm] = useState({
    banco_o_plataforma: "",
    tipo: "pago_movil" as TipoCuentaBancaria,
    titular: "",
    titular_documento: "",
    numero_o_dato: "",
    nota_interna: "",
  });

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const [sRes, cRes, mailRes] = await Promise.all([
        api.get<SuscripcionActualResponse>("/suscripcion/actual/", { signal }),
        api.get<CuentaBancariaCondominio[]>("/cuentas-bancarias/", { signal }),
        api.get<ConfiguracionCorreo>("/correo/configuracion/", { signal }),
      ]);
      if (signal?.aborted) return;
      setData(sRes.data);
      setCuentas(cRes.data);
      const mc = mailRes.data;
      setCorreoCfg(mc);
      setCorreoForm({
        proveedor: mc.proveedor,
        nombre_remitente: mc.nombre_remitente || "",
        correo_respuesta: mc.correo_respuesta || "",
        remitente_personalizado: mc.remitente_personalizado || "",
        api_key: "",
        smtp_host: mc.smtp_host || "",
        smtp_port: mc.smtp_port || 587,
        smtp_user: mc.smtp_user || "",
        smtp_password: "",
        smtp_use_tls: mc.smtp_use_tls,
        enviar_aviso_al_emitir: mc.enviar_aviso_al_emitir,
        enviar_recibo_al_aprobar: mc.enviar_recibo_al_aprobar,
        notificar_pago_rechazado: mc.notificar_pago_rechazado,
        adjuntar_pdf: mc.adjuntar_pdf,
      });
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar la información del plan.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId]);

  useEffect(() => {
    if (user?.email && !testEmail) {
      setTestEmail(user.email);
    }
  }, [user?.email, testEmail]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  async function handleCambiarPlan(plan: PlanSuscripcion) {
    if (isDemo) {
      setDemoPlanToConfirm(plan);
      return;
    }
    setChangingPlan(plan.codigo);
    setFeedback(null);
    try {
      await api.post("/suscripcion/cambiar/", { plan_codigo: plan.codigo });
      setFeedback({ type: "success", text: "Plan del condominio actualizado correctamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cambiar de plan.") });
    } finally {
      setChangingPlan(null);
    }
  }

  async function handleConfirmarActivarPlanDemo() {
    if (!demoPlanToConfirm) return;
    setChangingPlan(demoPlanToConfirm.codigo);
    setFeedback(null);
    try {
      const res = await api.post<{ usuario?: import("@/types/api").UsuarioMe }>("/suscripcion/activar-plan/", {
        plan_codigo: demoPlanToConfirm.codigo,
      });
      if (typeof window !== "undefined") {
        sessionStorage.setItem("condo_onboarding_plan", demoPlanToConfirm.nombre);
        sessionStorage.setItem("condo_onboarding_plan_codigo", demoPlanToConfirm.codigo);
      }
      setDemoPlanToConfirm(null);
      if (res.data.usuario) {
        applyUser(res.data.usuario);
      } else {
        await refreshMe();
      }
      router.replace("/dashboard");
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo activar el plan.") });
      setDemoPlanToConfirm(null);
    } finally {
      setChangingPlan(null);
    }
  }

  async function handleCrearCuenta(e: React.FormEvent) {
    e.preventDefault();
    setSavingCuenta(true);
    setCuentaModalError(null);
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
      setCuentaModalError(extractErrorMessage(err, "No se pudo guardar la cuenta bancaria."));
    } finally {
      setSavingCuenta(false);
    }
  }

  async function handleConfirmDesactivarCuenta() {
    if (!deactivatingCuenta) return;
    setDeactivatingLoading(true);
    setFeedback(null);
    try {
      await api.post(`/cuentas-bancarias/${deactivatingCuenta.id}/desactivar/`);
      setDeactivatingCuenta(null);
      setFeedback({ type: "success", text: "Cuenta bancaria desactivada." });
      await loadAll();
    } catch (err) {
      setDeactivatingCuenta(null);
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo desactivar la cuenta.") });
    } finally {
      setDeactivatingLoading(false);
    }
  }

  async function handleGuardarCorreo(e: React.FormEvent) {
    e.preventDefault();
    setSavingCorreo(true);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = {
        proveedor: correoForm.proveedor,
        nombre_remitente: correoForm.nombre_remitente.trim(),
        correo_respuesta: correoForm.correo_respuesta.trim(),
        remitente_personalizado: correoForm.remitente_personalizado.trim(),
        smtp_host: correoForm.smtp_host.trim(),
        smtp_port: Number(correoForm.smtp_port) || 587,
        smtp_user: correoForm.smtp_user.trim(),
        smtp_use_tls: correoForm.smtp_use_tls,
        enviar_aviso_al_emitir: correoForm.enviar_aviso_al_emitir,
        enviar_recibo_al_aprobar: correoForm.enviar_recibo_al_aprobar,
        notificar_pago_rechazado: correoForm.notificar_pago_rechazado,
        adjuntar_pdf: correoForm.adjuntar_pdf,
      };
      if (correoForm.api_key.trim()) {
        payload.api_key = correoForm.api_key.trim();
      }
      if (correoForm.smtp_password.trim()) {
        payload.smtp_password = correoForm.smtp_password.trim();
      }
      const res = await api.put<ConfiguracionCorreo>("/correo/configuracion/", payload);
      setCorreoCfg(res.data);
      setCorreoForm((prev) => ({ ...prev, api_key: "", smtp_password: "" }));
      setFeedback({ type: "success", text: "Configuración de correo guardada y cifrada correctamente." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar la configuración de correo.") });
    } finally {
      setSavingCorreo(false);
    }
  }

  async function handleProbarCorreo() {
    setTestingCorreo(true);
    setFeedback(null);
    try {
      const res = await api.post<{ detail: string }>("/correo/probar/", {
        email_destino: testEmail.trim() || undefined,
      });
      setFeedback({ type: "success", text: res.data.detail || "Correo de prueba enviado." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar el correo de prueba.") });
    } finally {
      setTestingCorreo(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-5">
        <div className="h-9 w-64 animate-pulse rounded-2xl neu-pressed" />
        <div className="h-44 animate-pulse rounded-[22px] neu-surface" />
      </div>
    );
  }

  if (!data) {
    return (
      <Card>
        <CardContent className="p-6 space-y-4">
          <div className="neu-pressed flex items-center gap-3 rounded-2xl p-4 text-sm font-medium text-[var(--neu-danger)]">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{feedback?.text || "No se pudo cargar la información del plan."}</span>
          </div>
          <Button variant="primary" size="sm" onClick={() => void loadAll()}>
            Reintentar
          </Button>
        </CardContent>
      </Card>
    );
  }

  const { suscripcion, planes } = data;
  const esIlimitado = suscripcion.limite_inmuebles === 0;
  const pctBarra = esIlimitado ? 15 : Math.min(100, suscripcion.porcentaje_uso);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Plan SaaS y Seguridad
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Gestiona el cupo de casas/apartamentos/locales y las cuentas receptoras cifradas
          </p>
        </div>
        <Badge variant="success" className="w-fit py-1.5 px-3.5">
          <Lock className="h-3.5 w-3.5" /> Cifrado AES-256 + Argon2 activo
        </Badge>
      </div>

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success"
              ? "text-[var(--neu-success)]"
              : "text-[var(--neu-danger)]"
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
              <ShieldCheck className="h-5 w-5 text-[var(--neu-accent)]" />
              Plan Actual: {suscripcion.plan.nombre}
            </CardTitle>
            <CardDescription>{suscripcion.plan.descripcion}</CardDescription>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
              {suscripcion.plan.codigo === "enterprise" ? (
                "A medida"
              ) : (
                <>
                  ${suscripcion.plan.precio_mensual_base}{" "}
                  <span className="text-xs font-normal text-[var(--neu-text-secondary)]">/ mes</span>
                </>
              )}
            </p>
            <Badge variant={suscripcion.estado === "activa" ? "success" : "warning"}>
              Estado: {suscripcion.estado}
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-2.5">
          <div className="flex justify-between text-sm">
            <span className="font-medium text-[var(--neu-text-secondary)]">Unidades registradas</span>
            <span className="font-bold tabular-nums text-[var(--neu-text-primary)]">
              {suscripcion.inmuebles_usados} / {esIlimitado ? "Ilimitadas" : suscripcion.limite_inmuebles}
            </span>
          </div>
          <div className="neu-pressed h-3 w-full overflow-hidden rounded-full p-0.5">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                !esIlimitado && pctBarra >= 90 ? "bg-[var(--neu-danger)]" : "bg-[var(--neu-accent)]"
              }`}
              style={{ width: `${pctBarra}%` }}
            />
          </div>
        </CardContent>
      </Card>

      {/* Catálogo de Planes */}
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
        {planes.map((plan) => {
          const isCurrent = plan.codigo === suscripcion.plan.codigo;
          return (
            <Card key={plan.id} className={`flex h-full flex-col ${isCurrent ? "neu-pressed" : ""}`}>
              <CardHeader>
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className={isCurrent ? "text-base text-[var(--neu-accent)]" : "text-base"}>
                    {plan.nombre}
                  </CardTitle>
                  {isCurrent && <Badge variant="success">Actual</Badge>}
                </div>
                <p className="pt-2 text-2xl font-bold tabular-nums text-[var(--neu-text-primary)]">
                  {plan.codigo === "enterprise" ? (
                    "A medida"
                  ) : (
                    <>
                      ${plan.precio_mensual_base}
                      <span className="text-xs font-normal text-[var(--neu-text-secondary)]"> USD/mes</span>
                    </>
                  )}
                </p>
                <CardDescription className="text-xs">{plan.descripcion}</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col gap-4">
                <ul className="space-y-2 text-xs text-[var(--neu-text-secondary)]">
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-accent)] shrink-0" />
                    <span>
                      {plan.max_inmuebles === 0
                        ? "Inmuebles y negocios ilimitados"
                        : `Hasta ${plan.max_inmuebles} casas / aptos / locales`}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-accent)] shrink-0" />
                    <span>
                      {plan.permite_notificacion_morosos
                        ? "Cobranza automática con PDF adjunto"
                        : "Avisos PDF y Excel básicos"}
                    </span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-accent)] shrink-0" />
                    <span>
                      {plan.permite_estadisticas_avanzadas
                        ? "Estadísticas modulares avanzadas"
                        : "Dashboard ejecutivo estándar"}
                    </span>
                  </li>
                </ul>

                <Button
                  variant={!isDemo && isCurrent ? "secondary" : "primary"}
                  size="sm"
                  className="mt-auto w-full"
                  disabled={(!isDemo && isCurrent) || changingPlan !== null}
                  onClick={() => handleCambiarPlan(plan)}
                >
                  {!isDemo && isCurrent
                    ? "Plan Activo"
                    : changingPlan === plan.codigo
                      ? "Actualizando..."
                      : isDemo
                        ? "Activar Plan Real"
                        : "Seleccionar Plan"}
                </Button>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Equipo Administrativo y Junta de Condominio */}
      <EquipoAdminCard />

      {/* Configuración de Correo (Avisos y Recibos) */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Mail className="h-4 w-4 text-[var(--neu-accent)]" />
              Configuración de Correo (Avisos y Recibos)
            </CardTitle>
            <CardDescription>
              Define el remitente, proveedor de envío (CondoGest, Resend o SMTP propio) y reglas automáticas de PDFs
            </CardDescription>
          </div>
          <Badge variant="success" className="w-fit">
            <Lock className="h-3 w-3" /> Credenciales cifradas
          </Badge>
        </CardHeader>
        <CardContent className="space-y-6">
          <form onSubmit={handleGuardarCorreo} className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="mail-provider">Proveedor de Envío</Label>
                <Select
                  id="mail-provider"
                  value={correoForm.proveedor}
                  onChange={(e) =>
                    setCorreoForm({ ...correoForm, proveedor: e.target.value as ProveedorCorreo })
                  }
                >
                  <option value="sistema">Servicio de CondoGest (Recomendado)</option>
                  <option value="resend">Cuenta Resend propia (API Key)</option>
                  <option value="smtp">Servidor SMTP propio (Gmail / Corporativo)</option>
                </Select>
              </div>
              <div className="min-w-0">
                <Label htmlFor="mail-sender">Nombre del Remitente</Label>
                <Input
                  id="mail-sender"
                  value={correoForm.nombre_remitente}
                  onChange={(e) => setCorreoForm({ ...correoForm, nombre_remitente: e.target.value })}
                  placeholder="Ej. Administración Res. El Parque"
                />
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="mail-replyto">Correo de Respuesta (Reply-To)</Label>
                <Input
                  id="mail-replyto"
                  type="email"
                  value={correoForm.correo_respuesta}
                  onChange={(e) => setCorreoForm({ ...correoForm, correo_respuesta: e.target.value })}
                  placeholder="junta@condominio.com"
                />
              </div>
              {correoForm.proveedor !== "sistema" && (
                <div className="min-w-0">
                  <Label htmlFor="mail-from">Correo Remitente Verificado (opcional)</Label>
                  <Input
                    id="mail-from"
                    type="email"
                    value={correoForm.remitente_personalizado}
                    onChange={(e) =>
                      setCorreoForm({ ...correoForm, remitente_personalizado: e.target.value })
                    }
                    placeholder="avisos@tudominio.com"
                  />
                </div>
              )}
            </div>

            {correoForm.proveedor === "resend" && (
              <div className="neu-pressed rounded-2xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label htmlFor="mail-apikey" className="mb-0">
                    API Key de Resend (AES-256)
                  </Label>
                  {correoCfg?.tiene_api_key && <Badge variant="success">Clave configurada</Badge>}
                </div>
                <Input
                  id="mail-apikey"
                  type="password"
                  value={correoForm.api_key}
                  onChange={(e) => setCorreoForm({ ...correoForm, api_key: e.target.value })}
                  placeholder={
                    correoCfg?.tiene_api_key
                      ? "Dejar vacío para conservar la clave actual"
                      : "re_xxxxxxxxxxxxxxxxx"
                  }
                />
              </div>
            )}

            {correoForm.proveedor === "smtp" && (
              <div className="neu-pressed rounded-2xl p-4 space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <div className="sm:col-span-2 min-w-0">
                    <Label htmlFor="smtp-host">Servidor SMTP (Host)</Label>
                    <Input
                      id="smtp-host"
                      value={correoForm.smtp_host}
                      onChange={(e) => setCorreoForm({ ...correoForm, smtp_host: e.target.value })}
                      placeholder="smtp.gmail.com"
                    />
                  </div>
                  <div className="min-w-0">
                    <Label htmlFor="smtp-port">Puerto</Label>
                    <Input
                      id="smtp-port"
                      type="number"
                      min={1}
                      max={65535}
                      value={correoForm.smtp_port}
                      onChange={(e) =>
                        setCorreoForm({ ...correoForm, smtp_port: Number(e.target.value) || 587 })
                      }
                    />
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <Label htmlFor="smtp-user">Usuario SMTP</Label>
                    <Input
                      id="smtp-user"
                      value={correoForm.smtp_user}
                      onChange={(e) => setCorreoForm({ ...correoForm, smtp_user: e.target.value })}
                      placeholder="administracion@gmail.com"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                      <Label htmlFor="smtp-pass" className="mb-0">
                        Contraseña / App Password
                      </Label>
                      {correoCfg?.tiene_smtp_password && (
                        <Badge variant="success">Configurada</Badge>
                      )}
                    </div>
                    <Input
                      id="smtp-pass"
                      type="password"
                      value={correoForm.smtp_password}
                      onChange={(e) => setCorreoForm({ ...correoForm, smtp_password: e.target.value })}
                      placeholder={
                        correoCfg?.tiene_smtp_password
                          ? "Dejar vacío para conservar actual"
                          : "Contraseña de aplicación"
                      }
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2.5 text-sm text-[var(--neu-text-primary)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={correoForm.smtp_use_tls}
                    onChange={(e) => setCorreoForm({ ...correoForm, smtp_use_tls: e.target.checked })}
                    className="h-4 w-4 accent-[var(--neu-accent)]"
                  />
                  <span>Usar cifrado STARTTLS (recomendado para puerto 587)</span>
                </label>
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="neu-pressed flex items-start gap-3 rounded-2xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={correoForm.enviar_aviso_al_emitir}
                  onChange={(e) =>
                    setCorreoForm({ ...correoForm, enviar_aviso_al_emitir: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                />
                <span className="text-xs sm:text-sm text-[var(--neu-text-primary)]">
                  Enviar <strong>Aviso de Cobro</strong> automáticamente al emitir un periodo
                </span>
              </label>

              <label className="neu-pressed flex items-start gap-3 rounded-2xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={correoForm.enviar_recibo_al_aprobar}
                  onChange={(e) =>
                    setCorreoForm({ ...correoForm, enviar_recibo_al_aprobar: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                />
                <span className="text-xs sm:text-sm text-[var(--neu-text-primary)]">
                  Enviar <strong>Recibo de Pago</strong> automáticamente al aprobar en conciliación
                </span>
              </label>

              <label className="neu-pressed flex items-start gap-3 rounded-2xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={correoForm.notificar_pago_rechazado}
                  onChange={(e) =>
                    setCorreoForm({ ...correoForm, notificar_pago_rechazado: e.target.checked })
                  }
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                />
                <span className="text-xs sm:text-sm text-[var(--neu-text-primary)]">
                  Notificar al residente cuando un pago es <strong>rechazado</strong>
                </span>
              </label>

              <label className="neu-pressed flex items-start gap-3 rounded-2xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={correoForm.adjuntar_pdf}
                  onChange={(e) => setCorreoForm({ ...correoForm, adjuntar_pdf: e.target.checked })}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--neu-accent)]"
                />
                <span className="text-xs sm:text-sm text-[var(--neu-text-primary)]">
                  Adjuntar documento <strong>PDF oficial</strong> (Aviso o Recibo) en el correo
                </span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button type="submit" variant="primary" disabled={savingCorreo}>
                {savingCorreo ? "Guardando..." : "Guardar Configuración de Correo"}
              </Button>
            </div>
          </form>

          {/* Envío de correo de prueba */}
          <div className="neu-pressed rounded-2xl p-4 space-y-3">
            <div>
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                Probar Envío de Correo
              </p>
              <p className="text-xs text-[var(--neu-text-secondary)]">
                Verifica que el proveedor y las credenciales funcionen antes de emitir avisos masivos.
              </p>
            </div>
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <Input
                type="email"
                value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)}
                placeholder="correo-prueba@ejemplo.com"
                aria-label="Correo destino de prueba"
                className="sm:flex-1"
              />
              <Button
                type="button"
                variant="outline"
                disabled={testingCorreo}
                onClick={handleProbarCorreo}
                className="shrink-0"
              >
                <Send className="h-4 w-4" />
                {testingCorreo ? "Enviando..." : "Enviar Correo de Prueba"}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Cuentas Bancarias Cifradas */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-[var(--neu-accent)]" />
              Cuentas Receptoras de Pago (Cifradas en Reposo)
            </CardTitle>
            <CardDescription>
              Los números de cuenta, teléfonos Pago Móvil y RIF/cédula se almacenan encriptados con AES-256
            </CardDescription>
          </div>
          <Button size="sm" variant="primary" onClick={() => setCuentaOpen(true)}>
            <Plus className="h-4 w-4" />
            Nueva Cuenta
          </Button>
        </CardHeader>
        <CardContent>
          {cuentas.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no has registrado cuentas bancarias receptoras para este condominio.
            </div>
          ) : (
            <div className="divide-y divide-[var(--neu-shadow-dark)]/25">
              {cuentas.map((c) => (
                <div
                  key={c.id}
                  className={`flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center sm:justify-between ${
                    !c.activa ? "opacity-55" : ""
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-[var(--neu-text-primary)]">{c.banco_o_plataforma}</p>
                      <Badge variant="default">{TIPO_CUENTA_LABELS[c.tipo]}</Badge>
                      {!c.activa && <Badge variant="danger">Inactiva</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                      Titular: <strong className="text-[var(--neu-text-primary)]">{c.titular}</strong>
                      {c.titular_documento ? ` (${c.titular_documento})` : ""} • Dato:{" "}
                      <span className="font-mono font-semibold text-[var(--neu-text-primary)]">
                        {c.numero_o_dato}
                      </span>
                    </p>
                  </div>
                  {c.activa && (
                    <Button
                      size="sm"
                      variant="destructive"
                      onClick={() => setDeactivatingCuenta(c)}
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

      {/* Modal Confirmación Activar Plan desde Modo Demo */}
      <Dialog
        open={Boolean(demoPlanToConfirm)}
        onClose={() => setDemoPlanToConfirm(null)}
        title="Confirmar Activación de Plan Real"
        description="Esta acción cerrará el Modo Demo y dejará tu cuenta lista para operar con datos reales."
      >
        <div className="space-y-4">
          <div className="neu-pressed flex items-start gap-3 rounded-2xl p-4 text-sm text-[var(--neu-warning)]">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" />
            <p className="text-[var(--neu-text-primary)]">
              Al activar el plan{" "}
              <strong className="font-semibold text-[var(--neu-accent)]">{demoPlanToConfirm?.nombre}</strong> (
              {demoPlanToConfirm?.codigo === "enterprise"
                ? "plan a medida"
                : `$${demoPlanToConfirm?.precio_mensual_base} USD/mes`}
              ), todos los inmuebles, gastos, avisos y pagos de
              prueba del <strong>Modo Demo</strong> se retirarán para dejar el sistema en blanco.
            </p>
          </div>
          {emailSinVerificar && (
            <div className="neu-pressed rounded-2xl p-4 text-xs font-medium text-[var(--neu-danger)]">
              Debes verificar tu correo electrónico antes de activar un plan real y limpiar el Modo Demo.
            </div>
          )}
          <div className="flex justify-end gap-2.5 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDemoPlanToConfirm(null)}
              disabled={changingPlan !== null}
            >
              Cancelar
            </Button>
            {emailSinVerificar ? (
              <Link href="/verificar-correo" className="neu-button neu-button--primary text-sm">
                Verificar Correo Ahora
              </Link>
            ) : (
              <Button
                type="button"
                variant="primary"
                onClick={handleConfirmarActivarPlanDemo}
                disabled={changingPlan !== null}
              >
                {changingPlan ? "Activando..." : "Confirmar y Limpiar Demo"}
              </Button>
            )}
          </div>
        </div>
      </Dialog>

      {/* Modal Nueva Cuenta Bancaria */}
      <Dialog
        open={cuentaOpen}
        onClose={() => setCuentaOpen(false)}
        title="Registrar Cuenta Receptora Cifrada"
        description="Los datos sensibles se cifran automáticamente antes de guardarse en PostgreSQL."
      >
        <form onSubmit={handleCrearCuenta} className="space-y-4">
          {cuentaModalError && (
            <div role="alert" className="neu-pressed flex items-start gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium text-[var(--neu-danger)]">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{cuentaModalError}</span>
            </div>
          )}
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

      <ConfirmDialog
        open={Boolean(deactivatingCuenta)}
        onClose={() => setDeactivatingCuenta(null)}
        onConfirm={handleConfirmDesactivarCuenta}
        title="Desactivar Cuenta Bancaria"
        description={`¿Deseas desactivar la cuenta "${deactivatingCuenta?.banco_o_plataforma ?? ""}"? Dejará de mostrarse a los residentes como opción de pago.`}
        confirmLabel="Desactivar Cuenta"
        variant="destructive"
        loading={deactivatingLoading}
      />
    </div>
  );
}
