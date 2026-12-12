"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  MessageSquareReply,
  MessageSquareText,
} from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { CategoriaSugerencia, EstadoSugerencia, Sugerencia } from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Label, Select, Textarea } from "@/components/ui/input";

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

function estadoVariant(estado: EstadoSugerencia): "warning" | "info" | "success" | "default" {
  if (estado === "abierta") return "warning";
  if (estado === "en_revision") return "info";
  if (estado === "respondida") return "success";
  return "default";
}

export default function ComunidadPage() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;

  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [filtroEstado, setFiltroEstado] = useState<"" | EstadoSugerencia>("");
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [selected, setSelected] = useState<Sugerencia | null>(null);
  const [respEstado, setRespEstado] = useState<EstadoSugerencia>("respondida");
  const [respTexto, setRespTexto] = useState("");
  const [saving, setSaving] = useState(false);

  const loadSugerencias = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const qs = filtroEstado ? `?estado=${filtroEstado}` : "";
      const res = await api.get<Sugerencia[]>(`/sugerencias/${qs}`);
      setSugerencias(res.data);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo cargar el buzón.") });
    } finally {
      setLoading(false);
    }
  }, [condoId, filtroEstado]);

  useEffect(() => {
    void loadSugerencias();
  }, [loadSugerencias]);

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
      await loadSugerencias();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo guardar la respuesta.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Comunidad y Buzón de Sugerencias
          </h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Atiende sugerencias, quejas y reportes de mantenimiento enviados por los vecinos
          </p>
        </div>

        <div className="neu-pressed flex flex-wrap gap-1.5 rounded-2xl p-1.5">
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
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                filtroEstado === key
                  ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                  : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success" ? "text-[var(--neu-accent)]" : "text-[var(--neu-danger)]"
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

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <MessageSquareText className="h-5 w-5 text-[var(--neu-accent)]" />
            Buzón del Condominio ({sugerencias.length})
          </CardTitle>
          <CardDescription>
            Al responder un mensaje, el residente recibe una notificación automática en su correo
          </CardDescription>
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
    </div>
  );
}
