"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Lock, Phone, User } from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { UsuarioMe } from "@/types/api";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";

interface MiPerfilModalProps {
  open: boolean;
  onClose: () => void;
}

export function MiPerfilModal({ open, onClose }: MiPerfilModalProps) {
  const { user, applyUser } = useAuth();
  const [tab, setTab] = useState<"datos" | "password">("datos");

  // Datos personales
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [savingDatos, setSavingDatos] = useState(false);

  // Contraseña
  const [passActual, setPassActual] = useState("");
  const [passNueva, setPassNueva] = useState("");
  const [passConfirm, setPassConfirm] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [savingPass, setSavingPass] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (open && user) {
      setNombre(user.nombre_completo || "");
      setTelefono(user.telefono || "");
      setPassActual("");
      setPassNueva("");
      setPassConfirm("");
      setFeedback(null);
      setTab("datos");
    }
  }, [open, user]);

  async function handleSaveDatos(e: React.FormEvent) {
    e.preventDefault();
    setSavingDatos(true);
    setFeedback(null);
    try {
      const res = await api.patch<{ detail: string; usuario: UsuarioMe }>("/auth/perfil/", {
        nombre_completo: nombre.trim(),
        telefono: telefono.trim(),
      });
      if (res.data.usuario) {
        applyUser(res.data.usuario);
      }
      setFeedback({ type: "success", text: res.data.detail || "Perfil actualizado correctamente." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar el perfil.") });
    } finally {
      setSavingDatos(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setFeedback(null);
    if (passNueva !== passConfirm) {
      setFeedback({ type: "error", text: "La nueva contraseña y su confirmación no coinciden." });
      return;
    }
    setSavingPass(true);
    try {
      const res = await api.post<{ detail: string }>("/auth/cambiar-password/", {
        password_actual: passActual,
        password_nueva: passNueva,
      });
      setPassActual("");
      setPassNueva("");
      setPassConfirm("");
      setFeedback({ type: "success", text: res.data.detail || "Contraseña actualizada correctamente." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cambiar la contraseña.") });
    } finally {
      setSavingPass(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Mi Perfil y Seguridad"
      description={user?.email || "Administra tus datos personales y tu contraseña de acceso."}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => {
              setTab("datos");
              setFeedback(null);
            }}
            className={`min-h-11 rounded-2xl px-3 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
              tab === "datos"
                ? "neu-pressed text-[var(--neu-accent)]"
                : "neu-button text-[var(--neu-text-secondary)]"
            }`}
          >
            <User className="h-4 w-4 shrink-0" />
            <span>Datos Personales</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("password");
              setFeedback(null);
            }}
            className={`min-h-11 rounded-2xl px-3 py-2 text-xs sm:text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
              tab === "password"
                ? "neu-pressed text-[var(--neu-accent)]"
                : "neu-button text-[var(--neu-text-secondary)]"
            }`}
          >
            <KeyRound className="h-4 w-4 shrink-0" />
            <span>Contraseña</span>
          </button>
        </div>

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

        {tab === "datos" ? (
          <form onSubmit={handleSaveDatos} className="space-y-4">
            <div>
              <Label htmlFor="perfil-nombre">Nombre completo *</Label>
              <div className="relative">
                <User className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="perfil-nombre"
                  required
                  minLength={2}
                  maxLength={150}
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Tu nombre y apellido"
                  className="pl-11"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="perfil-tel">Teléfono / WhatsApp (cifrado AES-256)</Label>
              <div className="relative">
                <Phone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="perfil-tel"
                  type="tel"
                  maxLength={40}
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  placeholder="Ej. +58 412 5551234"
                  className="pl-11"
                />
              </div>
              <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                Se almacena cifrado y se usa para contacto rápido del condominio.
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button type="submit" variant="primary" disabled={savingDatos}>
                {savingDatos ? "Guardando..." : "Guardar Perfil"}
              </Button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div>
              <Label htmlFor="pass-actual">Contraseña actual *</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="pass-actual"
                  type={showPass ? "text" : "password"}
                  autoComplete="current-password"
                  required
                  value={passActual}
                  onChange={(e) => setPassActual(e.target.value)}
                  placeholder="••••••••"
                  className="pl-11 pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((p) => !p)}
                  aria-label={showPass ? "Ocultar contraseñas" : "Mostrar contraseñas"}
                  aria-pressed={showPass}
                  className="absolute right-2 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-xl text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] cursor-pointer"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <Label htmlFor="pass-nueva">Nueva contraseña *</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="pass-nueva"
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={passNueva}
                  onChange={(e) => setPassNueva(e.target.value)}
                  placeholder="Mínimo 8 caracteres"
                  className="pl-11"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="pass-confirm">Confirmar nueva contraseña *</Label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
                <Input
                  id="pass-confirm"
                  type={showPass ? "text" : "password"}
                  autoComplete="new-password"
                  minLength={8}
                  required
                  value={passConfirm}
                  onChange={(e) => setPassConfirm(e.target.value)}
                  placeholder="Repite la nueva contraseña"
                  className="pl-11"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={onClose}>
                Cerrar
              </Button>
              <Button type="submit" variant="primary" disabled={savingPass}>
                {savingPass ? "Actualizando..." : "Actualizar Contraseña"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Dialog>
  );
}
