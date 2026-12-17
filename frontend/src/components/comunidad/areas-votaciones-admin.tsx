"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarCheck2,
  CheckCircle2,
  Lock,
  Plus,
  Vote,
  XCircle,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney } from "@/lib/format";
import type { AreaComun, ReservaAreaComun, VotacionCondominio } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

export function AreasReservasAdminTab() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";
  const canWrite = activeMembresia?.rol === "administrador" || activeMembresia?.rol === "superadmin";

  const [areas, setAreas] = useState<AreaComun[]>([]);
  const [reservas, setReservas] = useState<ReservaAreaComun[]>([]);
  const [loading, setLoading] = useState(true);
  const [openArea, setOpenArea] = useState(false);
  const [savingArea, setSavingArea] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [areaForm, setAreaForm] = useState({
    nombre: "",
    descripcion: "",
    capacidad: "30",
    requiere_solvencia: true,
    costo_reserva_base: "0.00",
    horario_inicio: "08:00",
    horario_fin: "22:00",
  });

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const [aRes, rRes] = await Promise.all([
          api.get<AreaComun[]>("/areas-comunes/", { signal }),
          api.get<ReservaAreaComun[]>("/reservas/", { signal }),
        ]);
        if (signal?.aborted) return;
        setAreas(aRes.data);
        setReservas(rRes.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar las áreas comunes.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  async function handleCreateArea(e: React.FormEvent) {
    e.preventDefault();
    setSavingArea(true);
    setFeedback(null);
    try {
      await api.post("/areas-comunes/", {
        nombre: areaForm.nombre.trim(),
        descripcion: areaForm.descripcion.trim(),
        capacidad: Number(areaForm.capacidad),
        requiere_solvencia: areaForm.requiere_solvencia,
        costo_reserva_base: areaForm.costo_reserva_base || "0.00",
        horario_inicio: areaForm.horario_inicio,
        horario_fin: areaForm.horario_fin,
      });
      setOpenArea(false);
      setAreaForm({
        nombre: "",
        descripcion: "",
        capacidad: "30",
        requiere_solvencia: true,
        costo_reserva_base: "0.00",
        horario_inicio: "08:00",
        horario_fin: "22:00",
      });
      setFeedback({ type: "success", text: "Área común registrada correctamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear el área común.") });
    } finally {
      setSavingArea(false);
    }
  }

  async function handleResolver(id: string, accion: "aprobar" | "rechazar") {
    setResolvingId(id);
    setFeedback(null);
    try {
      await api.post(`/reservas/${id}/resolver/`, { accion });
      setFeedback({
        type: "success",
        text: accion === "aprobar" ? "Reserva aprobada." : "Reserva rechazada.",
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar la reserva.") });
    } finally {
      setResolvingId(null);
    }
  }

  return (
    <div className="space-y-5">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
          }`}
        >
          {feedback.type === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <CalendarCheck2 className="h-4 w-4 text-[var(--neu-accent)]" />
              Áreas Comunes ({areas.length})
            </CardTitle>
            <CardDescription>Salón de fiestas, piscina, parrillera y espacios reservables</CardDescription>
          </div>
          {canWrite && (
            <Button size="sm" variant="primary" onClick={() => setOpenArea(true)}>
              <Plus className="h-4 w-4" />
              Nueva Área Común
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-6 text-center text-sm text-[var(--neu-text-secondary)]">Cargando áreas...</p>
          ) : areas.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no hay áreas comunes configuradas.
            </div>
          ) : (
            <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
              {areas.map((a) => (
                <div key={a.id} className="neu-pressed rounded-2xl p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-semibold text-[var(--neu-text-primary)]">{a.nombre}</p>
                    <Badge variant={a.requiere_solvencia ? "warning" : "info"} className="text-[11px]">
                      {a.requiere_solvencia ? "Exige solvencia" : "Libre"}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--neu-text-secondary)]">
                    Capacidad: {a.capacidad} personas • {a.horario_inicio.slice(0, 5)} – {a.horario_fin.slice(0, 5)}
                  </p>
                  <p className="text-xs font-semibold text-[var(--neu-accent)]">
                    Costo: {Number(a.costo_reserva_base) > 0 ? formatMoney(a.costo_reserva_base, base) : "Gratuita"}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Solicitudes de Reserva ({reservas.length})</CardTitle>
          <CardDescription>Aprobación y control anti-solapamiento de horarios</CardDescription>
        </CardHeader>
        <CardContent>
          {reservas.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              No hay solicitudes de reserva registradas.
            </div>
          ) : (
            <div className="space-y-3">
              {reservas.map((r) => (
                <div
                  key={r.id}
                  className="neu-pressed rounded-2xl p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-[var(--neu-text-primary)]">
                        {r.area_nombre} • {r.inmueble_label}
                      </p>
                      <Badge
                        variant={
                          r.estado === "aprobada"
                            ? "success"
                            : r.estado === "pendiente"
                              ? "warning"
                              : "default"
                        }
                      >
                        {r.estado}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">
                      {r.fecha} ({r.hora_inicio.slice(0, 5)} – {r.hora_fin.slice(0, 5)}) • {r.usuario_nombre}
                    </p>
                    {r.nota && <p className="mt-1 text-xs text-[var(--neu-text-primary)]">{r.nota}</p>}
                  </div>
                  {r.estado === "pendiente" && (
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={resolvingId === r.id}
                        onClick={() => handleResolver(r.id, "aprobar")}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Aprobar
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={resolvingId === r.id}
                        onClick={() => handleResolver(r.id, "rechazar")}
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Rechazar
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={openArea}
        onClose={() => setOpenArea(false)}
        title="Registrar Área Común"
        description="Define horario, capacidad y si se exige solvencia para reservar."
      >
        <form onSubmit={handleCreateArea} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ar-nom">Nombre *</Label>
              <Input
                id="ar-nom"
                required
                value={areaForm.nombre}
                onChange={(e) => setAreaForm({ ...areaForm, nombre: e.target.value })}
                placeholder="Ej. Salón de Fiestas"
              />
            </div>
            <div>
              <Label htmlFor="ar-cap">Capacidad (personas)</Label>
              <Input
                id="ar-cap"
                type="number"
                min="1"
                required
                value={areaForm.capacidad}
                onChange={(e) => setAreaForm({ ...areaForm, capacidad: e.target.value })}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="ar-ini">Abre</Label>
              <Input
                id="ar-ini"
                type="time"
                required
                value={areaForm.horario_inicio}
                onChange={(e) => setAreaForm({ ...areaForm, horario_inicio: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ar-fin">Cierra</Label>
              <Input
                id="ar-fin"
                type="time"
                required
                value={areaForm.horario_fin}
                onChange={(e) => setAreaForm({ ...areaForm, horario_fin: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="ar-cos">Costo ({base})</Label>
              <Input
                id="ar-cos"
                type="number"
                step="0.01"
                min="0"
                value={areaForm.costo_reserva_base}
                onChange={(e) => setAreaForm({ ...areaForm, costo_reserva_base: e.target.value })}
              />
            </div>
          </div>
          <label className="neu-pressed flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-medium text-[var(--neu-text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={areaForm.requiere_solvencia}
              onChange={(e) => setAreaForm({ ...areaForm, requiere_solvencia: e.target.checked })}
              className="h-4 w-4 accent-[var(--neu-accent)] cursor-pointer"
            />
            <span>Exigir que el inmueble esté Solvente (deuda 0,00) para reservar</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpenArea(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingArea}>
              {savingArea ? "Guardando..." : "Crear Área"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function VotacionesAdminTab() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;

  const [votaciones, setVotaciones] = useState<VotacionCondominio[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const defaultClose = new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 16);
  const [form, setForm] = useState({
    titulo: "",
    descripcion: "",
    modo_conteo: "por_alicuota" as "por_unidad" | "por_alicuota",
    opciones_texto: "Aprobar propuesta\nRechazar propuesta\nAbstención",
    fecha_cierre: defaultClose,
  });

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const res = await api.get<VotacionCondominio[]>("/votaciones/", { signal });
        if (!signal?.aborted) setVotaciones(res.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar las votaciones.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    const opciones = form.opciones_texto
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await api.post("/votaciones/", {
        titulo: form.titulo.trim(),
        descripcion: form.descripcion.trim(),
        modo_conteo: form.modo_conteo,
        opciones,
        fecha_cierre: new Date(form.fecha_cierre).toISOString(),
      });
      setOpen(false);
      setForm({
        titulo: "",
        descripcion: "",
        modo_conteo: "por_alicuota",
        opciones_texto: "Aprobar propuesta\nRechazar propuesta\nAbstención",
        fecha_cierre: defaultClose,
      });
      setFeedback({ type: "success", text: "Votación creada y publicada para los residentes." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear la votación.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleCerrar(id: string) {
    setFeedback(null);
    try {
      await api.patch(`/votaciones/${id}/`, { estado: "cerrada" });
      setFeedback({ type: "success", text: "Votación cerrada definitivamente." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cerrar la votación.") });
    }
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
          }`}
        >
          {feedback.type === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Vote className="h-4 w-4 text-[var(--neu-accent)]" />
              Votaciones y Encuestas ({votaciones.length})
            </CardTitle>
            <CardDescription>Decisiones transparentes por unidad o ponderadas por alícuota (%)</CardDescription>
          </div>
          <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Nueva Votación
          </Button>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-8 text-center text-sm text-[var(--neu-text-secondary)]">Cargando votaciones...</p>
          ) : votaciones.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no hay votaciones creadas.
            </div>
          ) : (
            <div className="space-y-4">
              {votaciones.map((v) => (
                <div key={v.id} className="neu-pressed rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-[var(--neu-text-primary)]">{v.titulo}</p>
                        <Badge variant={v.abierta_vigente ? "success" : "default"}>
                          {v.abierta_vigente ? "Abierta" : "Cerrada"}
                        </Badge>
                        <Badge variant="info" className="text-[11px]">
                          {v.modo_conteo === "por_alicuota" ? "Por alícuota %" : "Por unidad"}
                        </Badge>
                      </div>
                      {v.descripcion && (
                        <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">{v.descripcion}</p>
                      )}
                      <p className="mt-1 text-[11px] text-[var(--neu-text-secondary)]">
                        Total votos: <strong>{v.resultados.total_votos}</strong> • Cierre:{" "}
                        {new Date(v.fecha_cierre).toLocaleString("es-VE", { dateStyle: "short", timeStyle: "short" })}
                      </p>
                    </div>
                    {v.estado === "abierta" && (
                      <Button size="sm" variant="outline" onClick={() => handleCerrar(v.id)}>
                        <Lock className="h-3.5 w-3.5" />
                        Cerrar Votación
                      </Button>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    {v.resultados.resultados.map((r) => (
                      <div key={r.opcion} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-[var(--neu-text-primary)]">{r.opcion}</span>
                          <span className="tabular-nums text-[var(--neu-text-secondary)]">
                            {r.votos} voto(s) • <strong className="text-[var(--neu-accent)]">{r.porcentaje}%</strong>
                          </span>
                        </div>
                        <div className="neu-pressed h-3 w-full overflow-hidden rounded-full p-0.5">
                          <div
                            className="h-full rounded-full bg-[var(--neu-accent)] transition-all duration-300"
                            style={{ width: `${Math.min(100, Number(r.porcentaje))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Crear Votación en Línea"
        description="Un inmueble solo puede votar una vez. El peso de alícuota se congela al emitir el voto."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <Label htmlFor="vt-tit">Título / Pregunta *</Label>
            <Input
              id="vt-tit"
              required
              maxLength={160}
              value={form.titulo}
              onChange={(e) => setForm({ ...form, titulo: e.target.value })}
              placeholder="Ej. Aprobación presupuesto pintura de fachada"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="vt-modo">Modo de conteo</Label>
              <Select
                id="vt-modo"
                value={form.modo_conteo}
                onChange={(e) => setForm({ ...form, modo_conteo: e.target.value as "por_unidad" | "por_alicuota" })}
              >
                <option value="por_alicuota">Ponderado por alícuota (%)</option>
                <option value="por_unidad">Por unidad (1 inmueble = 1 voto)</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="vt-cierre">Fecha y hora de cierre *</Label>
              <Input
                id="vt-cierre"
                type="datetime-local"
                required
                value={form.fecha_cierre}
                onChange={(e) => setForm({ ...form, fecha_cierre: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="vt-desc">Descripción (opcional)</Label>
            <Textarea
              id="vt-desc"
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              placeholder="Detalles o contexto para los vecinos..."
            />
          </div>
          <div>
            <Label htmlFor="vt-opts">Opciones (una por línea, mínimo 2) *</Label>
            <Textarea
              id="vt-opts"
              required
              rows={4}
              value={form.opciones_texto}
              onChange={(e) => setForm({ ...form, opciones_texto: e.target.value })}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Publicando..." : "Publicar Votación"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
