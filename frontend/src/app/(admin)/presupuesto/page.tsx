"use client";

import React, { useCallback, useEffect, useState } from "react";
import { PiggyBank, Plus, AlertTriangle, CheckCircle2 } from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatMoney } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input, Label } from "@/components/ui/input";
import { Dialog } from "@/components/ui/dialog";
import { ResponsiveTable } from "@/components/ui/responsive-table";
import { EmptyState, TableSkeleton } from "@/components/ui/states";
import { useToast } from "@/components/ui/toast";

interface PresupuestoItem {
  id: string | null;
  categoria: string;
  presupuestado_base: string;
  ejecutado_base: string;
  diferencia_base: string;
  porcentaje_ejecucion: string;
  alerta_excedido: boolean;
  notas: string;
}

interface ComparativoPresupuesto {
  anio: number;
  moneda_base: string;
  total_presupuestado_base: string;
  total_ejecutado_base: string;
  diferencia_total_base: string;
  porcentaje_ejecucion_total: string;
  categorias_excedidas: number;
  items: PresupuestoItem[];
}

export default function PresupuestoPage() {
  const { activeMembresia } = useAuth();
  const toast = useToast();
  const condoId = activeMembresia?.condominio.id;
  const base = activeMembresia?.condominio.moneda_base ?? "USD";

  const [anio, setAnio] = useState<number>(new Date().getFullYear());
  const [data, setData] = useState<ComparativoPresupuesto | null>(null);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    categoria: "",
    monto_presupuestado_base: "",
    notas: "",
  });

  const loadPresupuesto = useCallback(async (signal?: AbortSignal) => {
    if (!condoId) return;
    setLoading(true);
    try {
      const res = await api.get<ComparativoPresupuesto>(`/presupuesto/?anio=${anio}`, { signal });
      if (signal?.aborted) return;
      setData(res.data);
    } catch (err) {
      if (axios.isCancel(err) || signal?.aborted) return;
      toast.error(extractErrorMessage(err, "No se pudo cargar el presupuesto anual."));
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [condoId, anio, toast]);

  useEffect(() => {
    const controller = new AbortController();
    void loadPresupuesto(controller.signal);
    return () => controller.abort();
  }, [loadPresupuesto]);

  async function handleGuardarLinea(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post<ComparativoPresupuesto>("/presupuesto/", {
        anio,
        categoria: form.categoria,
        monto_presupuestado_base: form.monto_presupuestado_base,
        notas: form.notas,
      });
      setData(res.data);
      setModalOpen(false);
      setForm({ categoria: "", monto_presupuestado_base: "", notas: "" });
      toast.success("Partida presupuestaria guardada.");
    } catch (err) {
      toast.error(extractErrorMessage(err, "No se pudo guardar la partida presupuestaria."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
            Presupuesto Anual vs Ejecutado
          </h1>
          <p className="text-sm text-[var(--neu-text-muted)]">
            Compara el presupuesto aprobado por categoría contra los gastos reales del año.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <div className="w-28">
            <Input
              type="number"
              min={2020}
              max={2100}
              aria-label="Año del presupuesto"
              value={anio}
              onChange={(e) => setAnio(Number(e.target.value) || new Date().getFullYear())}
            />
          </div>
          <Button
            variant="primary"
            onClick={() => {
              setForm({ categoria: "", monto_presupuestado_base: "", notas: "" });
              setModalOpen(true);
            }}
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            Configurar Partida
          </Button>
        </div>
      </div>

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-[var(--neu-text-muted)]">Presupuesto {data.anio}</p>
              <p className="text-xl font-bold tabular-nums mt-1">
                {formatMoney(data.total_presupuestado_base, base)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-[var(--neu-text-muted)]">Ejecutado real</p>
              <p className="text-xl font-bold tabular-nums mt-1 text-[var(--neu-accent)]">
                {formatMoney(data.total_ejecutado_base, base)}
              </p>
              <p className="text-xs text-[var(--neu-text-muted)] mt-0.5">{data.porcentaje_ejecucion_total}% del presupuesto</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-[var(--neu-text-muted)]">Disponible / Variación</p>
              <p
                className={`text-xl font-bold tabular-nums mt-1 ${
                  Number(data.diferencia_total_base) < 0 ? "text-[var(--neu-danger)]" : "text-[var(--neu-success)]"
                }`}
              >
                {formatMoney(data.diferencia_total_base, base)}
              </p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-[var(--neu-text-muted)]">Categorías excedidas</p>
              <p className="text-xl font-bold tabular-nums mt-1 flex items-center gap-2">
                {data.categorias_excedidas}
                {data.categorias_excedidas > 0 ? (
                  <AlertTriangle className="h-4 w-4 text-[var(--neu-danger)]" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 text-[var(--neu-success)]" />
                )}
              </p>
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Ejecución por Categoría ({anio})</CardTitle>
          <CardDescription>Haz clic en una partida para ajustar su monto presupuestado.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading && !data ? (
            <TableSkeleton rows={4} cols={5} />
          ) : !data || data.items.length === 0 ? (
            <EmptyState
              title={`Sin partidas ni gastos en ${anio}`}
              description="Define el presupuesto por categoría para monitorear desviaciones a lo largo del año."
              action={
                <Button variant="primary" onClick={() => setModalOpen(true)}>
                  <PiggyBank className="h-4 w-4" aria-hidden="true" />
                  Agregar primera partida
                </Button>
              }
            />
          ) : (
            <ResponsiveTable>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-[var(--neu-border)] text-left text-xs uppercase text-[var(--neu-text-muted)]">
                    <th className="py-3 px-3">Categoría</th>
                    <th className="py-3 px-3 text-right">Presupuestado</th>
                    <th className="py-3 px-3 text-right">Ejecutado</th>
                    <th className="py-3 px-3 text-right">Diferencia</th>
                    <th className="py-3 px-3 text-right">Ejecución</th>
                    <th className="py-3 px-3 text-right">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--neu-border)]">
                  {data.items.map((row) => (
                    <tr key={row.categoria}>
                      <td className="py-3 px-3 font-medium">
                        <div>{row.categoria}</div>
                        {row.notas && <div className="text-xs text-[var(--neu-text-muted)]">{row.notas}</div>}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums">
                        {formatMoney(row.presupuestado_base, base)}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums font-semibold">
                        {formatMoney(row.ejecutado_base, base)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right tabular-nums font-semibold ${
                          Number(row.diferencia_base) < 0 ? "text-[var(--neu-danger)]" : "text-[var(--neu-success)]"
                        }`}
                      >
                        {formatMoney(row.diferencia_base, base)}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Badge variant={row.alerta_excedido ? "danger" : "success"}>
                          {row.porcentaje_ejecucion}%
                        </Badge>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setForm({
                              categoria: row.categoria,
                              monto_presupuestado_base: row.presupuestado_base,
                              notas: row.notas,
                            });
                            setModalOpen(true);
                          }}
                        >
                          Editar
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ResponsiveTable>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={modalOpen}
        onClose={() => !saving && setModalOpen(false)}
        title={`Partida Presupuestaria (${anio})`}
        description="Si la categoría ya existe para este año, se actualizará su monto presupuestado."
      >
        <form onSubmit={handleGuardarLinea} className="space-y-4">
          <div>
            <Label htmlFor="pr-cat">Categoría de gasto</Label>
            <Input
              id="pr-cat"
              required
              value={form.categoria}
              onChange={(e) => setForm({ ...form, categoria: e.target.value })}
              placeholder="Ej. Mantenimiento, Vigilancia, Electricidad, Agua..."
            />
          </div>
          <div>
            <Label htmlFor="pr-monto">Monto presupuestado anual ({base})</Label>
            <Input
              id="pr-monto"
              type="number"
              step="0.01"
              min="0"
              required
              value={form.monto_presupuestado_base}
              onChange={(e) => setForm({ ...form, monto_presupuestado_base: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="pr-notas">Notas (opcional)</Label>
            <Input
              id="pr-notas"
              value={form.notas}
              onChange={(e) => setForm({ ...form, notas: e.target.value })}
              placeholder="Ej. Aprobado en asamblea ordinaria"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" isLoading={saving} disabled={saving}>
              Guardar Partida
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
