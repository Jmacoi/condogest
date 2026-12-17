"use client";

import React, { useEffect, useState } from "react";
import { AlertCircle, AlertTriangle, CheckCircle2, Mail, Save, Trash2 } from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { CondominioResumen, MonedaBase, TipoPropiedad, UsuarioMe } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

const TIPO_PROPIEDAD_OPTIONS: Array<{ value: TipoPropiedad; label: string }> = [
  { value: "edificio", label: "Edificio" },
  { value: "condominio", label: "Condominio" },
  { value: "urbanizacion", label: "Urbanización" },
  { value: "torre", label: "Torre" },
  { value: "centro_comercial", label: "Centro Comercial" },
  { value: "mixto", label: "Mixto" },
];

interface EditarCondominioModalProps {
  open: boolean;
  condo: CondominioResumen;
  onClose: () => void;
  onDeleted?: () => void;
}

export function EditarCondominioModal({ open, condo, onClose, onDeleted }: EditarCondominioModalProps) {
  const { user, applyUser, refreshMe } = useAuth();

  const [form, setForm] = useState({
    nombre: condo.nombre,
    tipo_propiedad: (condo.tipo_propiedad || "condominio") as TipoPropiedad,
    rif: condo.rif,
    direccion: condo.direccion || "",
    moneda_base: condo.moneda_base as MonedaBase,
    porcentaje_fondo_reserva: condo.porcentaje_fondo_reserva || "0.00",
    dia_vencimiento: String(condo.dia_vencimiento || 5),
  });
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Eliminación segura con código OTP por correo
  const [otpSent, setOtpSent] = useState(false);
  const [sendingOtp, setSendingOtp] = useState(false);
  const [otpCode, setOtpCode] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (open) {
      setForm({
        nombre: condo.nombre,
        tipo_propiedad: (condo.tipo_propiedad || "condominio") as TipoPropiedad,
        rif: condo.rif,
        direccion: condo.direccion || "",
        moneda_base: condo.moneda_base as MonedaBase,
        porcentaje_fondo_reserva: condo.porcentaje_fondo_reserva || "0.00",
        dia_vencimiento: String(condo.dia_vencimiento || 5),
      });
      setFeedback(null);
      setOtpSent(false);
      setOtpCode("");
    }
  }, [open, condo]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await api.patch<{ usuario?: UsuarioMe }>(`/condominios/${condo.id}/`, {
        nombre: form.nombre.trim(),
        tipo_propiedad: form.tipo_propiedad,
        rif: form.rif.trim().toUpperCase(),
        direccion: form.direccion.trim(),
        moneda_base: form.moneda_base,
        porcentaje_fondo_reserva: form.porcentaje_fondo_reserva || "0.00",
        dia_vencimiento: Number(form.dia_vencimiento) || 5,
      });
      if (res.data.usuario) {
        applyUser(res.data.usuario);
      } else {
        await refreshMe();
      }
      setFeedback({ type: "success", text: "Datos del condominio actualizados correctamente." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron guardar los cambios.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleSolicitarCodigo() {
    setSendingOtp(true);
    setFeedback(null);
    try {
      const res = await api.post<{ detail: string }>(`/condominios/${condo.id}/solicitar-eliminacion/`);
      setOtpSent(true);
      setFeedback({ type: "success", text: res.data.detail || "Código de seguridad enviado a tu correo." });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar el código de seguridad.") });
    } finally {
      setSendingOtp(false);
    }
  }

  async function handleConfirmarEliminacion(e: React.FormEvent) {
    e.preventDefault();
    setDeleting(true);
    setFeedback(null);
    try {
      const res = await api.post<{ usuario?: UsuarioMe }>(`/condominios/${condo.id}/eliminar/`, {
        codigo: otpCode.trim(),
      });
      if (res.data.usuario) {
        applyUser(res.data.usuario);
      } else {
        await refreshMe();
      }
      onClose();
      onDeleted?.();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo eliminar el condominio.") });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Configurar Condominio"
      description="Edita el nombre, RIF o parámetros de la propiedad, o elimínala con verificación por correo."
    >
      <div className="space-y-5">
        {feedback && (
          <div
            role="status"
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

        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="ec-nombre">Nombre *</Label>
              <Input
                id="ec-nombre"
                required
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="ec-tipo">Tipo de Propiedad</Label>
              <Select
                id="ec-tipo"
                value={form.tipo_propiedad}
                onChange={(e) => setForm({ ...form, tipo_propiedad: e.target.value as TipoPropiedad })}
              >
                {TIPO_PROPIEDAD_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="min-w-0">
              <Label htmlFor="ec-rif">RIF *</Label>
              <Input
                id="ec-rif"
                required
                value={form.rif}
                onChange={(e) => setForm({ ...form, rif: e.target.value })}
                className="uppercase"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="ec-moneda">Moneda Base</Label>
              <Select
                id="ec-moneda"
                value={form.moneda_base}
                onChange={(e) => setForm({ ...form, moneda_base: e.target.value as MonedaBase })}
              >
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
              </Select>
            </div>
            <div className="min-w-0">
              <Label htmlFor="ec-fondo">Fondo Reserva (%)</Label>
              <Input
                id="ec-fondo"
                type="number"
                step="0.01"
                min="0"
                max="100"
                value={form.porcentaje_fondo_reserva}
                onChange={(e) => setForm({ ...form, porcentaje_fondo_reserva: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="sm:col-span-2 min-w-0">
              <Label htmlFor="ec-dir">Dirección</Label>
              <Input
                id="ec-dir"
                value={form.direccion}
                onChange={(e) => setForm({ ...form, direccion: e.target.value })}
                placeholder="Ej. Av. Principal, Caracas"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="ec-vence">Día vencimiento</Label>
              <Input
                id="ec-vence"
                type="number"
                min="1"
                max="28"
                value={form.dia_vencimiento}
                onChange={(e) => setForm({ ...form, dia_vencimiento: e.target.value })}
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}>
              Cerrar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? "Guardando..." : "Guardar Cambios"}
            </Button>
          </div>
        </form>

        {/* Zona de Peligro: Eliminar Condominio con código OTP por correo */}
        <div className="neu-pressed rounded-2xl p-4 space-y-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-danger)]" />
            <div className="min-w-0">
              <p className="text-sm font-bold text-[var(--neu-danger)]">Eliminar Condominio</p>
              <p className="text-xs text-[var(--neu-text-secondary)]">
                Por seguridad, te enviaremos un código de 6 dígitos a{" "}
                <strong className="text-[var(--neu-text-primary)]">{user?.email}</strong> para confirmar la eliminación
                de <strong>{condo.nombre}</strong>.
              </p>
            </div>
          </div>

          {!otpSent ? (
            <Button
              type="button"
              variant="destructive"
              size="sm"
              disabled={sendingOtp}
              onClick={handleSolicitarCodigo}
            >
              <Mail className="h-4 w-4" />
              {sendingOtp ? "Enviando código..." : "Enviar código de seguridad para eliminar"}
            </Button>
          ) : (
            <form onSubmit={handleConfirmarEliminacion} className="space-y-3">
              <div>
                <Label htmlFor="ec-otp">Código de seguridad de 6 dígitos *</Label>
                <Input
                  id="ec-otp"
                  required
                  maxLength={6}
                  inputMode="numeric"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="000000"
                  className="font-mono tracking-[0.35em] text-center"
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={sendingOtp}
                  onClick={handleSolicitarCodigo}
                >
                  Reenviar código
                </Button>
                <Button
                  type="submit"
                  variant="destructive"
                  size="sm"
                  disabled={deleting || otpCode.length !== 6}
                >
                  <Trash2 className="h-4 w-4" />
                  {deleting ? "Eliminando..." : "Confirmar Eliminación"}
                </Button>
              </div>
            </form>
          )}
        </div>
      </div>
    </Dialog>
  );
}
