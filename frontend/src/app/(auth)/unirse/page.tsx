"use client";

import React, { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Home,
  KeyRound,
  Lock,
  Mail,
  Phone,
  Search,
  User,
} from "lucide-react";
import { api, extractErrorMessage, tokenStorage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { UnirseInfoResponse, UsuarioMe } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";

function UnirseContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { applyUser } = useAuth();

  const initialCode = (searchParams.get("codigo") || "").trim().toUpperCase();
  const [codigoInput, setCodigoInput] = useState(initialCode);
  const [info, setInfo] = useState<UnirseInfoResponse | null>(null);
  const [loadingInfo, setLoadingInfo] = useState(Boolean(initialCode));
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [inmuebleId, setInmuebleId] = useState("");
  const [rolSolicitado, setRolSolicitado] = useState<"propietario" | "inquilino">("propietario");
  const [nombreCompleto, setNombreCompleto] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [otpRequiredMessage, setOtpRequiredMessage] = useState<string | null>(null);
  const [codigoOtp, setCodigoOtp] = useState("");

  const cargarCondominio = useCallback(async (code: string) => {
    const clean = code.trim().toUpperCase();
    if (!clean) return;
    setLoadingInfo(true);
    setLookupError(null);
    setSubmitError(null);
    try {
      const res = await api.get<UnirseInfoResponse>(`/auth/unirse/${encodeURIComponent(clean)}/`);
      setInfo(res.data);
      setInmuebleId((prev) => prev || res.data.inmuebles[0]?.id || "");
    } catch (err) {
      setInfo(null);
      setLookupError(extractErrorMessage(err, "No se encontró un condominio con ese código de invitación."));
    } finally {
      setLoadingInfo(false);
    }
  }, []);

  useEffect(() => {
    api.get("/health/", { timeout: 65000 }).catch(() => {});
    if (initialCode) {
      void cargarCondominio(initialCode);
    }
  }, [initialCode, cargarCondominio]);

  async function handleBuscarCodigo(e: React.FormEvent) {
    e.preventDefault();
    await cargarCondominio(codigoInput);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!info) return;
    setSubmitError(null);
    if (!inmuebleId) {
      setSubmitError("Selecciona tu inmueble de la lista.");
      return;
    }
    if (password !== confirmPassword) {
      setSubmitError("Las contraseñas no coinciden.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.post<{
        estado: "aprobado" | "pendiente" | "verificacion_requerida";
        detail: string;
        access?: string;
        refresh?: string;
        usuario?: UsuarioMe;
      }>(`/auth/unirse/${encodeURIComponent(info.codigo_invitacion)}/`, {
        inmueble_id: inmuebleId,
        rol_solicitado: rolSolicitado,
        nombre_completo: nombreCompleto.trim(),
        email: email.trim(),
        telefono: telefono.trim(),
        password,
        ...(otpRequiredMessage && codigoOtp.trim() ? { codigo_otp: codigoOtp.trim() } : {}),
      });

      if (res.data.estado === "verificacion_requerida") {
        setOtpRequiredMessage(
          res.data.detail || "Enviamos un código de 6 dígitos a tu correo para confirmar que eres el titular."
        );
        return;
      }

      if (res.data.estado === "aprobado" && res.data.access && res.data.refresh && res.data.usuario) {
        tokenStorage.setTokens(res.data.access, res.data.refresh);
        applyUser(res.data.usuario);
        router.replace("/portal");
        return;
      }

      setPendingMessage(
        res.data.detail ||
          "Tu solicitud fue enviada a la administración. Te avisaremos por correo cuando sea aprobada."
      );
    } catch (err) {
      setSubmitError(extractErrorMessage(err, "No se pudo completar el registro. Verifica tus datos."));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="relative flex min-h-dvh flex-col justify-center bg-[var(--neu-bg)] px-4 py-12 sm:px-6 lg:px-8">
      <div className="absolute left-4 top-4 sm:left-6 sm:top-6">
        <Link
          href="/"
          className="neu-button min-h-0 h-11 rounded-2xl px-3.5 text-xs font-semibold text-[var(--neu-text-secondary)]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Inicio
        </Link>
      </div>
      <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="mx-auto w-full max-w-md">
        <div className="mb-7 flex flex-col items-center text-center">
          <Link href="/" aria-label="CondoGest — Volver al inicio" className="rounded-3xl">
            <BrandMark size="lg" variant="surface" />
          </Link>
          <h1 className="mt-5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            {info ? info.condominio_nombre : "Unirme a mi Condominio"}
          </h1>
          <p className="mt-1.5 text-sm text-[var(--neu-text-secondary)]">
            {info
              ? "Selecciona tu unidad y crea tu cuenta de residente en CondoGest"
              : "Ingresa el código compartido por tu junta de condominio"}
          </p>
        </div>

        <Card className="p-1 sm:p-2">
          {pendingMessage ? (
            <CardContent className="space-y-5 py-6 text-center">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-success)]">
                <CheckCircle2 className="h-7 w-7" />
              </div>
              <div className="space-y-2">
                <h2 className="text-lg font-bold text-[var(--neu-text-primary)]">
                  Solicitud Enviada
                </h2>
                <p className="text-sm text-[var(--neu-text-secondary)]">{pendingMessage}</p>
              </div>
              <div className="pt-2">
                <Link href="/login" className="neu-button neu-button--primary w-full justify-center">
                  Ir a Iniciar Sesión
                </Link>
              </div>
            </CardContent>
          ) : !info ? (
            <>
              <CardHeader>
                <CardTitle className="text-lg">Código de Invitación</CardTitle>
                <CardDescription>
                  Pide a tu administrador el enlace o código del grupo del condominio
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleBuscarCodigo} className="space-y-4">
                  {lookupError && (
                    <div
                      role="alert"
                      className="neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{lookupError}</span>
                    </div>
                  )}
                  <div>
                    <Label htmlFor="unirse-codigo">Código del condominio</Label>
                    <div className="relative">
                      <KeyRound className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                      <Input
                        id="unirse-codigo"
                        required
                        value={codigoInput}
                        onChange={(e) => setCodigoInput(e.target.value.toUpperCase())}
                        placeholder="Ej. PARQ-8492"
                        className="pl-11 uppercase tracking-wider font-mono"
                      />
                    </div>
                  </div>
                  <Button type="submit" variant="primary" className="w-full" disabled={loadingInfo}>
                    <Search className="h-4 w-4" />
                    {loadingInfo ? "Verificando código..." : "Continuar"}
                  </Button>
                </form>
                <p className="mt-5 text-center text-xs text-[var(--neu-text-secondary)]">
                  ¿Ya tienes cuenta?{" "}
                  <Link href="/login" className="font-semibold text-[var(--neu-accent)] hover:underline">
                    Inicia sesión aquí
                  </Link>
                </p>
              </CardContent>
            </>
          ) : (
            <>
              <CardHeader>
                <CardTitle className="text-lg">Registro de Residente</CardTitle>
                <CardDescription>
                  Si tu correo ya está registrado por la junta, entrarás de inmediato al portal
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleSubmit} className="space-y-4">
                  {submitError && (
                    <div
                      role="alert"
                      className="neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
                    >
                      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{submitError}</span>
                    </div>
                  )}

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <Label htmlFor="u-inmueble">Tu Inmueble *</Label>
                      <div className="relative">
                        <Home className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                        <Select
                          id="u-inmueble"
                          required
                          value={inmuebleId}
                          onChange={(e) => setInmuebleId(e.target.value)}
                          className="pl-10"
                        >
                          {info.inmuebles.length === 0 ? (
                            <option value="">Sin inmuebles cargados</option>
                          ) : (
                            info.inmuebles.map((inm) => (
                              <option key={inm.id} value={inm.id}>
                                {inm.label}
                                {inm.propietario_activo ? " (Propietario ya activo)" : ""}
                              </option>
                            ))
                          )}
                        </Select>
                      </div>
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="u-rol">Soy *</Label>
                      <Select
                        id="u-rol"
                        value={rolSolicitado}
                        onChange={(e) => setRolSolicitado(e.target.value as "propietario" | "inquilino")}
                      >
                        <option value="propietario">Propietario</option>
                        <option value="inquilino">Inquilino</option>
                      </Select>
                    </div>
                  </div>

                  {info.inmuebles.find((i) => i.id === inmuebleId)?.propietario_activo &&
                    rolSolicitado === "propietario" && (
                      <div className="neu-pressed rounded-2xl px-4 py-3 text-xs text-[var(--neu-warning)]">
                        Esta vivienda ya tiene un propietario activo. Si eres inquilino selecciona{" "}
                        <strong>Inquilino</strong>; si eres el nuevo propietario, tu solicitud quedará pendiente de
                        revisión por la administración.
                      </div>
                    )}

                  <div>
                    <Label htmlFor="u-nombre">Nombre completo *</Label>
                    <div className="relative">
                      <User className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                      <Input
                        id="u-nombre"
                        required
                        autoComplete="name"
                        value={nombreCompleto}
                        onChange={(e) => setNombreCompleto(e.target.value)}
                        placeholder="Ej. María González"
                        className="pl-11"
                      />
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="min-w-0">
                      <Label htmlFor="u-email">Correo electrónico *</Label>
                      <div className="relative">
                        <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                        <Input
                          id="u-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          placeholder="tu@correo.com"
                          className="pl-11"
                        />
                      </div>
                    </div>
                    <div className="min-w-0">
                      <Label htmlFor="u-tel">Teléfono (opcional)</Label>
                      <div className="relative">
                        <Phone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                        <Input
                          id="u-tel"
                          type="tel"
                          value={telefono}
                          onChange={(e) => setTelefono(e.target.value)}
                          placeholder="0414-5550101"
                          className="pl-11"
                        />
                      </div>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="u-pass">Contraseña (mín. 8 caracteres) *</Label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                      <Input
                        id="u-pass"
                        type={showPassword ? "text" : "password"}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Crea tu contraseña"
                        className="pl-11 pr-11"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Ocultar contraseña" : "Ver contraseña"}
                        aria-pressed={showPassword}
                        className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-2xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)]"
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <Label htmlFor="u-confirm">Confirmar contraseña *</Label>
                    <div className="relative">
                      <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                      <Input
                        id="u-confirm"
                        type={showConfirm ? "text" : "password"}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repite tu contraseña"
                        className="pl-11 pr-12"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirm((v) => !v)}
                        aria-label={showConfirm ? "Ocultar contraseña" : "Ver contraseña"}
                        aria-pressed={showConfirm}
                        className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-2xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)]"
                      >
                        {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  {otpRequiredMessage && (
                    <div className="neu-pressed rounded-2xl p-4 space-y-2.5">
                      <p className="text-xs font-medium text-[var(--neu-accent)]">{otpRequiredMessage}</p>
                      <div>
                        <Label htmlFor="u-otp">Código de verificación de 6 dígitos *</Label>
                        <Input
                          id="u-otp"
                          required
                          maxLength={6}
                          inputMode="numeric"
                          value={codigoOtp}
                          onChange={(e) => setCodigoOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                          placeholder="000000"
                          className="font-mono tracking-[0.35em] text-center"
                        />
                      </div>
                    </div>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full"
                    disabled={submitting || info.inmuebles.length === 0 || (Boolean(otpRequiredMessage) && codigoOtp.length !== 6)}
                  >
                    {submitting
                      ? "Procesando..."
                      : otpRequiredMessage
                        ? "Confirmar Código y Activar Cuenta"
                        : "Crear Cuenta de Residente"}
                    {!submitting && <ArrowRight className="h-4 w-4" />}
                  </Button>
                </form>

                <p className="mt-5 text-center text-xs text-[var(--neu-text-secondary)]">
                  ¿Ya tienes cuenta?{" "}
                  <Link href="/login" className="font-semibold text-[var(--neu-accent)] hover:underline">
                    Inicia sesión aquí
                  </Link>
                </p>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function UnirsePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[var(--neu-bg)]">
          <div className="h-12 w-12 animate-pulse rounded-2xl neu-surface" />
        </div>
      }
    >
      <UnirseContent />
    </Suspense>
  );
}
