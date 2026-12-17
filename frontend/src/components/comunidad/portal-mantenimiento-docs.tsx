"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Plus,
  Upload,
  Wrench,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import type {
  DocumentoCondominio,
  PrioridadTicket,
  ResidenteInmuebleResumen,
  TicketMantenimiento,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

interface Props {
  condoId: string;
  inmuebles: ResidenteInmuebleResumen[];
}

export function PortalMantenimientoDocs({ condoId, inmuebles }: Props) {
  const [tickets, setTickets] = useState<TicketMantenimiento[]>([]);
  const [docs, setDocs] = useState<DocumentoCondominio[]>([]);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [foto, setFoto] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [form, setForm] = useState({
    inmueble: "",
    titulo: "",
    ubicacion: "",
    prioridad: "media" as PrioridadTicket,
    descripcion: "",
  });

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      try {
        const [tRes, dRes] = await Promise.all([
          api.get<TicketMantenimiento[]>("/tickets/", { signal }).catch(() => ({ data: [] as TicketMantenimiento[] })),
          api.get<DocumentoCondominio[]>("/documentos/", { signal }).catch(() => ({ data: [] as DocumentoCondominio[] })),
        ]);
        if (signal?.aborted) return;
        setTickets(tRes.data);
        setDocs(dRes.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
      }
    },
    [condoId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  async function handleSubmitTicket(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      if (form.inmueble) fd.append("inmueble", form.inmueble);
      fd.append("titulo", form.titulo.trim());
      fd.append("ubicacion", form.ubicacion.trim());
      fd.append("prioridad", form.prioridad);
      fd.append("descripcion", form.descripcion.trim());
      if (foto) fd.append("foto", foto);

      await api.post("/tickets/", fd);
      setOpen(false);
      setFoto(null);
      setForm({ inmueble: "", titulo: "", ubicacion: "", prioridad: "media", descripcion: "" });
      setFeedback({ type: "success", text: "Avería reportada a la administración. Puedes ver su estado aquí." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo enviar el reporte de avería.") });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Reportar Avería y Mis Tickets */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Wrench className="h-4 w-4 text-[var(--neu-accent)]" />
              Mantenimiento y Averías ({tickets.length})
            </CardTitle>
            <CardDescription>Reporta fallas del edificio con foto y sigue su estado en vivo</CardDescription>
          </div>
          <Button size="sm" variant="primary" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            Reportar Avería
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          {feedback && (
            <div
              role={feedback.type === "error" ? "alert" : "status"}
              className={`neu-pressed flex items-center gap-2 rounded-2xl px-3.5 py-2.5 text-xs font-medium ${
                feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
              }`}
            >
              {feedback.type === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
              <span>{feedback.text}</span>
            </div>
          )}

          {tickets.length === 0 ? (
            <p className="text-xs text-[var(--neu-text-secondary)]">
              No tienes reportes de averías registrados.
            </p>
          ) : (
            <div className="space-y-2.5">
              {tickets.slice(0, 6).map((t) => (
                <div key={t.id} className="neu-pressed rounded-2xl p-3.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{t.titulo}</p>
                    <Badge variant={t.estado === "resuelto" || t.estado === "cerrado" ? "success" : "warning"}>
                      {t.estado.replace("_", " ")}
                    </Badge>
                  </div>
                  <p className="text-xs text-[var(--neu-text-secondary)]">{t.descripcion}</p>
                  {t.respuesta_admin && (
                    <p className="text-xs font-medium text-[var(--neu-accent)]">
                      Administración: {t.respuesta_admin}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cartelera de Documentos Oficiales */}
      {docs.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-[var(--neu-accent)]" />
              Cartelera de Documentos Oficiales ({docs.length})
            </CardTitle>
            <CardDescription>Actas de asamblea, reglamentos y comunicados del condominio</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {docs.map((d) => (
              <div
                key={d.id}
                className="neu-pressed rounded-2xl p-3.5 flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{d.titulo}</p>
                    <Badge variant="info" className="text-[11px]">
                      {d.categoria_label}
                    </Badge>
                  </div>
                  {d.descripcion && (
                    <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">{d.descripcion}</p>
                  )}
                </div>
                <a
                  href={d.archivo_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="neu-button min-h-10 px-3.5 py-1.5 text-xs font-semibold text-[var(--neu-accent)] shrink-0"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Ver documento
                </a>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title="Reportar Avería / Mantenimiento"
        description="Describe la falla y adjunta una foto si es posible."
      >
        <form onSubmit={handleSubmitTicket} className="space-y-4">
          <div>
            <Label htmlFor="ptk-tit">Título de la avería *</Label>
            <Input
              id="ptk-tit"
              required
              maxLength={150}
              value={form.titulo}
              onChange={(e) => setForm({ ...form, titulo: e.target.value })}
              placeholder="Ej. Bombillo fundido en pasillo Piso 3"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ptk-ubic">Ubicación</Label>
              <Input
                id="ptk-ubic"
                maxLength={120}
                value={form.ubicacion}
                onChange={(e) => setForm({ ...form, ubicacion: e.target.value })}
                placeholder="Ej. Estacionamiento / Torre A"
              />
            </div>
            <div>
              <Label htmlFor="ptk-prio">Prioridad</Label>
              <Select
                id="ptk-prio"
                value={form.prioridad}
                onChange={(e) => setForm({ ...form, prioridad: e.target.value as PrioridadTicket })}
              >
                <option value="baja">Baja</option>
                <option value="media">Media</option>
                <option value="alta">Alta</option>
                <option value="urgente">Urgente</option>
              </Select>
            </div>
          </div>
          {inmuebles.length > 0 && (
            <div>
              <Label htmlFor="ptk-inm">Inmueble relacionado (opcional)</Label>
              <Select
                id="ptk-inm"
                value={form.inmueble}
                onChange={(e) => setForm({ ...form, inmueble: e.target.value })}
              >
                <option value="">Área común / general</option>
                {inmuebles.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </Select>
            </div>
          )}
          <div>
            <Label htmlFor="ptk-desc">Descripción *</Label>
            <Textarea
              id="ptk-desc"
              required
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              placeholder="Detalla lo ocurrido..."
            />
          </div>
          <div>
            <Label htmlFor="ptk-foto" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Foto de la avería (opcional, máx. 10 MB)
            </Label>
            <Input
              id="ptk-foto"
              type="file"
              accept="image/*"
              onChange={(e) => setFoto(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Enviando..." : "Enviar Reporte"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
