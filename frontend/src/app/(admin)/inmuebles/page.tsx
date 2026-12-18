"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Upload,
  Search,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Download,
  FolderTree,
  Pencil,
  Link2,
  Copy,
  Check,
  RefreshCw,
  UserPlus,
  UserCheck,
  X,
  Pause,
  Play,
  Trash2,
  MessageCircle,
} from "lucide-react";
import axios from "axios";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { buildWhatsAppCobranzaUrl, formatMoney, TIPO_GRUPO_LABELS, TIPO_UNIDAD_LABELS } from "@/lib/format";
import type {
  EstadoOcupacion,
  GrupoInmueble,
  Inmueble,
  SolicitudAccesoResidente,
  TasasSnapshot,
  TipoGrupoInmueble,
  TipoUnidad,
  UsuarioMe,
} from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Tabs } from "@/components/ui/tabs";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { EmptyState, TableSkeleton } from "@/components/ui/states";

export default function InmueblesPage() {
  const { activeMembresia, applyUser, refreshMe } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;
  const base = condo?.moneda_base ?? "USD";

  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [grupos, setGrupos] = useState<GrupoInmueble[]>([]);
  const [solicitudes, setSolicitudes] = useState<SolicitudAccesoResidente[]>([]);
  const [tasas, setTasas] = useState<TasasSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterGrupo, setFilterGrupo] = useState("");
  const [filterTipo, setFilterTipo] = useState("");
  const [activeTab, setActiveTab] = useState<"unidades" | "accesos">("unidades");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Fase 18: Enlace de registro, solicitudes y alta directa
  const [copiedLink, setCopiedLink] = useState(false);
  const [updatingInvite, setUpdatingInvite] = useState(false);
  const [confirmRegenOpen, setConfirmRegenOpen] = useState(false);
  const [solicitudesOpen, setSolicitudesOpen] = useState(false);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [directOpen, setDirectOpen] = useState(false);
  const [savingDirect, setSavingDirect] = useState(false);
  const [directResult, setDirectResult] = useState<{ email: string; password_temporal: string | null; detail: string } | null>(null);
  const [directForm, setDirectForm] = useState({
    inmueble_id: "",
    nombre_completo: "",
    email: "",
    telefono: "",
    rol: "propietario" as "propietario" | "inquilino",
    password: "",
  });

  // Modal crear inmueble
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    torre_o_zona: "",
    identificador: "",
    tipo_unidad: "apartamento" as TipoUnidad,
    estado_ocupacion: "ocupado" as EstadoOcupacion,
    grupo: "",
    piso_o_nivel: "",
    alicuota: "",
    propietario_email: "",
    propietario_nombre: "",
    saldo_a_favor_base: "0.00",
    deuda_inicial_base: "0.00",
  });

  // Modal cambiar estado de inmueble
  const [editingInm, setEditingInm] = useState<Inmueble | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingInm, setDeletingInm] = useState<Inmueble | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [editForm, setEditForm] = useState({
    estado_ocupacion: "ocupado" as EstadoOcupacion,
    alicuota: "",
    deuda_inicial_base: "0.00",
    propietario_email: "",
    propietario_nombre: "",
  });

  // Modal categorías / grupos
  const [catOpen, setCatOpen] = useState(false);
  const [savingCat, setSavingCat] = useState(false);
  const [catForm, setCatForm] = useState({
    nombre: "",
    tipo: "edificio" as TipoGrupoInmueble,
    padre: "",
  });

  // Modal importar Excel
  const [importOpen, setImportOpen] = useState(false);
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [importing, setImporting] = useState(false);
  const [downloadingTpl, setDownloadingTpl] = useState(false);
  const [importErrors, setImportErrors] = useState<string[]>([]);

  const fetchInmuebles = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterGrupo) params.set("grupo", filterGrupo);
      if (filterTipo) params.set("tipo_unidad", filterTipo);
      const qStr = params.toString() ? `?${params.toString()}` : "";
      const [iRes, gRes, sRes, tRes] = await Promise.all([
        api.get<Inmueble[]>(`/inmuebles/${qStr}`, { signal }),
        api.get<GrupoInmueble[]>("/grupos-inmuebles/", { signal }),
        api
          .get<SolicitudAccesoResidente[]>("/residentes/solicitudes/?estado=pendiente", { signal })
          .catch(() => ({ data: [] as SolicitudAccesoResidente[] })),
        api.get<TasasSnapshot>("/tasas/hoy/", { signal }).catch(() => ({ data: null as TasasSnapshot | null })),
      ]);
      if (signal?.aborted) return;
      setInmuebles(iRes.data);
      setGrupos(gRes.data);
      setSolicitudes(sRes.data);
      setTasas(tRes.data);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los inmuebles.") });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId, filterGrupo, filterTipo]);

  useEffect(() => {
    const controller = new AbortController();
    setFeedback(null);
    void fetchInmuebles(controller.signal);
    return () => controller.abort();
  }, [fetchInmuebles]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return inmuebles;
    return inmuebles.filter(
      (i) =>
        i.identificador.toLowerCase().includes(q) ||
        i.torre_o_zona.toLowerCase().includes(q) ||
        i.propietario_nombre.toLowerCase().includes(q) ||
        i.propietario_email.toLowerCase().includes(q)
    );
  }, [inmuebles, search]);

  const sumaAlicuotas = useMemo(
    () => inmuebles.reduce((acc, i) => acc + Number(i.alicuota), 0),
    [inmuebles]
  );

  const inviteUrl = useMemo(() => {
    const code = condo?.codigo_invitacion || "";
    if (!code) return "";
    if (typeof window !== "undefined") {
      return `${window.location.origin}/unirse?codigo=${code}`;
    }
    return `/unirse?codigo=${code}`;
  }, [condo?.codigo_invitacion]);

  async function handleCopyInvite() {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2200);
    } catch {
      setFeedback({ type: "error", text: "No se pudo copiar automáticamente. Cópialo manualmente del recuadro." });
    }
  }

  async function handleUpdateInvite(opts: { regenerar?: boolean; registro_residentes_activo?: boolean }) {
    if (!condoId) return;
    setUpdatingInvite(true);
    setFeedback(null);
    try {
      const res = await api.post<{ usuario?: UsuarioMe }>(`/condominios/${condoId}/regenerar-codigo/`, opts);
      if (res.data.usuario) {
        applyUser(res.data.usuario);
      } else {
        await refreshMe();
      }
      setFeedback({
        type: "success",
        text: opts.regenerar
          ? "Código de invitación regenerado. El enlace anterior quedó desactivado."
          : opts.registro_residentes_activo
            ? "Enlace de registro de vecinos reactivado."
            : "Enlace de registro de vecinos pausado temporalmente.",
      });
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar el enlace de registro.") });
    } finally {
      setUpdatingInvite(false);
    }
  }

  async function handleResolverSolicitud(id: string, accion: "aprobar" | "rechazar") {
    setResolvingId(id);
    setFeedback(null);
    try {
      await api.post(`/residentes/solicitudes/${id}/resolver/`, { accion });
      setFeedback({
        type: "success",
        text:
          accion === "aprobar"
            ? "Residente aprobado y vinculado al inmueble. Se envió notificación por correo."
            : "Solicitud rechazada.",
      });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo procesar la solicitud.") });
    } finally {
      setResolvingId(null);
    }
  }

  async function handleCrearResidenteDirecto(e: React.FormEvent) {
    e.preventDefault();
    setSavingDirect(true);
    setFeedback(null);
    setDirectResult(null);
    try {
      const res = await api.post<{ email: string; password_temporal: string | null; detail: string }>(
        "/residentes/crear-directo/",
        {
          inmueble_id: directForm.inmueble_id,
          nombre_completo: directForm.nombre_completo.trim(),
          email: directForm.email.trim(),
          telefono: directForm.telefono.trim(),
          rol: directForm.rol,
          password: directForm.password.trim() || undefined,
        }
      );
      setDirectResult(res.data);
      setDirectForm({
        inmueble_id: inmuebles[0]?.id || "",
        nombre_completo: "",
        email: "",
        telefono: "",
        rol: "propietario",
        password: "",
      });
      setFeedback({ type: "success", text: res.data.detail });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar el residente.") });
    } finally {
      setSavingDirect(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await api.post("/inmuebles/", {
        ...form,
        deuda_inicial_base: form.deuda_inicial_base || "0.00",
      });
      setCreateOpen(false);
      setForm({
        torre_o_zona: "",
        identificador: "",
        tipo_unidad: "apartamento",
        estado_ocupacion: "ocupado",
        grupo: "",
        piso_o_nivel: "",
        alicuota: "",
        propietario_email: "",
        propietario_nombre: "",
        saldo_a_favor_base: "0.00",
        deuda_inicial_base: "0.00",
      });
      setFeedback({ type: "success", text: "Inmueble creado correctamente." });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear el inmueble.") });
    } finally {
      setSaving(false);
    }
  }

  function openEditModal(inm: Inmueble) {
    setEditingInm(inm);
    setEditForm({
      estado_ocupacion: inm.estado_ocupacion ?? "ocupado",
      alicuota: String(inm.alicuota ?? ""),
      deuda_inicial_base: inm.deuda_inicial_base ?? "0.00",
      propietario_email: inm.propietario_email || "",
      propietario_nombre: inm.propietario_nombre || "",
    });
  }

  async function handleUpdateEstado(e: React.FormEvent) {
    e.preventDefault();
    if (!editingInm) return;
    setSavingEdit(true);
    setFeedback(null);
    try {
      await api.patch(`/inmuebles/${editingInm.id}/`, {
        estado_ocupacion: editForm.estado_ocupacion,
        ...(editForm.alicuota.trim() ? { alicuota: editForm.alicuota.trim() } : {}),
        deuda_inicial_base: editForm.deuda_inicial_base || "0.00",
        propietario_email: editForm.propietario_email.trim(),
        propietario_nombre: editForm.propietario_nombre.trim(),
      });
      setEditingInm(null);
      setFeedback({ type: "success", text: "Inmueble actualizado correctamente." });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo actualizar el inmueble.") });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleConfirmDeleteInmueble() {
    if (!deletingInm) return;
    setConfirmingDelete(true);
    setFeedback(null);
    try {
      const res = await api.delete<{ detail?: string }>(`/inmuebles/${deletingInm.id}/`);
      setDeletingInm(null);
      setFeedback({ type: "success", text: res.data?.detail || "Inmueble eliminado correctamente." });
      await fetchInmuebles();
    } catch (err) {
      setDeletingInm(null);
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo eliminar el inmueble.") });
    } finally {
      setConfirmingDelete(false);
    }
  }

  async function handleCreateCategoria(e: React.FormEvent) {
    e.preventDefault();
    setSavingCat(true);
    setFeedback(null);
    try {
      await api.post("/grupos-inmuebles/", {
        nombre: catForm.nombre,
        tipo: catForm.tipo,
        padre: catForm.padre || null,
      });
      setCatForm({ nombre: "", tipo: "edificio", padre: "" });
      setFeedback({ type: "success", text: "Categoría creada correctamente." });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear la categoría.") });
    } finally {
      setSavingCat(false);
    }
  }

  async function handleImport(e: React.FormEvent) {
    e.preventDefault();
    if (!excelFile) return;
    setImporting(true);
    setImportErrors([]);
    try {
      const fd = new FormData();
      fd.append("archivo", excelFile);
      const res = await api.post<{ creados: number }>("/inmuebles/importar/", fd);
      setImportOpen(false);
      setExcelFile(null);
      setFeedback({ type: "success", text: `Se importaron ${res.data.creados} inmuebles desde Excel.` });
      await fetchInmuebles();
    } catch (err: unknown) {
      const msg = extractErrorMessage(err, "Error al importar el archivo Excel.");
      setImportErrors(msg.split(" • "));
    } finally {
      setImporting(false);
    }
  }

  async function handleDownloadTemplate() {
    setDownloadingTpl(true);
    try {
      await downloadProtectedFile("/inmuebles/plantilla.xlsx", "plantilla-inmuebles.xlsx");
    } catch (err) {
      setImportErrors([extractErrorMessage(err, "No se pudo descargar la plantilla Excel.")]);
    } finally {
      setDownloadingTpl(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">Inmuebles</h1>
          <p className="text-sm text-[var(--neu-text-secondary)]">
            Directorio de unidades, alícuotas y estado de cuenta de{" "}
            <span className="font-semibold text-[var(--neu-text-primary)]">{condo?.nombre}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="outline" onClick={() => setCatOpen(true)}>
            <FolderTree className="h-4 w-4" />
            Categorías ({grupos.length})
          </Button>
          <Button variant="outline" onClick={() => { setImportErrors([]); setImportOpen(true); }}>
            <Upload className="h-4 w-4" />
            Importar desde Excel
          </Button>
          <Button variant="primary" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            Nuevo Inmueble
          </Button>
        </div>
      </div>

      {condo?.codigo_invitacion && (
        <Tabs
          ariaLabel="Secciones de inmuebles"
          value={activeTab}
          onChange={setActiveTab}
          items={[
            { value: "unidades", label: "Directorio de Unidades", badge: inmuebles.length },
            { value: "accesos", label: "Registro de Vecinos", badge: solicitudes.length },
          ]}
        />
      )}

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success"
              ? "text-[var(--neu-success)]"
              : "text-[var(--neu-danger)]"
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

      {/* Fase 18: Enlace Único de Registro para Vecinos (WhatsApp) + Solicitudes + Alta Directa */}
      {condo?.codigo_invitacion && activeTab === "accesos" && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <CardTitle className="flex flex-wrap items-center gap-2 text-base">
                <Link2 className="h-4 w-4 text-[var(--neu-accent)] shrink-0" />
                <span>Enlace de Registro para Vecinos (WhatsApp)</span>
                <Badge variant={condo.registro_residentes_activo === false ? "warning" : "success"}>
                  {condo.registro_residentes_activo === false ? "Pausado" : "Activo"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Comparte este único enlace en el grupo del condominio: cada vecino elige su unidad y crea su cuenta.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={solicitudes.length > 0 ? "primary" : "outline"}
                onClick={() => setSolicitudesOpen(true)}
              >
                <UserCheck className="h-4 w-4" />
                Solicitudes ({solicitudes.length})
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setDirectResult(null);
                  setDirectForm((prev) => ({ ...prev, inmueble_id: prev.inmueble_id || inmuebles[0]?.id || "" }));
                  setDirectOpen(true);
                }}
              >
                <UserPlus className="h-4 w-4" />
                Alta Directa
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
              <div className="neu-pressed flex-1 min-w-0 rounded-2xl px-3.5 py-2.5 text-xs sm:text-sm font-mono text-[var(--neu-text-primary)] truncate">
                {inviteUrl}
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <Button size="sm" variant="primary" onClick={handleCopyInvite}>
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? "Copiado" : "Copiar enlace"}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={updatingInvite}
                  onClick={() => setConfirmRegenOpen(true)}
                  title="Genera un nuevo código e invalida el anterior"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Regenerar
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={updatingInvite}
                  onClick={() =>
                    handleUpdateInvite({
                      regenerar: false,
                      registro_residentes_activo: condo.registro_residentes_activo === false,
                    })
                  }
                >
                  {condo.registro_residentes_activo === false ? (
                    <>
                      <Play className="h-3.5 w-3.5" /> Reactivar
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" /> Pausar
                    </>
                  )}
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === "unidades" && (
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Listado de Unidades ({filtered.length})</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-2 mt-1">
              <span>Suma total de alícuotas:</span>
              <Badge variant={Math.abs(sumaAlicuotas - 100) < 0.0001 ? "success" : "warning"}>
                {sumaAlicuotas.toFixed(5)}%
              </Badge>
            </CardDescription>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={filterGrupo}
              onChange={(e) => setFilterGrupo(e.target.value)}
              aria-label="Filtrar por categoría"
              className="h-11 min-h-0 w-full sm:w-52"
            >
              <option value="">Todas las categorías</option>
              {grupos.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.ruta_completa}
                </option>
              ))}
            </Select>
            <Select
              value={filterTipo}
              onChange={(e) => setFilterTipo(e.target.value)}
              aria-label="Filtrar por tipo de unidad"
              className="h-11 min-h-0 w-full sm:w-40"
            >
              <option value="">Todos los tipos</option>
              {(Object.keys(TIPO_UNIDAD_LABELS) as TipoUnidad[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_UNIDAD_LABELS[t]}
                </option>
              ))}
            </Select>
            <div className="relative w-full sm:w-64">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar unidad, torre o dueño..."
                className="h-11 min-h-0 pl-10"
                aria-label="Buscar inmuebles"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading && inmuebles.length === 0 ? (
            <TableSkeleton rows={6} cols={6} />
          ) : filtered.length === 0 ? (
            <EmptyState
              title="No se encontraron inmuebles"
              description="Crea una unidad manualmente o importa tu plantilla de Excel."
              action={{ label: "Nuevo Inmueble", onClick: () => setCreateOpen(true) }}
            />
          ) : (
            <ResponsiveTable caption="Directorio de unidades, alícuotas y estado de cuenta">
              <thead>
                <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                  <th scope="col" className="py-3 pr-3">Unidad</th>
                  <th scope="col" className="hidden md:table-cell py-3 pr-4">Propietario</th>
                  <th scope="col" className="hidden sm:table-cell py-3 pr-4 text-right">Alícuota</th>
                  <th scope="col" className="py-3 pr-3 text-right whitespace-nowrap">Deuda ({base})</th>
                  <th scope="col" className="hidden lg:table-cell py-3 pr-4 text-right whitespace-nowrap">Saldo a Favor</th>
                  <th scope="col" className="py-3 pr-3">Estado</th>
                  <th scope="col" className="py-3 text-right">Acciones</th>
                </tr>
              </thead>
                <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                  {filtered.map((inm) => {
                    const esMoroso = Number(inm.deuda_base) > 0;
                    const sinInquilino = inm.estado_ocupacion === "sin_inquilino";
                    return (
                      <tr key={inm.id} className="transition-colors">
                        <td className="py-3.5 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-[var(--neu-text-primary)]">{inm.identificador}</p>
                            <Badge variant="default" className="text-[11px]">
                              {TIPO_UNIDAD_LABELS[inm.tipo_unidad] ?? inm.tipo_unidad}
                            </Badge>
                            {sinInquilino && (
                              <Badge variant="warning" className="text-[11px]">
                                Sin inquilino
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-[var(--neu-text-secondary)]">
                            {inm.grupo_nombre || inm.torre_o_zona || "Sin categoría"}
                            {inm.piso_o_nivel ? ` • Nivel ${inm.piso_o_nivel}` : ""}
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-secondary)] md:hidden truncate max-w-[160px]">
                            {sinInquilino && !inm.propietario_email
                              ? "Sin inquilino"
                              : inm.propietario_nombre || inm.propietario_email}
                          </p>
                        </td>
                        <td className="hidden md:table-cell py-3.5 pr-4">
                          {sinInquilino && !inm.propietario_email ? (
                            <p className="text-xs font-medium text-[var(--neu-text-secondary)]">Sin inquilino asignado</p>
                          ) : (
                            <>
                              <p className="font-medium text-[var(--neu-text-primary)]">{inm.propietario_nombre || "—"}</p>
                              <p className="text-xs text-[var(--neu-text-secondary)]">{inm.propietario_email}</p>
                            </>
                          )}
                        </td>
                        <td className="hidden sm:table-cell py-3.5 pr-4 text-right font-mono text-xs tabular-nums whitespace-nowrap text-[var(--neu-text-secondary)]">
                          {Number(inm.alicuota).toFixed(4)}%
                        </td>
                        <td className="py-3.5 pr-3 text-right font-semibold tabular-nums whitespace-nowrap text-[var(--neu-text-primary)]">
                          {formatMoney(inm.deuda_base, base)}
                        </td>
                        <td className="hidden lg:table-cell py-3.5 pr-4 text-right font-medium tabular-nums whitespace-nowrap text-[var(--neu-accent)]">
                          {formatMoney(inm.saldo_a_favor_base, base)}
                        </td>
                        <td className="py-3.5 pr-3 whitespace-nowrap">
                          <Badge variant={esMoroso ? "danger" : "success"}>
                            {esMoroso ? "Moroso" : "Solvente"}
                          </Badge>
                        </td>
                        <td className="py-3.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            {esMoroso && (
                              <a
                                href={buildWhatsAppCobranzaUrl({
                                  condominioNombre: condo?.nombre ?? "Condominio",
                                  unidad: `${inm.grupo_nombre || inm.torre_o_zona ? `${inm.grupo_nombre || inm.torre_o_zona} ` : ""}${inm.identificador}`,
                                  propietarioNombre: inm.propietario_nombre,
                                  deudaBase: inm.deuda_base,
                                  monedaBase: base,
                                  tasas,
                                  telefono: inm.propietario_telefono,
                                })}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={
                                  inm.propietario_telefono
                                    ? `Cobrar por WhatsApp (${inm.propietario_telefono})`
                                    : "Enviar recordatorio por WhatsApp"
                                }
                                aria-label={`Cobrar por WhatsApp a ${inm.identificador}`}
                                className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-accent)]"
                              >
                                <MessageCircle className="h-4 w-4" />
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(inm)}
                              title="Cambiar estado del inmueble"
                              aria-label={`Cambiar estado de ${inm.identificador}`}
                              className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-text-secondary)]"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletingInm(inm)}
                              title="Eliminar inmueble"
                              aria-label={`Eliminar ${inm.identificador}`}
                              className="neu-button h-11 w-11 min-h-0 rounded-2xl p-0 text-[var(--neu-danger)]"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
            </ResponsiveTable>
          )}
        </CardContent>
      </Card>
      )}

      {/* Modal Crear Inmueble */}
      <Dialog
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Registrar Nuevo Inmueble"
        description="Si el correo del propietario no existe, se creará automáticamente su usuario residente."
      >
        <form onSubmit={handleCreate} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="inm-tipo">Tipo de Unidad</Label>
              <Select
                id="inm-tipo"
                value={form.tipo_unidad}
                onChange={(e) => setForm({ ...form, tipo_unidad: e.target.value as TipoUnidad })}
              >
                {(Object.keys(TIPO_UNIDAD_LABELS) as TipoUnidad[]).map((t) => (
                  <option key={t} value={t}>
                    {TIPO_UNIDAD_LABELS[t]}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="inm-grupo">Categoría (Edificio / Piso / Zona)</Label>
              <Select
                id="inm-grupo"
                value={form.grupo}
                onChange={(e) => setForm({ ...form, grupo: e.target.value })}
              >
                <option value="">Sin categoría asignada</option>
                {grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.ruta_completa}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="inm-torre">Torre o Zona</Label>
              <Input
                id="inm-torre"
                value={form.torre_o_zona}
                onChange={(e) => setForm({ ...form, torre_o_zona: e.target.value })}
                placeholder="Ej. Torre A"
              />
            </div>
            <div>
              <Label htmlFor="inm-piso">Piso / Nivel</Label>
              <Input
                id="inm-piso"
                value={form.piso_o_nivel}
                onChange={(e) => setForm({ ...form, piso_o_nivel: e.target.value })}
                placeholder="Ej. Piso 4"
              />
            </div>
            <div>
              <Label htmlFor="inm-id">Identificador *</Label>
              <Input
                id="inm-id"
                required
                value={form.identificador}
                onChange={(e) => setForm({ ...form, identificador: e.target.value })}
                placeholder="Ej. Apto 5-A"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="inm-alicuota">Alícuota (%) *</Label>
              <Input
                id="inm-alicuota"
                type="number"
                step="0.00001"
                min="0.00001"
                max="100"
                required
                value={form.alicuota}
                onChange={(e) => setForm({ ...form, alicuota: e.target.value })}
                placeholder="Ej. 2.50000"
              />
            </div>
            <div>
              <Label htmlFor="inm-saldo">Saldo a favor inicial ({base})</Label>
              <Input
                id="inm-saldo"
                type="number"
                step="0.01"
                min="0"
                value={form.saldo_a_favor_base}
                onChange={(e) => setForm({ ...form, saldo_a_favor_base: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="inm-ocup">Ocupación</Label>
              <Select
                id="inm-ocup"
                value={form.estado_ocupacion}
                onChange={(e) => setForm({ ...form, estado_ocupacion: e.target.value as EstadoOcupacion })}
              >
                <option value="ocupado">Ocupado (Propietario)</option>
                <option value="alquilado">Alquilado (Inquilino)</option>
                <option value="sin_inquilino">Sin inquilino / Desocupado</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="inm-deuda-ini">Deuda inicial ({base}, opcional)</Label>
              <Input
                id="inm-deuda-ini"
                type="number"
                step="0.01"
                min="0"
                value={form.deuda_inicial_base}
                onChange={(e) => setForm({ ...form, deuda_inicial_base: e.target.value })}
                placeholder="0.00"
              />
            </div>
          </div>

          <p className="text-xs text-[var(--neu-text-secondary)]">
            El estado <strong>Solvente</strong> / <strong>Moroso</strong> se calcula automáticamente según la deuda total (0,00 = Solvente; mayor a 0,00 = Moroso).
          </p>

          <div>
            <Label htmlFor="inm-email">
              Correo del Propietario {form.estado_ocupacion === "sin_inquilino" ? "(opcional)" : "*"}
            </Label>
            <Input
              id="inm-email"
              type="email"
              required={form.estado_ocupacion !== "sin_inquilino"}
              value={form.propietario_email}
              onChange={(e) => setForm({ ...form, propietario_email: e.target.value })}
              placeholder="propietario@correo.com"
            />
          </div>

          <div>
            <Label htmlFor="inm-nombre">Nombre Completo del Propietario</Label>
            <Input
              id="inm-nombre"
              value={form.propietario_nombre}
              onChange={(e) => setForm({ ...form, propietario_nombre: e.target.value })}
              placeholder="Ej. Ana María Gómez"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando..." : "Guardar Inmueble"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Editar Inmueble */}
      <Dialog
        open={Boolean(editingInm)}
        onClose={() => setEditingInm(null)}
        title={`Editar ${editingInm?.identificador ?? "Inmueble"}`}
        description="Actualiza la ocupación, deuda inicial o datos del propietario. La solvencia se calcula automáticamente según la deuda."
      >
        <form onSubmit={handleUpdateEstado} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="ed-ocup">Ocupación</Label>
              <Select
                id="ed-ocup"
                value={editForm.estado_ocupacion}
                onChange={(e) => {
                  const nextOcup = e.target.value as EstadoOcupacion;
                  setEditForm({
                    ...editForm,
                    estado_ocupacion: nextOcup,
                    ...(nextOcup === "sin_inquilino"
                      ? { propietario_email: "", propietario_nombre: "" }
                      : {}),
                  });
                }}
              >
                <option value="ocupado">Ocupado (Propietario)</option>
                <option value="alquilado">Alquilado (Inquilino)</option>
                <option value="sin_inquilino">Sin inquilino / Desocupado</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="ed-deuda">Deuda inicial ({base})</Label>
              <Input
                id="ed-deuda"
                type="number"
                step="0.01"
                min="0"
                value={editForm.deuda_inicial_base}
                onChange={(e) => setEditForm({ ...editForm, deuda_inicial_base: e.target.value })}
              />
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between gap-2">
              <Label htmlFor="ed-alicuota" className="mb-0">
                Alícuota (%)
              </Label>
              {editingInm && (
                <span className="text-xs text-[var(--neu-text-secondary)] tabular-nums">
                  Suma proyectada:{" "}
                  <strong
                    className={
                      Math.abs(
                        sumaAlicuotas - Number(editingInm.alicuota) + (Number(editForm.alicuota) || 0) - 100
                      ) <= 0.001
                        ? "text-[var(--neu-accent)]"
                        : "text-[var(--neu-warning)]"
                    }
                  >
                    {(sumaAlicuotas - Number(editingInm.alicuota) + (Number(editForm.alicuota) || 0)).toFixed(5)}%
                  </strong>
                </span>
              )}
            </div>
            <Input
              id="ed-alicuota"
              type="number"
              step="0.00001"
              min="0.00001"
              max="100"
              required
              value={editForm.alicuota}
              onChange={(e) => setEditForm({ ...editForm, alicuota: e.target.value })}
              placeholder="Ej. 12.50000"
            />
          </div>

          {editForm.estado_ocupacion === "sin_inquilino" && editingInm?.propietario_email && (
            <p className="neu-pressed rounded-2xl px-3.5 py-2.5 text-xs text-[var(--neu-warning)]">
              Al guardar como <strong>Desocupado</strong> se desvinculará a{" "}
              <strong>{editingInm.propietario_email}</strong> y se revocará automáticamente su acceso al portal de este
              condominio (salvo que tenga otra unidad o rol administrativo).
            </p>
          )}

          {editForm.estado_ocupacion !== "sin_inquilino" &&
            editingInm?.propietario_email &&
            editForm.propietario_email.trim().toLowerCase() !== editingInm.propietario_email.toLowerCase() &&
            editForm.propietario_email.trim() !== "" && (
              <p className="neu-pressed rounded-2xl px-3.5 py-2.5 text-xs text-[var(--neu-accent)]">
                Cambio de propietario: se revocará el acceso a <strong>{editingInm.propietario_email}</strong> (si no
                tiene otras unidades) y se habilitará el acceso a{" "}
                <strong>{editForm.propietario_email.trim().toLowerCase()}</strong> con correo de bienvenida.
              </p>
            )}

          <p className="text-xs text-[var(--neu-text-secondary)]">
            El estado <strong>Solvente</strong> / <strong>Moroso</strong> cambia automáticamente al aprobar pagos o cuando la deuda total queda en 0,00.
          </p>

          <div>
            <Label htmlFor="ed-email">
              Correo del Propietario {editForm.estado_ocupacion === "sin_inquilino" ? "(opcional)" : ""}
            </Label>
            <Input
              id="ed-email"
              type="email"
              value={editForm.propietario_email}
              onChange={(e) => setEditForm({ ...editForm, propietario_email: e.target.value })}
              placeholder="propietario@correo.com"
            />
          </div>

          <div>
            <Label htmlFor="ed-nombre">Nombre del Propietario</Label>
            <Input
              id="ed-nombre"
              value={editForm.propietario_nombre}
              onChange={(e) => setEditForm({ ...editForm, propietario_nombre: e.target.value })}
              placeholder="Ej. Ana María Gómez"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setEditingInm(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingEdit}>
              {savingEdit ? "Guardando..." : "Guardar Cambios"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Categorías Jerárquicas */}
      <Dialog
        open={catOpen}
        onClose={() => setCatOpen(false)}
        title="Categorías de Inmuebles"
        description="Organiza edificios, torres, pisos, manzanas o zonas (incluso en jerarquía Edificio → Piso)."
      >
        <div className="space-y-5">
          <form onSubmit={handleCreateCategoria} className="neu-pressed space-y-3 rounded-2xl p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label htmlFor="cat-nombre">Nombre *</Label>
                <Input
                  id="cat-nombre"
                  required
                  value={catForm.nombre}
                  onChange={(e) => setCatForm({ ...catForm, nombre: e.target.value })}
                  placeholder="Ej. Edificio Norte o Piso 4"
                />
              </div>
              <div>
                <Label htmlFor="cat-tipo">Tipo</Label>
                <Select
                  id="cat-tipo"
                  value={catForm.tipo}
                  onChange={(e) => setCatForm({ ...catForm, tipo: e.target.value as TipoGrupoInmueble })}
                >
                  {(Object.keys(TIPO_GRUPO_LABELS) as TipoGrupoInmueble[]).map((t) => (
                    <option key={t} value={t}>
                      {TIPO_GRUPO_LABELS[t]}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div>
              <Label htmlFor="cat-padre">Categoría Padre (opcional)</Label>
              <Select
                id="cat-padre"
                value={catForm.padre}
                onChange={(e) => setCatForm({ ...catForm, padre: e.target.value })}
              >
                <option value="">Nivel raíz (sin padre)</option>
                {grupos.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.ruta_completa}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex justify-end">
              <Button type="submit" size="sm" disabled={savingCat}>
                <Plus className="h-3.5 w-3.5" />
                {savingCat ? "Guardando..." : "Agregar Categoría"}
              </Button>
            </div>
          </form>

          <div className="space-y-2.5 max-h-60 overflow-y-auto pl-1 pr-4 py-1">
            {grupos.length === 0 ? (
              <p className="text-center text-xs text-[var(--neu-text-secondary)] py-4">
                Aún no has creado categorías para este condominio.
              </p>
            ) : (
              grupos.map((g) => (
                <div
                  key={g.id}
                  className="flex items-center justify-between gap-3 rounded-2xl bg-[var(--neu-bg)] shadow-[var(--neu-elevation-sm)] px-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--neu-text-primary)] truncate">{g.ruta_completa}</p>
                    <p className="text-xs text-[var(--neu-text-secondary)]">
                      {TIPO_GRUPO_LABELS[g.tipo]} • {g.cantidad_inmuebles} unidades
                    </p>
                  </div>
                  <Badge variant="default" className="shrink-0">{g.cantidad_inmuebles}</Badge>
                </div>
              ))
            )}
          </div>
        </div>
      </Dialog>

      {/* Modal Importar Excel */}
      <Dialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Importar Inmuebles desde Excel (.xlsx)"
        description="Carga masiva atómica (todo o nada) con validación de alícuotas y propietarios."
      >
        <form onSubmit={handleImport} className="space-y-4">
          <div className="neu-pressed rounded-2xl p-4 text-xs text-[var(--neu-text-secondary)] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold text-[var(--neu-text-primary)] flex items-center gap-1.5">
                <FileSpreadsheet className="h-4 w-4 text-[var(--neu-accent)]" />
                Plantilla oficial con validaciones:
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleDownloadTemplate}
                disabled={downloadingTpl}
              >
                <Download className="h-3.5 w-3.5" />
                {downloadingTpl ? "Generando..." : "Descargar Plantilla (.xlsx)"}
              </Button>
            </div>
            <p className="font-mono text-[11px] text-[var(--neu-text-secondary)]">
              torre_o_zona | identificador | alicuota | propietario_email | propietario_nombre | saldo_a_favor_inicial
            </p>
          </div>

          {importErrors.length > 0 && (
            <div className="neu-pressed rounded-2xl p-3.5 text-xs text-[var(--neu-danger)] space-y-1">
              <p className="font-semibold">Se encontraron errores (no se importó ningún registro):</p>
              <ul className="list-disc pl-4 space-y-0.5">
                {importErrors.map((err, idx) => (
                  <li key={idx}>{err}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <Label htmlFor="excel-file">Archivo .xlsx</Label>
            <Input
              id="excel-file"
              type="file"
              accept=".xlsx"
              required
              onChange={(e) => setExcelFile(e.target.files?.[0] ?? null)}
              className="pt-1.5"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setImportOpen(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={importing || !excelFile}>
              {importing ? "Importando..." : "Importar Archivo"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Solicitudes Pendientes de Residentes */}
      <Dialog
        open={solicitudesOpen}
        onClose={() => setSolicitudesOpen(false)}
        title="Solicitudes de Acceso de Vecinos"
        description="Aprueba en 1 clic para vincular al vecino con su inmueble y notificarle por correo."
      >
        {solicitudes.length === 0 ? (
          <div className="neu-pressed rounded-2xl py-8 text-center text-sm text-[var(--neu-text-secondary)]">
            No hay solicitudes pendientes por revisar.
          </div>
        ) : (
          <div className="space-y-3 max-h-96 overflow-y-auto pr-2">
            {solicitudes.map((sol) => {
              const reemplazaPropietario =
                sol.rol_solicitado === "propietario" &&
                Boolean(sol.propietario_actual_email) &&
                sol.propietario_actual_email?.toLowerCase() !== sol.usuario_email.toLowerCase();
              return (
                <div key={sol.id} className="neu-pressed rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-bold text-[var(--neu-accent)]">{sol.inmueble_label}</p>
                      <Badge variant="default">Solicita: {sol.rol_solicitado}</Badge>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={resolvingId === sol.id}
                        onClick={() => handleResolverSolicitud(sol.id, "aprobar")}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Aprobar
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={resolvingId === sol.id}
                        onClick={() => handleResolverSolicitud(sol.id, "rechazar")}
                      >
                        <X className="h-3.5 w-3.5" />
                        Rechazar
                      </Button>
                    </div>
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
                    <div className="neu-surface rounded-2xl p-3">
                      <p className="font-semibold uppercase tracking-wider text-xs text-[var(--neu-text-secondary)]">
                        Registrado en sistema (Excel)
                      </p>
                      {sol.propietario_actual_email ? (
                        <>
                          <p className="mt-0.5 font-semibold text-[var(--neu-text-primary)] truncate">
                            {sol.propietario_actual_nombre || "Propietario precargado"}
                          </p>
                          <p className="text-[var(--neu-text-secondary)] truncate">{sol.propietario_actual_email}</p>
                        </>
                      ) : (
                        <p className="mt-0.5 italic text-[var(--neu-text-secondary)]">Sin propietario asignado</p>
                      )}
                    </div>

                    <div className="neu-surface rounded-2xl p-3">
                      <p className="font-semibold uppercase tracking-wider text-xs text-[var(--neu-text-secondary)]">
                        Solicitante nuevo
                      </p>
                      <p className="mt-0.5 font-semibold text-[var(--neu-text-primary)] truncate">
                        {sol.usuario_nombre || sol.usuario_email}
                      </p>
                      <p className="text-[var(--neu-text-secondary)] truncate">
                        {sol.usuario_email}
                        {sol.usuario_telefono ? ` • ${sol.usuario_telefono}` : ""}
                      </p>
                    </div>
                  </div>

                  {reemplazaPropietario && (
                    <p className="text-[11px] font-medium text-[var(--neu-warning)]">
                      Al aprobar se actualizará el correo del propietario de esta vivienda (las alícuotas, avisos y
                      deudas del inmueble se mantienen intactos).
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Dialog>

      {/* Modal Alta Directa de Residente */}
      <Dialog
        open={directOpen}
        onClose={() => setDirectOpen(false)}
        title="Alta Directa de Residente"
        description="Crea la cuenta de un vecino y vincúlala de inmediato a su inmueble (ideal para asistencia manual)."
      >
        <form onSubmit={handleCrearResidenteDirecto} className="space-y-4">
          {directResult && (
            <div className="neu-pressed rounded-2xl p-4 space-y-1.5 text-sm">
              <p className="font-semibold text-[var(--neu-accent)]">{directResult.detail}</p>
              <p className="text-xs text-[var(--neu-text-secondary)]">
                Correo: <strong className="text-[var(--neu-text-primary)]">{directResult.email}</strong>
              </p>
              {directResult.password_temporal && (
                <p className="text-xs text-[var(--neu-text-secondary)]">
                  Contraseña temporal:{" "}
                  <code className="font-mono font-bold text-[var(--neu-text-primary)]">
                    {directResult.password_temporal}
                  </code>
                </p>
              )}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="dir-inm">Inmueble *</Label>
              <Select
                id="dir-inm"
                required
                value={directForm.inmueble_id}
                onChange={(e) => setDirectForm({ ...directForm, inmueble_id: e.target.value })}
              >
                <option value="">Selecciona inmueble...</option>
                {inmuebles.map((inm) => (
                  <option key={inm.id} value={inm.id}>
                    {inm.torre_o_zona ? `${inm.torre_o_zona} ` : ""}
                    {inm.identificador}
                  </option>
                ))}
              </Select>
            </div>
            <div className="min-w-0">
              <Label htmlFor="dir-rol">Rol *</Label>
              <Select
                id="dir-rol"
                value={directForm.rol}
                onChange={(e) => setDirectForm({ ...directForm, rol: e.target.value as "propietario" | "inquilino" })}
              >
                <option value="propietario">Propietario</option>
                <option value="inquilino">Inquilino</option>
              </Select>
            </div>
          </div>

          <div>
            <Label htmlFor="dir-nombre">Nombre completo *</Label>
            <Input
              id="dir-nombre"
              required
              value={directForm.nombre_completo}
              onChange={(e) => setDirectForm({ ...directForm, nombre_completo: e.target.value })}
              placeholder="Ej. Carlos Pérez"
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <Label htmlFor="dir-email">Correo electrónico *</Label>
              <Input
                id="dir-email"
                type="email"
                required
                value={directForm.email}
                onChange={(e) => setDirectForm({ ...directForm, email: e.target.value })}
                placeholder="vecino@correo.com"
              />
            </div>
            <div className="min-w-0">
              <Label htmlFor="dir-tel">Teléfono (opcional)</Label>
              <Input
                id="dir-tel"
                value={directForm.telefono}
                onChange={(e) => setDirectForm({ ...directForm, telefono: e.target.value })}
                placeholder="0414-5550101"
              />
            </div>
          </div>

          <div>
            <Label htmlFor="dir-pass">Contraseña temporal (opcional)</Label>
            <Input
              id="dir-pass"
              type="text"
              value={directForm.password}
              onChange={(e) => setDirectForm({ ...directForm, password: e.target.value })}
              placeholder="Dejar vacío para generar clave segura automática"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setDirectOpen(false)}>
              Cerrar
            </Button>
            <Button type="submit" variant="primary" disabled={savingDirect}>
              {savingDirect ? "Creando cuenta..." : "Crear y Vincular Residente"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Modal Confirmar Eliminación de Inmueble */}
      <Dialog
        open={Boolean(deletingInm)}
        onClose={() => setDeletingInm(null)}
        title="Eliminar Inmueble"
        description="Esta acción elimina el inmueble seleccionado del directorio."
      >
        <div className="space-y-4">
          <div className="neu-pressed rounded-2xl p-4 text-sm text-[var(--neu-text-primary)]">
            ¿Deseas eliminar el inmueble{" "}
            <strong>
              {deletingInm?.torre_o_zona ? `${deletingInm.torre_o_zona} ` : ""}
              {deletingInm?.identificador}
            </strong>
            ?
            <p className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
              Por integridad contable, solo se pueden eliminar inmuebles que aún no tengan avisos de cobro ni pagos
              registrados.
            </p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setDeletingInm(null)} disabled={confirmingDelete}>
              Cancelar
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleConfirmDeleteInmueble}
              disabled={confirmingDelete}
            >
              <Trash2 className="h-4 w-4" />
              {confirmingDelete ? "Eliminando..." : "Eliminar Inmueble"}
            </Button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        open={confirmRegenOpen}
        onClose={() => setConfirmRegenOpen(false)}
        onConfirm={async () => {
          setConfirmRegenOpen(false);
          await handleUpdateInvite({ regenerar: true });
        }}
        title="Regenerar Enlace de Invitación"
        description="Al regenerar el código, el enlace anterior compartido en WhatsApp dejará de funcionar inmediatamente. ¿Deseas continuar?"
        confirmLabel="Regenerar Código"
        variant="destructive"
        loading={updatingInvite}
      />
    </div>
  );
}

