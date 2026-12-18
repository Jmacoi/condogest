"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import axios from "axios";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  MailCheck,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { api, extractErrorMessage } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function VerificarCorreoPage() {
  const router = useRouter();
  const { user, loading, refreshMe } = useAuth();
  const [codigo, setCodigo] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
    } else if (user.email_verificado) {
      router.replace("/dashboard");
    }
  }, [user, loading, router]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  async function handleVerify(e: React.FormEvent) {
    e.preventDefault();
    const clean = codigo.replace(/\D/g, "").slice(0, 6);
    if (clean.length !== 6) {
      setFeedback({ type: "error", text: "Ingresa el código completo de 6 dígitos." });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.post("/auth/verificar-correo/", { codigo: clean });
      await refreshMe();
      setFeedback({ type: "success", text: "¡Correo verificado correctamente! Redirigiendo..." });
      window.setTimeout(() => router.replace("/dashboard"), 900);
    } catch (err) {
      setFeedback({
        type: "error",
        text: extractErrorMessage(err, "Código incorrecto o expirado. Intenta nuevamente."),
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResend() {
    if (cooldown > 0 || resending) return;
    setResending(true);
    setFeedback(null);
    try {
      const res = await api.post<{ detail: string; cooldown_seconds?: number }>("/auth/reenviar-verificacion/");
      setCooldown(res.data.cooldown_seconds ?? 60);
      setFeedback({
        type: "success",
        text: res.data.detail || "Nuevo código enviado a tu correo electrónico.",
      });
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        const retryAfter = Number((err.response.data as { retry_after?: number })?.retry_after ?? 60);
        setCooldown(retryAfter);
      }
      setFeedback({
        type: "error",
        text: extractErrorMessage(err, "No se pudo reenviar el código en este momento."),
      });
    } finally {
      setResending(false);
    }
  }

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[var(--neu-bg)] p-4">
        <div className="neu-surface px-6 py-4 text-sm font-medium text-[var(--neu-text-secondary)]">
          Cargando verificación...
        </div>
      </div>
    );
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
          <div className="neu-surface flex h-16 w-16 items-center justify-center rounded-3xl text-[var(--neu-accent)]">
            <MailCheck className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="mt-5 text-2xl sm:text-3xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Verifica tu correo
          </h1>
          <p className="mt-1.5 text-sm text-[var(--neu-text-secondary)]">
            Enviamos un código de 6 dígitos a{" "}
            <strong className="font-semibold text-[var(--neu-text-primary)]">{user.email}</strong>
          </p>
        </div>

        <Card className="p-1 sm:p-2">
          <CardHeader>
            <CardTitle className="text-lg">Código de verificación</CardTitle>
            <CardDescription>
              Ingresa el código recibido para habilitar planes reales y gestión de propiedades
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            {feedback && (
              <div
                role={feedback.type === "error" ? "alert" : "status"}
                className={`neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
                  feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
                }`}
              >
                {feedback.type === "success" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <form onSubmit={handleVerify} className="space-y-4">
              <div>
                <Label htmlFor="otp-code">Código de 6 dígitos</Label>
                <Input
                  id="otp-code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={codigo}
                  onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="text-center font-mono text-2xl font-bold tracking-[0.45em]"
                />
              </div>

              <Button
                type="submit"
                variant="primary"
                size="lg"
                className="w-full"
                disabled={submitting || codigo.length !== 6}
              >
                {submitting ? "Verificando..." : "Confirmar Correo"}
              </Button>
            </form>

            <div className="space-y-3 pt-1">
              <Button
                type="button"
                variant={cooldown > 0 ? "secondary" : "outline"}
                className="w-full"
                disabled={cooldown > 0 || resending}
                onClick={handleResend}
              >
                {cooldown > 0 ? (
                  <>
                    <Clock className="h-4 w-4" />
                    Reenviar disponible en 00:{String(cooldown).padStart(2, "0")}
                  </>
                ) : (
                  <>
                    <RefreshCw className="h-4 w-4" />
                    {resending ? "Enviando..." : "Reenviar código de verificación"}
                  </>
                )}
              </Button>

              <div className="text-center">
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] transition-colors"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Seguir explorando en Modo Demo
                </Link>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
