"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Shield,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { ROL_LABELS } from "@/lib/format";
import type { MiembroEquipoAdmin } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

export function EquipoAdminCard() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const isAdmin = activeMembresia?.rol === "administrador" || activeMembresia?.rol === "superadmin";

  const [equipo, setEquipo] = useState<MiembroEquipoAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [openAdd, setOpenAdd] = useState(false);
  const [saving, setSaving] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    email: string;
    password_temporal: string | null;
    detail: string;
  } | null>(null);
  const [copiedPass, setCopiedPass] = useState(false);
  const [form, setForm] = useState({
    email: "",
    nombre_completo: "",
    telefono: "",
    rol: "administrador" as "administrador" | "junta",
    password: "",
  });

  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [revoking, setRevoking] = useState<MiembroEquipoAdmin | null>(null);
  const [revokingLoading, setRevokingLoading] = useState(false);

  const loadEquipo = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const res = await api.get<MiembroEquipoAdmin[]>("/equipo-admin/", { signal });
        if (!signal?.aborted) setEquipo(res.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar el equipo administrativo.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId]
  );

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void loadEquipo(controller.signal);
    return () => controller.abort();
  }, [loadEquipo]);

  async function handleDesignar(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    setCreatedResult(null);
    try {
      const res = await api.post<{
        miembro: MiembroEquipoAdmin;
        password_temporal: string | null;
        detail: string;
      }>("/equipo-admin/", {
        email: form.email.trim().toLowerCase(),
        nombre_completo: form.nombre_completo.trim(),
        telefono: form.telefono.trim(),
        rol: form.rol,
        password: form.password.trim() || undefined,
      });
      setCreatedResult({
        email: res.data.miembro.email,
        password_temporal: res.data.password_temporal,
        detail: res.data.detail,
      });
      setForm({ email: "", nombre_completo: "", telefono: "", rol: "administrador", password: "" });
      setFeedback({ type: "success", text: res.data.detail });
      await loadEquipo();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo designar al miembro.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleCambiarRol(m: MiembroEquipoAdmin, nuevoRol: "administrador" | "junta") {
    setUpdatingId(m.id);
    setFeedback(null);
    try {
      await api.patch(`/equipo-admin/${m.id}/`, { rol: nuevoRol });
      setFeedback({
        type: "success",
        text: `Rol de ${m.nombre_completo} actualizado a ${ROL_LABELS[nuevoRol]}.`,
      });
      await loadEquipo();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cambiar el rol.") });
    } finally {
      setUpdatingId(null);
    }
  }

  async function handleConfirmRevocar() {
    if (!revoking) return;
    setRevokingLoading(true);
    setFeedback(null);
    try {
      const res = await api.delete<{ detail?: string }>(`/equipo-admin/${revoking.id}/`);
      setRevoking(null);
      setFeedback({ type: "success", text: res.data?.detail || "Acceso administrativo revocado." });
      await loadEquipo();
    } catch (err) {
      setRevoking(null);
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo revocar el acceso.") });
    } finally {
      setRevokingLoading(false);
    }
  }

  async function copyTempPass(pass: string) {
    try {
      await navigator.clipboard.writeText(pass);
      setCopiedPass(true);
      window.setTimeout(() => setCopiedPass(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  }

  return (
    <>
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Users className="h-4 w-4 text-[var(--neu-accent)]" />
              Equipo Administrativo y Junta ({equipo.length})
            </CardTitle>
            <CardDescription>
              Designa Administradores con control total o miembros de la Junta de Condominio para supervisión
            </CardDescription>
          </div>
          {isAdmin && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setCreatedResult(null);
                setOpenAdd(true);
              }}
            >
              <UserPlus className="h-4 w-4" />
              Designar Administrador / Junta
            </Button>
          )}
        </CardHeader>

        <CardContent className="space-y-4">
          {feedback && (
            <div
              role={feedback.type === "error" ? "alert" : "status"}
              className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
                feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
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

          {loading ? (
            <p className="py-6 text-center text-sm text-[var(--neu-text-secondary)]">Cargando equipo...</p>
          ) : equipo.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              No hay miembros administrativos registrados.
            </div>
          ) : (
            <div className="space-y-3">
              {equipo.map((m) => (
                <div
                  key={m.id}
                  className="neu-pressed rounded-2xl p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-sm text-[var(--neu-text-primary)] truncate">
                        {m.nombre_completo}
                      </p>
                      <Badge variant={m.rol === "junta" ? "info" : "success"}>
                        <Shield className="mr-1 h-3 w-3" />
                        {ROL_LABELS[m.rol]}
                      </Badge>
                      {m.es_usuario_actual && (
                        <Badge variant="default" className="text-[10px]">
                          Tú
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)] truncate">{m.email}</p>
                  </div>

                  {isAdmin && !m.es_usuario_actual && m.rol !== "superadmin" && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Select
                        value={m.rol}
                        disabled={updatingId === m.id}
                        aria-label={`Cambiar rol de ${m.nombre_completo}`}
                        onChange={(e) => handleCambiarRol(m, e.target.value as "administrador" | "junta")}
                        className="w-44"
                      >
                        <option value="administrador">Administrador</option>
                        <option value="junta">Junta de Condominio</option>
                      </Select>
                      <button
                        type="button"
                        onClick={() => setRevoking(m)}
                        title="Revocar acceso administrativo"
                        aria-label={`Revocar acceso de ${m.nombre_completo}`}
                        className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={openAdd}
        onClose={() => setOpenAdd(false)}
        title="Designar Administrador o Junta"
        description="Si el correo ya tiene cuenta en CondoGest se le activa el rol al instante; si es nuevo se le crea con clave temporal y correo de bienvenida."
      >
        <div className="space-y-4">
          {createdResult && (
            <div className="neu-pressed rounded-2xl p-4 space-y-2 text-xs">
              <p className="font-semibold text-[var(--neu-accent)]">{createdResult.detail}</p>
              {createdResult.password_temporal ? (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span>
                    Clave temporal:{" "}
                    <strong className="font-mono text-sm text-[var(--neu-text-primary)]">
                      {createdResult.password_temporal}
                    </strong>
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => copyTempPass(createdResult.password_temporal!)}
                  >
                    {copiedPass ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copiedPass ? "Copiada" : "Copiar clave"}
                  </Button>
                </div>
              ) : (
                <p className="text-[var(--neu-text-secondary)]">
                  Este usuario ya tenía cuenta en CondoGest; mantiene su contraseña habitual.
                </p>
              )}
            </div>
          )}

          <form onSubmit={handleDesignar} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="eq-email">Correo electrónico *</Label>
                <Input
                  id="eq-email"
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="admin2@condominio.ve"
                />
              </div>
              <div>
                <Label htmlFor="eq-rol">Rol a asignar *</Label>
                <Select
                  id="eq-rol"
                  value={form.rol}
                  onChange={(e) => setForm({ ...form, rol: e.target.value as "administrador" | "junta" })}
                >
                  <option value="administrador">Administrador (Control total)</option>
                  <option value="junta">Junta de Condominio (Supervisión)</option>
                </Select>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label htmlFor="eq-nom">Nombre completo</Label>
                <Input
                  id="eq-nom"
                  value={form.nombre_completo}
                  onChange={(e) => setForm({ ...form, nombre_completo: e.target.value })}
                  placeholder="Ej. Laura Martínez"
                />
              </div>
              <div>
                <Label htmlFor="eq-tel">Teléfono (opcional)</Label>
                <Input
                  id="eq-tel"
                  value={form.telefono}
                  onChange={(e) => setForm({ ...form, telefono: e.target.value })}
                  placeholder="Ej. +58 412 5550101"
                />
              </div>
            </div>

            <div>
              <Label htmlFor="eq-pass">Contraseña inicial (opcional, solo para cuentas nuevas)</Label>
              <Input
                id="eq-pass"
                type="text"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="Déjalo vacío para generar una clave segura automática"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpenAdd(false)}>
                Cerrar
              </Button>
              <Button type="submit" variant="primary" disabled={saving}>
                {saving ? "Guardando..." : "Designar Miembro"}
              </Button>
            </div>
          </form>
        </div>
      </Dialog>

      <ConfirmDialog
        open={Boolean(revoking)}
        onClose={() => setRevoking(null)}
        onConfirm={handleConfirmRevocar}
        title="Revocar Acceso Administrativo"
        description={`¿Deseas retirar el rol de ${revoking ? ROL_LABELS[revoking.rol] : ""} a ${revoking?.nombre_completo ?? ""}? Si posee una vivienda en el condominio conservará su acceso como residente.`}
        confirmLabel="Revocar Rol"
        variant="destructive"
        loading={revokingLoading}
      />
    </>
  );
}
