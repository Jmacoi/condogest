"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Upload, Search, CheckCircle2, AlertCircle, FileSpreadsheet, Download, FolderTree } from "lucide-react";
import { api, downloadProtectedFile, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney, TIPO_GRUPO_LABELS, TIPO_UNIDAD_LABELS } from "@/lib/format";
import type { GrupoInmueble, Inmueble, TipoGrupoInmueble, TipoUnidad } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Select } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";

export default function InmueblesPage() {
  const { activeMembresia } = useAuth();
  const condo = activeMembresia?.condominio;
  const condoId = condo?.id;
  const base = condo?.moneda_base ?? "USD";

  const [inmuebles, setInmuebles] = useState<Inmueble[]>([]);
  const [grupos, setGrupos] = useState<GrupoInmueble[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [filterGrupo, setFilterGrupo] = useState("");
  const [filterTipo, setFilterTipo] = useState("");
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // Modal crear inmueble
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    torre_o_zona: "",
    identificador: "",
    tipo_unidad: "apartamento" as TipoUnidad,
    grupo: "",
    piso_o_nivel: "",
    alicuota: "",
    propietario_email: "",
    propietario_nombre: "",
    saldo_a_favor_base: "0.00",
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

  const fetchInmuebles = useCallback(async () => {
    if (!condoId) return;
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterGrupo) params.set("grupo", filterGrupo);
      if (filterTipo) params.set("tipo_unidad", filterTipo);
      const qStr = params.toString() ? `?${params.toString()}` : "";
      const [iRes, gRes] = await Promise.all([
        api.get<Inmueble[]>(`/inmuebles/${qStr}`),
        api.get<GrupoInmueble[]>("/grupos-inmuebles/"),
      ]);
      setInmuebles(iRes.data);
      setGrupos(gRes.data);
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudieron cargar los inmuebles.") });
    } finally {
      setLoading(false);
    }
  }, [condoId, filterGrupo, filterTipo]);

  useEffect(() => {
    void fetchInmuebles();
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

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      await api.post("/inmuebles/", form);
      setCreateOpen(false);
      setForm({
        torre_o_zona: "",
        identificador: "",
        tipo_unidad: "apartamento",
        grupo: "",
        piso_o_nivel: "",
        alicuota: "",
        propietario_email: "",
        propietario_nombre: "",
        saldo_a_favor_base: "0.00",
      });
      setFeedback({ type: "success", text: "Inmueble creado correctamente." });
      await fetchInmuebles();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo crear el inmueble.") });
    } finally {
      setSaving(false);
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
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Nuevo Inmueble
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role="status"
          className={`neu-pressed flex items-center gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium ${
            feedback.type === "success"
              ? "text-[var(--neu-accent)]"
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
              className="w-full sm:w-44"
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
              className="w-full sm:w-40"
            >
              <option value="">Todos los tipos</option>
              {(Object.keys(TIPO_UNIDAD_LABELS) as TipoUnidad[]).map((t) => (
                <option key={t} value={t}>
                  {TIPO_UNIDAD_LABELS[t]}
                </option>
              ))}
            </Select>
            <div className="relative w-full sm:w-60">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--neu-text-secondary)]" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar apto, torre o dueño..."
                className="pl-10"
                aria-label="Buscar inmuebles"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-12 text-center text-sm text-[var(--neu-text-secondary)]">Cargando inmuebles...</div>
          ) : filtered.length === 0 ? (
            <div className="neu-pressed rounded-2xl py-12 text-center">
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">No se encontraron inmuebles</p>
              <p className="mt-1 text-xs text-[var(--neu-text-secondary)]">
                Crea una unidad manualmente o importa tu plantilla de Excel.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="text-xs font-semibold uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    <th className="py-3 pr-3">Unidad</th>
                    <th className="hidden md:table-cell py-3 pr-4">Propietario</th>
                    <th className="hidden sm:table-cell py-3 pr-4 text-right">Alícuota</th>
                    <th className="py-3 pr-3 text-right whitespace-nowrap">Deuda ({base})</th>
                    <th className="hidden lg:table-cell py-3 pr-4 text-right whitespace-nowrap">Saldo a Favor</th>
                    <th className="py-3 text-right">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--neu-shadow-dark)]/25">
                  {filtered.map((inm) => {
                    const deuda = Number(inm.deuda_base);
                    return (
                      <tr key={inm.id} className="transition-colors">
                        <td className="py-3.5 pr-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="font-semibold text-[var(--neu-text-primary)]">{inm.identificador}</p>
                            <Badge variant="default" className="text-[10px]">
                              {TIPO_UNIDAD_LABELS[inm.tipo_unidad] ?? inm.tipo_unidad}
                            </Badge>
                          </div>
                          <p className="text-xs text-[var(--neu-text-secondary)]">
                            {inm.grupo_nombre || inm.torre_o_zona || "Sin categoría"}
                            {inm.piso_o_nivel ? ` • Nivel ${inm.piso_o_nivel}` : ""}
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-secondary)] md:hidden truncate max-w-[160px]">
                            {inm.propietario_nombre || inm.propietario_email}
                          </p>
                        </td>
                        <td className="hidden md:table-cell py-3.5 pr-4">
                          <p className="font-medium text-[var(--neu-text-primary)]">{inm.propietario_nombre || "—"}</p>
                          <p className="text-xs text-[var(--neu-text-secondary)]">{inm.propietario_email}</p>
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
                        <td className="py-3.5 text-right whitespace-nowrap">
                          <Badge variant={deuda <= 0 ? "success" : "danger"}>
                            {deuda <= 0 ? "Solvente" : "Moroso"}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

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

          <div>
            <Label htmlFor="inm-email">Correo del Propietario *</Label>
            <Input
              id="inm-email"
              type="email"
              required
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
    </div>
  );
}

