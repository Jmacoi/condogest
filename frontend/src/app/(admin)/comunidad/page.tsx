"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  MapPin,
  MessageSquareReply,
  MessageSquareText,
  Plus,
  Send,
  Users,
  Wrench,
  FileText,
  CalendarCheck2,
  Vote,
} from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { DocumentosAdminTab, MantenimientoAdminTab } from "@/components/comunidad/mantenimiento-documentos-admin";
import { AreasReservasAdminTab, VotacionesAdminTab } from "@/components/comunidad/areas-votaciones-admin";
import type {
  CategoriaSugerencia,
  EstadoReunion,
  EstadoSugerencia,
  ReunionCondominio,
  Sugerencia,
  TipoReunion,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

const CAT_LABELS: Record<CategoriaSugerencia, string> = {
  sugerencia: "Sugerencia",
  queja: "Queja / Reclamo",
  mantenimiento: "Mantenimiento",
  solicitud: "Solicitud",
};

const ESTADO_LABELS: Record<EstadoSugerencia, string> = {
  abierta: "Abierta",
  en_revision: "En revisión",
  respondida: "Respondida",
  cerrada: "Cerrada",
};

const TIPO_REUNION_LABELS: Record<TipoReunion, string> = {
  ordinaria: "Asamblea Ordinaria",
  extraordinaria: "Asamblea Extraordinaria",
  junta: "Reunión de Junta",
};

function estadoVariant(estado: EstadoSugerencia): "warning" | "info" | "success" | "default" {
  if (estado === "abierta") return "warning";
  if (estado === "en_revision") return "info";
  if (estado === "respondida") return "success";
  return "default";
}

function reunionVariant(estado: EstadoReunion): "info" | "success" | "danger" {
  if (estado === "programada") return "info";
  if (estado === "realizada") return "success";
  return "danger";
}

export default function ComunidadPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;

  const [activeTab, setActiveTab] = useState<
    "buzon" | "reuniones" | "mantenimiento" | "documentos" | "areas" | "votaciones"
  >("buzon");
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [reuniones, setReuniones] = useState<ReunionCondominio[]>([]);
  const [filtroEstado, setFiltroEstado] = useState<"" | EstadoSugerencia>("");
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal responder sugerencia
  const [selected, setSelected] = useState<Sugerencia | null>(null);
  const [respEstado, setRespEstado] = useState<EstadoSugerencia>("respondida");
  const [respTexto, setRespTexto] = useState("");
  const [saving, setSaving] = useState(false);

  // Modal nueva reunión
  const [reunionOpen, setReunionOpen] = useState(false);
  const [savingReunion, setSavingReunion] = useState(false);
  const [notifyingId, setNotifyingId] = useState<string | null>(null);
  const [reunionForm, setReunionForm] = useState({
    titulo: "",
    tipo: "ordinaria" as TipoReunion,
    fecha_hora: "",
    lugar_o_enlace: "",
    orden_del_dia: "",
    notificar_ahora: true,
  });

  const loadData = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const qs = filtroEstado ? `?estado=${filtroEstado}` : "";
      const [sRes, rRes] = await Promise.all([
        api.get<Sugerencia[]>(`/sugerencias/${qs}`),
        api.get<ReunionCondominio[]>("/reuniones/"),
      ]);
      setSugerencias(sRes.data);
      setReuniones(rRes.data);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar el módulo de comunidad.") });
    } finally {
      setLoading(false);
    }
  }, [condoId, filtroEstado]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function openResponder(sug: Sugerencia) {
    setSelected(sug);
    setRespEstado(sug.estado === "abierta" ? "respondida" : sug.estado);
    setRespTexto(sug.respuesta_admin || "");
  }

  async function handleResponder(e: React.FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.patch(`/sugerencias/${selected.id}/responder/`, {
        estado: respEstado,
        respuesta_admin: respTexto.trim(),
      });
      setSelected(null);
      setFeedback({ type: "success", text: "Respuesta registrada y notificada por correo al residente." });
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar la respuesta.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleCrearReunion(e: React.FormEvent) {
    e.preventDefault();
    setSavingReunion(true);
    setFeedback(null);
    try {
      const isoDate = new Date(reunionForm.fecha_hora).toISOString();
      await api.post("/reuniones/", {
        titulo: reunionForm.titulo.trim(),
        tipo: reunionForm.tipo,
        fecha_hora: isoDate,
        lugar_o_enlace: reunionForm.lugar_o_enlace.trim(),
        orden_del_dia: reunionForm.orden_del_dia.trim(),
        notificar_ahora: reunionForm.notificar_ahora,
      });
      setReunionOpen(false);
      setReunionForm({
        titulo: "",
        tipo: "ordinaria",
        fecha_hora: "",
        lugar_o_enlace: "",
        orden_del_dia: "",
        notificar_ahora: true,
      });
      setFeedback({
        type: "success",
        text: reunionForm.notificar_ahora
          ? "Reunión creada y convocatoria enviada por correo a los vecinos."
          : "Reunión programada correctamente.",
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear la reunión.") });
    } finally {
      setSavingReunion(false);
    }
  }

  async function handleNotificarReunion(id: string) {
    setNotifyingId(id);
    setFeedback(null);
    try {
      const res = await api.post<{ enviados: number; destinatarios: number }>(`/reuniones/${id}/notificar/`);
      setFeedback({
        type: "success",
        text: `Convocatoria enviada por correo a ${res.data.enviados} de ${res.data.destinatarios} miembro(s).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar la convocatoria.") });
    } finally {
      setNotifyingId(null);
    }
  }

  async function handleCambiarEstadoReunion(id: string, estado: EstadoReunion) {
    setFeedback(null);
    try {
      await api.patch(`/reuniones/${id}/`, { estado });
      setFeedback({ type: "success", text: `Estado de la reunión actualizado a "${estado}".` });
      await loadData();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar la reunión.") });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Comunidad, Buzón y Reuniones
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Atiende el buzón vecinal y convoca asambleas o reuniones con notificación automática por correo
          </p>
        </div>

        <div className="neu-pressed inline-flex flex-wrap gap-1 rounded-2xl p-1.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setActiveTab("buzon")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "buzon"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <MessageSquareText className="h-3.5 w-3.5" />
            Buzón ({sugerencias.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reuniones")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "reuniones"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Reuniones ({reuniones.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("mantenimiento")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "mantenimiento"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            Mantenimiento
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("documentos")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "documentos"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            Documentos
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("areas")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "areas"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <CalendarCheck2 className="h-3.5 w-3.5" />
            Áreas Comunes
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("votaciones")}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
              activeTab === "votaciones"
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            }`}
          >
            <Vote className="h-3.5 w-3.5" />
            Votaciones
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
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

      {activeTab === "buzon" ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <MessageSquareText className="h-5 w-5 text-[var(--neu-accent)]" />
                Buzón del Condominio ({sugerencias.length})
              </CardTitle>
              <CardDescription>
                Al responder un mensaje, el residente recibe una notificación automática en su correo
              </CardDescription>
            </div>
            <div className="neu-pressed flex flex-wrap gap-1 rounded-2xl p-1">
              {(
                [
                  ["", "Todas"],
                  ["abierta", "Abiertas"],
                  ["en_revision", "En revisión"],
                  ["respondida", "Respondidas"],
                  ["cerrada", "Cerradas"],
                ] as ["" | EstadoSugerencia, string][]
              ).map(([key, label]) => (
                <button
                  key={key || "todas"}
                  type="button"
                  onClick={() => setFiltroEstado(key)}
                  className={`rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                    filtroEstado === key
                      ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                      : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando sugerencias...</p>
            ) : sugerencias.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-12 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">No hay mensajes en esta categoría</p>
                <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                  Los vecinos pueden enviar sugerencias y reportes desde su Portal Residente.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {sugerencias.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-2xl bg-[var(--neu-bg)] p-4 shadow-[var(--neu-elevation-sm)] space-y-3"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="default">{CAT_LABELS[s.categoria]}</Badge>
                          <Badge variant={estadoVariant(s.estado)}>{ESTADO_LABELS[s.estado]}</Badge>
                          {s.inmueble_label && <Badge variant="info">{s.inmueble_label}</Badge>}
                        </div>
                        <h3 className="text-base font-bold text-[var(--neu-text-primary)]">{s.asunto}</h3>
                        <p className="text-xs text-[var(--neu-text-secondary)]">
                          De <strong className="text-[var(--neu-text-primary)]">{s.autor_nombre}</strong> ({s.autor_email}) •{" "}
                          {new Date(s.creado_en).toLocaleDateString("es-VE")}
                        </p>
                      </div>
                      <Button size="sm" variant="primary" className="shrink-0" onClick={() => openResponder(s)}>
                        <MessageSquareReply className="h-3.5 w-3.5" />
                        Responder
                      </Button>
                    </div>

                    <p className="text-sm text-[var(--neu-text-primary)] whitespace-pre-line">{s.descripcion}</p>

                    {s.respuesta_admin && (
                      <div className="neu-pressed rounded-2xl p-3.5 space-y-1">
                        <p className="text-xs font-semibold text-[var(--neu-accent)]">
                          Respuesta de administración{s.respondido_por_nombre ? ` (${s.respondido_por_nombre})` : ""}:
                        </p>
                        <p className="text-sm text-[var(--neu-text-primary)] whitespace-pre-line">{s.respuesta_admin}</p>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : activeTab === "reuniones" ? (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarDays className="h-5 w-5 text-[var(--neu-accent)]" />
                Reuniones y Asambleas ({reuniones.length})
              </CardTitle>
              <CardDescription>
                Crea convocatorias, envía notificaciones por correo y revisa confirmaciones de asistencia
              </CardDescription>
            </div>
            <Button variant="primary" onClick={() => setReunionOpen(true)}>
              <Plus className="h-4 w-4" />
              Nueva Reunión
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando reuniones...</p>
            ) : reuniones.length === 0 ? (
              <div className="neu-pressed rounded-2xl py-12 text-center">
                <p className="text-sm font-semibold text-[var(--neu-text-primary)]">No hay reuniones programadas</p>
                <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                  Crea tu primera convocatoria para notificar a todos los miembros del condominio.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {reuniones.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-2xl bg-[var(--neu-bg)] p-4 shadow-[var(--neu-elevation-sm)] space-y-3"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="default">{TIPO_REUNION_LABELS[r.tipo]}</Badge>
                          <Badge variant={reunionVariant(r.estado)}>{r.estado}</Badge>
                          <Badge variant="success">
                            <Users className="h-3 w-3" /> {r.total_asistira} asistirán
                          </Badge>
                          {r.total_no_asistira > 0 && (
                            <Badge variant="warning">{r.total_no_asistira} no asistirán</Badge>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-[var(--neu-text-primary)]">{r.titulo}</h3>
                        <p className="text-xs text-[var(--neu-text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                          <span className="inline-flex items-center gap-1">
                            <CalendarDays className="h-3.5 w-3.5" />
                            {new Date(r.fecha_hora).toLocaleString("es-VE", {
                              dateStyle: "medium",
                              timeStyle: "short",
                            })}
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <MapPin className="h-3.5 w-3.5" />
                            {r.lugar_o_enlace}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2 shrink-0">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={notifyingId === r.id}
                          onClick={() => handleNotificarReunion(r.id)}
                        >
                          <Send className="h-3.5 w-3.5" />
                          {notifyingId === r.id ? "Enviando..." : "Notificar Correo"}
                        </Button>
                        {r.estado === "programada" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCambiarEstadoReunion(r.id, "realizada")}
                          >
                            Marcar Realizada
                          </Button>
                        )}
                      </div>
                    </div>

                    {r.orden_del_dia && (
                      <div className="neu-pressed rounded-2xl p-3.5">
                        <p className="text-xs font-semibold text-[var(--neu-text-secondary)] mb-1">Orden del día</p>
                        <p className="text-sm text-[var(--neu-text-primary)] whitespace-pre-line">{r.orden_del_dia}</p>
                      </div>
                    )}

                    {r.notificada_en && (
                      <p className="text-[11px] text-[var(--neu-text-secondary)]">
                        Última convocatoria enviada:{" "}
                        {new Date(r.notificada_en).toLocaleString("es-VE", {
                          dateStyle: "short",
                          timeStyle: "short",
                        })}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : activeTab === "mantenimiento" ? (
        <MantenimientoAdminTab />
      ) : activeTab === "documentos" ? (
        <DocumentosAdminTab />
      ) : activeTab === "areas" ? (
        <AreasReservasAdminTab />
      ) : (
        <VotacionesAdminTab />
      )}

      {/* Modal Responder Sugerencia */}
      <Dialog
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title={`Responder: ${selected?.asunto ?? ""}`}
        description="Actualiza el estado y escribe una respuesta para notificar al residente por correo."
      >
        <form onSubmit={handleResponder} className="space-y-4">
          <div>
            <Label htmlFor="resp-estado">Estado</Label>
            <Select
              id="resp-estado"
              value={respEstado}
              onChange={(e) => setRespEstado(e.target.value as EstadoSugerencia)}
            >
              <option value="abierta">Abierta</option>
              <option value="en_revision">En revisión</option>
              <option value="respondida">Respondida</option>
              <option value="cerrada">Cerrada</option>
            </Select>
          </div>
          <div>
            <Label htmlFor="resp-texto">Respuesta de la administración</Label>
            <Textarea
              id="resp-texto"
              value={respTexto}
              onChange={(e) => setRespTexto(e.target.value)}
              placeholder="Escribe la respuesta o seguimiento para el vecino..."
            />
          </div>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setSelected(null)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Enviando..." : "Guardar y Notificar"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Nueva Reunión */}
      <Dialog
        open={reunionOpen}
        onClose={() => setReunionOpen(false)}
        title="Programar Reunión / Asamblea"
        description="Convoca a los miembros del condominio y notifica automáticamente por correo."
      >
        <form onSubmit={handleCrearReunion} className="space-y-4">
          <div>
            <Label htmlFor="reu-titulo">Título *</Label>
            <Input
              id="reu-titulo"
              required
              value={reunionForm.titulo}
              onChange={(e) => setReunionForm({ ...reunionForm, titulo: e.target.value })}
              placeholder="Ej. Asamblea Extraordinaria de Presupuesto"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="reu-tipo">Tipo</Label>
              <Select
                id="reu-tipo"
                value={reunionForm.tipo}
                onChange={(e) => setReunionForm({ ...reunionForm, tipo: e.target.value as TipoReunion })}
              >
                <option value="ordinaria">Asamblea Ordinaria</option>
                <option value="extraordinaria">Asamblea Extraordinaria</option>
                <option value="junta">Reunión de Junta</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="reu-fecha">Fecha y Hora *</Label>
              <Input
                id="reu-fecha"
                type="datetime-local"
                required
                value={reunionForm.fecha_hora}
                onChange={(e) => setReunionForm({ ...reunionForm, fecha_hora: e.target.value })}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="reu-lugar">Lugar o Enlace de Videollamada *</Label>
            <Input
              id="reu-lugar"
              required
              value={reunionForm.lugar_o_enlace}
              onChange={(e) => setReunionForm({ ...reunionForm, lugar_o_enlace: e.target.value })}
              placeholder="Ej. Salón de Fiestas PB o https://meet.google.com/..."
            />
          </div>
          <div>
            <Label htmlFor="reu-orden">Orden del Día</Label>
            <Textarea
              id="reu-orden"
              value={reunionForm.orden_del_dia}
              onChange={(e) => setReunionForm({ ...reunionForm, orden_del_dia: e.target.value })}
              placeholder="1. Lectura de estados financieros&#10;2. Reparaciones prioritarias"
            />
          </div>
          <label className="neu-pressed flex items-center gap-3 rounded-2xl px-3.5 py-3 text-sm font-medium text-[var(--neu-text-primary)] cursor-pointer">
            <input
              type="checkbox"
              checked={reunionForm.notificar_ahora}
              onChange={(e) => setReunionForm({ ...reunionForm, notificar_ahora: e.target.checked })}
              className="h-4 w-4 rounded accent-[var(--neu-accent)] cursor-pointer"
            />
            <span>Enviar convocatoria por correo electrónico al crear</span>
          </label>
          <div className="flex justify-end gap-2.5 pt-2">
            <Button type="button" variant="outline" onClick={() => setReunionOpen(false)} disabled={savingReunion}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingReunion}>
              {savingReunion ? "Creando..." : "Crear Convocatoria"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
