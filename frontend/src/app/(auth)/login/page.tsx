"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, Eye, EyeOff, Lock, Mail, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api, extractErrorMessage, tokenStorage } from "@/lib/api";
import { isAdminRole } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);

  // Pre-calentamiento silencioso del backend mientras el usuario escribe sus credenciales
  useEffect(() => {
    api.get("/health/", { timeout: 65000 }).catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    setWakingUp(false);
    const slowTimer = window.setTimeout(() => setWakingUp(true), 4000);
    try {
      const me = await login(email.trim(), password);
      const savedId = tokenStorage.getCondominioId();
      const active = me.membresias.find((m) => m.condominio.id === savedId) ?? me.membresias[0];
      if (me.membresias.length === 0 || isAdminRole(active?.rol)) {
        router.replace("/dashboard");
      } else {
        router.replace("/portal");
      }
    } catch (err) {
      setError(extractErrorMessage(err, "Credenciales inválidas. Verifica tu correo y contraseña."));
    } finally {
      window.clearTimeout(slowTimer);
      setSubmitting(false);
      setWakingUp(false);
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
        <div className="mb-8 flex flex-col items-center text-center">
          <Link href="/" aria-label="CondoGest — Volver al inicio" className="rounded-3xl">
            <BrandMark size="lg" variant="surface" />
          </Link>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-[var(--neu-text-primary)]">CondoGest</h1>
          <p className="mt-1.5 text-sm text-[var(--neu-text-secondary)]">
            Gestión financiera, multimoneda BCV y cobranza de condominios
          </p>
        </div>

        <Card className="p-1 sm:p-2">
          <CardHeader>
            <CardTitle className="text-lg">Iniciar sesión</CardTitle>
            <CardDescription>Ingresa con tu cuenta de administrador o residente</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div
                  role="alert"
                  className="neu-pressed flex items-start gap-2.5 px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <Label htmlFor="email">Correo electrónico</Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@condo.ve"
                    className="pl-11"
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <Label htmlFor="password" className="mb-0">Contraseña</Label>
                  <Link
                    href="/recuperar-password"
                    className="text-xs font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
                  >
                    ¿Olvidaste tu contraseña?
                  </Link>
                </div>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pl-11 pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
                    aria-pressed={showPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-1"
                  >
                    {showPassword ? (
                      <EyeOff className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Eye className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                {submitting
                  ? wakingUp
                    ? "Despertando servidor, un momento..."
                    : "Verificando..."
                  : "Ingresar a la plataforma"}
                {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </Button>
            </form>

            <div className="mt-6 flex items-center justify-center gap-2 text-xs text-[var(--neu-text-secondary)]">
              <ShieldCheck className="h-4 w-4 text-[var(--neu-accent)]" aria-hidden="true" />
              <span>Acceso seguro multi-tenant con precisión contable</span>
            </div>

            <div className="mt-4 space-y-1.5 text-center text-xs text-[var(--neu-text-secondary)]">
              <div>
                ¿Nuevo en CondoGest?{" "}
                <Link
                  href="/registro"
                  className="font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
                >
                  Crear cuenta y probar Modo Demo
                </Link>
              </div>
              <div>
                ¿Eres residente?{" "}
                <Link
                  href="/unirse"
                  className="font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
                >
                  Únete con el código de tu condominio
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
