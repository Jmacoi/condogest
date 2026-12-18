"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  Sparkles,
  User,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api, extractErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";

export default function RegistroPage() {
  const router = useRouter();
  const { register } = useAuth();
  const [nombreCompleto, setNombreCompleto] = useState("");
  const [email, setEmail] = useState("");
  const [telefono, setTelefono] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [wakingUp, setWakingUp] = useState(false);

  useEffect(() => {
    api.get("/health/", { timeout: 65000 }).catch(() => {});
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setSubmitting(true);
    setWakingUp(false);
    const slowTimer = window.setTimeout(() => setWakingUp(true), 4000);
    try {
      await register({
        email: email.trim(),
        password,
        nombre_completo: nombreCompleto.trim(),
        telefono: telefono.trim(),
      });
      router.replace("/dashboard");
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo completar el registro. Verifica los datos ingresados."));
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
        <div className="mb-7 flex flex-col items-center text-center">
          <Link href="/" aria-label="CondoGest — Volver al inicio" className="rounded-3xl">
            <BrandMark size="lg" variant="surface" />
          </Link>
          <h1 className="mt-5 text-3xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Crear cuenta en CondoGest
          </h1>
          <p className="mt-1.5 text-sm text-[var(--neu-text-secondary)]">
            Explora el sistema completo al instante con nuestro Modo Demo interactivo
          </p>
        </div>

        <Card className="p-1 sm:p-2">
          <CardHeader>
            <CardTitle className="text-lg">Registro de Administrador</CardTitle>
            <CardDescription>
              Crearemos un condominio de ejemplo para que pruebes todas las funciones
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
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
                <Label htmlFor="reg-nombre">Nombre completo *</Label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="reg-nombre"
                    type="text"
                    autoComplete="name"
                    required
                    value={nombreCompleto}
                    onChange={(e) => setNombreCompleto(e.target.value)}
                    placeholder="Ej. María Fernández"
                    className="pl-11"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="reg-email">Correo electrónico *</Label>
                <div className="relative">
                  <Mail
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="reg-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@micondominio.ve"
                    className="pl-11"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="reg-tel">Teléfono (opcional)</Label>
                <div className="relative">
                  <Phone
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="reg-tel"
                    type="tel"
                    autoComplete="tel"
                    value={telefono}
                    onChange={(e) => setTelefono(e.target.value)}
                    placeholder="Ej. 0414-5550101"
                    className="pl-11"
                  />
                </div>
              </div>

              <div>
                <Label htmlFor="reg-pass">Contraseña (mínimo 8 caracteres) *</Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="reg-pass"
                    type={showPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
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

              <div>
                <Label htmlFor="reg-pass2">Confirmar contraseña *</Label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
                  <Input
                    id="reg-pass2"
                    type={showConfirmPassword ? "text" : "password"}
                    autoComplete="new-password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="••••••••"
                    className="pl-11 pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    aria-label={showConfirmPassword ? "Ocultar confirmación de contraseña" : "Mostrar confirmación de contraseña"}
                    aria-pressed={showConfirmPassword}
                    className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-1"
                  >
                    {showConfirmPassword ? (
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
                    ? "Preparando tu entorno demo..."
                    : "Creando cuenta..."
                  : "Crear cuenta y probar Demo"}
                {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
              </Button>
            </form>

            <div className="mt-5 flex items-center justify-center gap-2 text-xs text-[var(--neu-text-secondary)]">
              <Sparkles className="h-4 w-4 text-[var(--neu-accent)] shrink-0" aria-hidden="true" />
              <span>Sin tarjeta de crédito • Datos demo listos al ingresar</span>
            </div>

            <div className="mt-4 text-center text-xs text-[var(--neu-text-secondary)]">
              ¿Ya tienes una cuenta?{" "}
              <Link
                href="/login"
                className="font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] transition-colors"
              >
                Iniciar sesión
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
