"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
} from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { BrandMark } from "@/components/ui/brand-mark";

export default function RecuperarPasswordPage() {
  const [step, setStep] = useState<"request" | "confirm" | "done">("request");
  const [email, setEmail] = useState("");
  const [codigo, setCodigo] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await api.post<{ detail: string }>("/auth/password-reset/solicitar/", {
        email: email.trim().toLowerCase(),
      });
      setInfo(res.data.detail);
      setStep("confirm");
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo procesar la solicitud. Intenta de nuevo."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);

    if (newPassword !== confirmPassword) {
      setError("Las contraseñas no coinciden.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post<{ detail: string }>("/auth/password-reset/confirmar/", {
        email: email.trim().toLowerCase(),
        codigo: codigo.trim(),
        new_password: newPassword,
      });
      setInfo(res.data.detail);
      setStep("done");
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo restablecer la contraseña."));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    setError(null);
    setInfo(null);
    setSubmitting(true);
    try {
      const res = await api.post<{ detail: string }>("/auth/password-reset/solicitar/", {
        email: email.trim().toLowerCase(),
      });
      setInfo(res.data.detail);
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo reenviar el código."));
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
        <div className="mb-8 flex flex-col items-center text-center">
          <Link href="/" aria-label="CondoGest — Volver al inicio" className="rounded-3xl">
            <BrandMark size="lg" variant="surface" />
          </Link>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Recuperar contraseña
          </h1>
          <p className="mt-1.5 text-sm text-[var(--neu-text-secondary)]">
            Te enviaremos un código de seguridad de 6 dígitos a tu correo
          </p>
        </div>

        <Card className="p-1 sm:p-2">
          <CardHeader>
            <CardTitle className="text-lg">
              {step === "request"
                ? "Paso 1: Ingresa tu correo"
                : step === "confirm"
                  ? "Paso 2: Código y nueva contraseña"
                  : "¡Contraseña actualizada!"}
            </CardTitle>
            <CardDescription>
              {step === "request"
                ? "Escribe el correo asociado a tu cuenta en CondoGest"
                : step === "confirm"
                  ? `Revisa la bandeja de entrada de ${email.trim().toLowerCase()}`
                  : "Ya puedes iniciar sesión con tu nueva clave"}
            </CardDescription>
          </CardHeader>

          <CardContent>
            {error && (
              <div
                role="alert"
                className="mb-4 neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            {info && (
              <div
                role="status"
                className="mb-4 neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-accent)]"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{info}</span>
              </div>
            )}

            {step === "request" && (
              <form onSubmit={handleRequest} className="space-y-5">
                <div>
                  <Label htmlFor="rec-email">Correo electrónico</Label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                      aria-hidden="true"
                    />
                    <Input
                      id="rec-email"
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

                <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                  {submitting ? "Enviando código..." : "Enviar código de recuperación"}
                  {!submitting && <ArrowRight className="h-4 w-4" aria-hidden="true" />}
                </Button>
              </form>
            )}

            {step === "confirm" && (
              <form onSubmit={handleConfirm} className="space-y-4">
                <div>
                  <Label htmlFor="rec-otp">Código de 6 dígitos</Label>
                  <div className="relative">
                    <KeyRound
                      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                      aria-hidden="true"
                    />
                    <Input
                      id="rec-otp"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={codigo}
                      onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="000000"
                      className="pl-11 font-mono text-base tracking-[0.35em]"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="rec-pass">Nueva contraseña</Label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                      aria-hidden="true"
                    />
                    <Input
                      id="rec-pass"
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Mínimo 8 caracteres"
                      className="pl-11 pr-12"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPass((p) => !p)}
                      aria-label={showPass ? "Ocultar contraseña" : "Mostrar contraseña"}
                      aria-pressed={showPass}
                      className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] cursor-pointer"
                    >
                      {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <Label htmlFor="rec-pass2">Confirmar nueva contraseña</Label>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]"
                      aria-hidden="true"
                    />
                    <Input
                      id="rec-pass2"
                      type={showPass ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Repite tu nueva contraseña"
                      className="pl-11"
                    />
                  </div>
                </div>

                <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
                  {submitting ? "Guardando..." : "Restablecer contraseña"}
                </Button>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setStep("request");
                      setCodigo("");
                      setError(null);
                      setInfo(null);
                    }}
                    className="font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] cursor-pointer"
                  >
                    Cambiar correo
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleResend}
                    className="font-semibold text-[var(--neu-accent)] hover:text-[var(--neu-accent-hover)] cursor-pointer disabled:opacity-50"
                  >
                    Reenviar código
                  </button>
                </div>
              </form>
            )}

            {step === "done" && (
              <div className="space-y-4">
                <Link
                  href="/login"
                  className="neu-button neu-button--primary w-full min-h-11 text-sm font-semibold"
                >
                  Ir a iniciar sesión
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </div>
            )}

            <div className="mt-6 text-center">
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] transition-colors"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                Volver a iniciar sesión
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
