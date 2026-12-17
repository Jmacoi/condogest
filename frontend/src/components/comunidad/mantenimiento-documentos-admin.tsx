"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  Wrench,
} from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney } from "@/lib/format";
import type {
  CategoriaDocumento,
  DocumentoCondominio,
  EstadoTicket,
  PrioridadTicket,
  Proveedor,
  TicketMantenimiento,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

const ESTADO_LABELS: Record<EstadoTicket, string> = {
  abierto: "Abierto",
  en_proceso: "En proceso",
  resuelto: "Resuelto",
  cerrado: "Cerrado",
};

const PRIORIDAD_VARIANT: Record<PrioridadTicket, "default" | "info" | "warning" | "danger"> = {
  baja: "default",
  media: "info",
  alta: "warning",
  urgente: "danger",
};

export function MantenimientoAdminTab() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [tickets, setTickets] = useState<TicketMantenimiento[]>([]);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterEstado, setFilterEstado] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [editing, setEditing] = useState<TicketMantenimiento | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    estado: "en_proceso" as EstadoTicket,
    prioridad: "media" as PrioridadTicket,
    costo_estimado_base: "",
    proveedor: "",
    respuesta_admin: "",
  });

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const q = filterEstado ? `?estado=${filterEstado}` : "";
        const [tRes, pRes] = await Promise.all([
          api.get<TicketMantenimiento[]>(`/tickets/${q}`, { signal }),
          api.get<Proveedor[]>("/proveedores/", { signal }).catch(() => ({ data: [] as Proveedor[] })),
        ]);
        if (signal?.aborted) return;
        setTickets(tRes.data);
        setProveedores(pRes.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los tickets.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId, filterEstado]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [loadAll]);

  function openEdit(t: TicketMantenimiento) {
    setEditing(t);
    setForm({
      estado: t.estado,
      prioridad: t.prioridad,
      costo_estimado_base: t.costo_estimado_base ?? "",
      proveedor: t.proveedor ?? "",
      respuesta_admin: t.respuesta_admin ?? "",
    });
  }

  async function handleUpdate(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    setFeedback(null);
    try {
      await api.patch(`/tickets/${editing.id}/`, {
        estado: form.estado,
        prioridad: form.prioridad,
        costo_estimado_base: form.costo_estimado_base || null,
        proveedor: form.proveedor || null,
        respuesta_admin: form.respuesta_admin.trim(),
      });
      setEditing(null);
      setFeedback({ type: "success", text: "Ticket de mantenimiento actualizado." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar el ticket.") });
    } finally {
      setSaving(false);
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
              <Wrench className="h-4 w-4 text-[var(--neu-accent)]" />
              Tickets de Averías y Mantenimiento ({tickets.length})
            </CardTitle>
            <CardDescription>Reportes con foto enviados por vecinos para seguimiento técnico</CardDescription>
          </div>
          <Select
            value={filterEstado}
            onChange={(e) => setFilterEstado(e.target.value)}
            aria-label="Filtrar tickets por estado"
            className="w-full sm:w-44"
          >
            <option value="">Todos los estados</option>
            <option value="abierto">Abiertos</option>
            <option value="en_proceso">En proceso</option>
            <option value="resuelto">Resueltos</option>
            <option value="cerrado">Cerrados</option>
          </Select>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando tickets...</p>
          ) : tickets.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
              No hay tickets de mantenimiento registrados.
            </div>
          ) : (
            <div className="space-y-3">
              {tickets.map((t) => (
                <div key={t.id} className="neu-pressed rounded-2xl p-4 space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-semibold text-[var(--neu-text-primary)]">{t.titulo}</p>
                        <Badge variant={PRIORIDAD_VARIANT[t.prioridad]} className="text-[10px] uppercase">
                          {t.prioridad}
                        </Badge>
                        <Badge variant={t.estado === "resuelto" || t.estado === "cerrado" ? "success" : "warning"}>
                          {ESTADO_LABELS[t.estado]}
                        </Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-[var(--neu-text-secondary)]">
                        Reportado por {t.reportado_por_nombre}
                        {t.inmueble_label ? ` • ${t.inmueble_label}` : ""}
                        {t.ubicacion ? ` • ${t.ubicacion}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {t.foto_url && (
                        <a
                          href={t.foto_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="neu-button min-h-9 px-3 py-1.5 text-xs font-semibold text-[var(--neu-accent)]"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          Ver foto
                        </a>
                      )}
                      <Button size="sm" variant="primary" onClick={() => openEdit(t)}>
                        Gestionar
                      </Button>
                    </div>
                  </div>
                  <p className="text-sm text-[var(--neu-text-primary)]">{t.descripcion}</p>
                  {(t.costo_estimado_base || t.proveedor_nombre || t.respuesta_admin) && (
                    <div className="text-xs text-[var(--neu-text-secondary)] space-y-1 pt-1">
                      {t.proveedor_nombre && <p>Proveedor asignado: <strong>{t.proveedor_nombre}</strong></p>}
                      {t.costo_estimado_base && (
                        <p>Costo estimado: <strong>{formatMoney(t.costo_estimado_base, base)}</strong></p>
                      )}
                      {t.respuesta_admin && <p className="text-[var(--neu-accent)]">Nota admin: {t.respuesta_admin}</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={editing ? `Gestionar: ${editing.titulo}` : "Gestionar Ticket"}
        description="Actualiza estado, prioridad, proveedor asignado o costo estimado."
      >
        <form onSubmit={handleUpdate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="tk-est">Estado</Label>
              <Select
                id="tk-est"
                value={form.estado}
                onChange={(e) => setForm({ ...form, estado: e.target.value as EstadoTicket })}
              >
                <option value="abierto">Abierto</option>
                <option value="en_proceso">En proceso</option>
                <option value="resuelto">Resuelto</option>
                <option value="cerrado">Cerrado</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="tk-prio">Prioridad</Label>
              <Select
                id="tk-prio"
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="tk-costo">Costo estimado ({base})</Label>
              <Input
                id="tk-costo"
                type="number"
                step="0.01"
                min="0"
                value={form.costo_estimado_base}
                onChange={(e) => setForm({ ...form, costo_estimado_base: e.target.value })}
                placeholder="0.00"
              />
            </div>
            <div>
              <Label htmlFor="tk-prov">Proveedor asignado</Label>
              <Select
                id="tk-prov"
                value={form.proveedor}
                onChange={(e) => setForm({ ...form, proveedor: e.target.value })}
              >
                <option value="">Sin proveedor asignado</option>
                {proveedores.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="tk-resp">Respuesta / seguimiento para el vecino</Label>
            <Textarea
              id="tk-resp"
              value={form.respuesta_admin}
              onChange={(e) => setForm({ ...form, respuesta_admin: e.target.value })}
              placeholder="Ej. El técnico revisará el ascensor mañana a las 9:00 AM..."
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditing(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Guardando..." : "Guardar Seguimiento"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}

export function DocumentosAdminTab() {
  const { activeMembresia } = useAuth();
  const condoId = activeMembresia?.condominio.id;
  const canWrite = activeMembresia?.rol === "administrador" || activeMembresia?.rol === "superadmin";

  const [docs, setDocs] = useState<DocumentoCondominio[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [form, setForm] = useState({
    titulo: "",
    categoria: "acta_asamblea" as CategoriaDocumento,
    descripcion: "",
  });
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const loadDocs = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      setLoading(true);
      try {
        const res = await api.get<DocumentoCondominio[]>("/documentos/", { signal });
        if (!signal?.aborted) setDocs(res.data);
      } catch (err) {
        if (axios.isCancel(err) || signal?.aborted) return;
        setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los documentos.") });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [condoId]
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadDocs(controller.signal);
    return () => controller.abort();
  }, [loadDocs]);

  async function handlePublish(e: React.FormEvent) {
    e.preventDefault();
    if (!archivo) {
      setFeedback({ type: "error", text: "Selecciona un archivo PDF o imagen para publicar." });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append("titulo", form.titulo.trim());
      fd.append("categoria", form.categoria);
      fd.append("descripcion", form.descripcion.trim());
      fd.append("archivo", archivo);
      await api.post("/documentos/", fd);
      setOpen(false);
      setArchivo(null);
      setForm({ titulo: "", categoria: "acta_asamblea", descripcion: "" });
      setFeedback({ type: "success", text: "Documento publicado en la Cartelera Oficial." });
      await loadDocs();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo publicar el documento.") });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    setFeedback(null);
    try {
      await api.delete(`/documentos/${id}/`);
      setFeedback({ type: "success", text: "Documento eliminado." });
      await loadDocs();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo eliminar el documento.") });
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
              <FileText className="h-4 w-4 text-[var(--neu-accent)]" />
              Cartelera de Documentos Oficiales ({docs.length})
            </CardTitle>
            <CardDescription>Actas de asamblea, reglamentos, presupuestos y comunicados visibles para vecinos</CardDescription>
          </div>
          {canWrite && (
            <Button variant="primary" size="sm" onClick={() => setOpen(true)}>
              <Plus className="h-4 w-4" />
              Publicar Documento
            </Button>
          )}
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="py-10 text-center text-sm text-[var(--neu-text-secondary)]">Cargando documentos...</p>
          ) : docs.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-10 text-center text-sm text-[var(--neu-text-secondary)]">
              Aún no hay documentos publicados en la cartelera.
            </div>
          ) : (
            <div className="space-y-3">
              {docs.map((d) => (
                <div
                  key={d.id}
                  className="neu-pressed rounded-2xl p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-[var(--neu-text-primary)]">{d.titulo}</p>
                      <Badge variant="info" className="text-[10px]">
                        {d.categoria_label}
                      </Badge>
                    </div>
                    {d.descripcion && (
                      <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">{d.descripcion}</p>
                    )}
                    <p className="mt-1 text-[11px] text-[var(--neu-text-secondary)]">
                      Publicado por {d.publicado_por_nombre} • {d.creado_en.slice(0, 10)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <a
                      href={d.archivo_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="neu-button min-h-10 px-3.5 py-1.5 text-xs font-semibold text-[var(--neu-accent)]"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Abrir / Descargar
                    </a>
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => handleDelete(d.id)}
                        title="Eliminar documento"
                        aria-label={`Eliminar ${d.titulo}`}
                        className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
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
        title="Publicar Documento Oficial"
        description="Los residentes de este condominio podrán consultarlo y descargarlo desde su portal."
      >
        <form onSubmit={handlePublish} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="doc-tit">Título *</Label>
              <Input
                id="doc-tit"
                required
                maxLength={160}
                value={form.titulo}
                onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                placeholder="Ej. Acta Asamblea Ordinaria Dic 2026"
              />
            </div>
            <div>
              <Label htmlFor="doc-cat">Categoría</Label>
              <Select
                id="doc-cat"
                value={form.categoria}
                onChange={(e) => setForm({ ...form, categoria: e.target.value as CategoriaDocumento })}
              >
                <option value="acta_asamblea">Acta de Asamblea</option>
                <option value="reglamento">Reglamento</option>
                <option value="presupuesto">Presupuesto</option>
                <option value="comunicado">Comunicado Oficial</option>
                <option value="otro">Otro Documento</option>
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="doc-desc">Descripción (opcional)</Label>
            <Textarea
              id="doc-desc"
              value={form.descripcion}
              onChange={(e) => setForm({ ...form, descripcion: e.target.value })}
              placeholder="Resumen breve del documento..."
            />
          </div>
          <div>
            <Label htmlFor="doc-file" className="flex items-center gap-1.5">
              <Upload className="h-3.5 w-3.5" />
              Archivo (PDF o imagen, máx. 10 MB) *
            </Label>
            <Input
              id="doc-file"
              type="file"
              required
              accept=".pdf,.jpg,.jpeg,.png,.webp"
              onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Publicando..." : "Publicar Documento"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
