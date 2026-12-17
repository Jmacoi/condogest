"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertCircle, CalendarCheck2, CheckCircle2, Plus, Vote } from "lucide-react";
import axios from "axios";
import { api, extractErrorMessage } from "@/lib/api";
import type {
  AreaComun,
  ReservaAreaComun,
  ResidenteInmuebleResumen,
  VotacionCondominio,
} from "@/types/api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select } from "@/components/ui/input";

interface Props {
  condoId: string;
  inmuebles: ResidenteInmuebleResumen[];
}

export function PortalAreasVotaciones({ condoId, inmuebles }: Props) {
  const [areas, setAreas] = useState<AreaComun[]>([]);
  const [reservas, setReservas] = useState<ReservaAreaComun[]>([]);
  const [votaciones, setVotaciones] = useState<VotacionCondominio[]>([]);
  const [openRes, setOpenRes] = useState(false);
  const [savingRes, setSavingRes] = useState(false);
  const [votingKey, setVotingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [resForm, setResForm] = useState({
    area: "",
    inmueble: inmuebles[0]?.id ?? "",
    fecha: new Date().toISOString().slice(0, 10),
    hora_inicio: "14:00",
    hora_fin: "18:00",
    nota: "",
  });

  const loadAll = useCallback(
    async (signal?: AbortSignal) => {
      if (!condoId) return;
      try {
        const [aRes, rRes, vRes] = await Promise.all([
          api.get<AreaComun[]>("/areas-comunes/", { signal }).catch(() => ({ data: [] as AreaComun[] })),
          api.get<ReservaAreaComun[]>("/reservas/", { signal }).catch(() => ({ data: [] as ReservaAreaComun[] })),
          api.get<VotacionCondominio[]>("/votaciones/", { signal }).catch(() => ({ data: [] as VotacionCondominio[] })),
        ]);
        if (signal?.aborted) return;
        setAreas(aRes.data);
        setReservas(rRes.data);
        setVotaciones(vRes.data);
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

  async function handleReservar(e: React.FormEvent) {
    e.preventDefault();
    setSavingRes(true);
    setFeedback(null);
    try {
      await api.post("/reservas/", {
        area: resForm.area,
        inmueble: resForm.inmueble || inmuebles[0]?.id,
        fecha: resForm.fecha,
        hora_inicio: resForm.hora_inicio,
        hora_fin: resForm.hora_fin,
        nota: resForm.nota.trim(),
      });
      setOpenRes(false);
      setFeedback({ type: "success", text: "Solicitud de reserva enviada a la administración." });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo solicitar la reserva.") });
    } finally {
      setSavingRes(false);
    }
  }

  async function handleVotar(votacionId: string, opcion: string) {
    const inmuebleId = inmuebles[0]?.id;
    if (!inmuebleId) return;
    setVotingKey(`${votacionId}:${opcion}`);
    setFeedback(null);
    try {
      await api.post(`/votaciones/${votacionId}/votar/`, { inmueble: inmuebleId, opcion });
      setFeedback({ type: "success", text: `Tu voto "${opcion}" fue registrado correctamente.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: "error", text: extractErrorMessage(err, "No se pudo registrar tu voto.") });
    } finally {
      setVotingKey(null);
    }
  }

  const selectedArea = areas.find((a) => a.id === resForm.area);

  return (
    <div className="space-y-6">
      {feedback && (
        <div
          role={feedback.type === "error" ? "alert" : "status"}
          className={`neu-pressed flex items-center gap-2 rounded-2xl px-4 py-3 text-xs font-medium ${
            feedback.type === "success" ? "text-[var(--neu-success)]" : "text-[var(--neu-danger)]"
          }`}
        >
          {feedback.type === "success" ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Áreas Comunes y Mis Reservas */}
      {areas.length > 0 && inmuebles.length > 0 && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between pb-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarCheck2 className="h-4 w-4 text-[var(--neu-accent)]" />
                Reserva de Áreas Comunes
              </CardTitle>
              <CardDescription>Solicita el salón de fiestas, piscina o parrillera</CardDescription>
            </div>
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setResForm((prev) => ({
                  ...prev,
                  area: prev.area || areas[0]?.id || "",
                  inmueble: prev.inmueble || inmuebles[0]?.id || "",
                }));
                setOpenRes(true);
              }}
            >
              <Plus className="h-4 w-4" />
              Reservar Área
            </Button>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {reservas.length === 0 ? (
              <p className="text-xs text-[var(--neu-text-secondary)]">
                No tienes reservas solicitadas aún. Hay {areas.length} área(s) disponible(s).
              </p>
            ) : (
              reservas.slice(0, 5).map((r) => (
                <div key={r.id} className="neu-pressed rounded-2xl p-3.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{r.area_nombre}</p>
                    <p className="text-xs text-[var(--neu-text-secondary)]">
                      {r.fecha} • {r.hora_inicio.slice(0, 5)} – {r.hora_fin.slice(0, 5)}
                    </p>
                  </div>
                  <Badge variant={r.estado === "aprobada" ? "success" : r.estado === "pendiente" ? "warning" : "default"}>
                    {r.estado}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      )}

      {/* Votaciones Abiertas */}
      {votaciones.length > 0 && inmuebles.length > 0 && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2">
              <Vote className="h-4 w-4 text-[var(--neu-accent)]" />
              Votaciones de la Comunidad ({votaciones.length})
            </CardTitle>
            <CardDescription>Participa en las decisiones del condominio con tu unidad</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {votaciones.slice(0, 5).map((v) => {
              const yaVote = v.mis_votos_inmuebles.length > 0;
              return (
                <div key={v.id} className="neu-pressed rounded-2xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-[var(--neu-text-primary)]">{v.titulo}</p>
                    <Badge variant={v.abierta_vigente ? "success" : "default"}>
                      {v.abierta_vigente ? "Abierta" : "Cerrada"}
                    </Badge>
                  </div>
                  {v.descripcion && <p className="text-xs text-[var(--neu-text-secondary)]">{v.descripcion}</p>}

                  {v.abierta_vigente && !yaVote ? (
                    <div className="flex flex-wrap gap-2">
                      {v.opciones.map((opt) => (
                        <Button
                          key={opt}
                          size="sm"
                          variant="outline"
                          disabled={votingKey !== null}
                          onClick={() => handleVotar(v.id, opt)}
                        >
                          {votingKey === `${v.id}:${opt}` ? "Votando..." : opt}
                        </Button>
                      ))}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {yaVote && (
                        <p className="text-xs font-semibold text-[var(--neu-accent)]">
                          Tu voto registrado: {v.mis_votos_inmuebles[0].opcion}
                        </p>
                      )}
                      {v.resultados.resultados.map((r) => (
                        <div key={r.opcion} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span className="text-[var(--neu-text-primary)]">{r.opcion}</span>
                            <span className="tabular-nums text-[var(--neu-accent)] font-semibold">{r.porcentaje}%</span>
                          </div>
                          <div className="neu-pressed h-2.5 w-full overflow-hidden rounded-full p-0.5">
                            <div
                              className="h-full rounded-full bg-[var(--neu-accent)]"
                              style={{ width: `${Math.min(100, Number(r.porcentaje))}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Dialog
        open={openRes}
        onClose={() => setOpenRes(false)}
        title="Solicitar Reserva de Área Común"
        description="El sistema verifica disponibilidad de horario y solvencia automáticamente."
      >
        <form onSubmit={handleReservar} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Label htmlFor="pr-area">Área Común *</Label>
              <Select
                id="pr-area"
                required
                value={resForm.area}
                onChange={(e) => setResForm({ ...resForm, area: e.target.value })}
              >
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre} ({a.horario_inicio.slice(0, 5)}–{a.horario_fin.slice(0, 5)})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="pr-inm">Mi Inmueble *</Label>
              <Select
                id="pr-inm"
                required
                value={resForm.inmueble}
                onChange={(e) => setResForm({ ...resForm, inmueble: e.target.value })}
              >
                {inmuebles.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          {selectedArea?.requiere_solvencia && (
            <p className="neu-pressed rounded-2xl px-3.5 py-2.5 text-xs text-[var(--neu-warning)]">
              Esta área requiere que tu inmueble esté <strong>Solvente</strong> (deuda 0,00) al momento de reservar.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <Label htmlFor="pr-fecha">Fecha *</Label>
              <Input
                id="pr-fecha"
                type="date"
                required
                value={resForm.fecha}
                onChange={(e) => setResForm({ ...resForm, fecha: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="pr-ini">Hora inicio *</Label>
              <Input
                id="pr-ini"
                type="time"
                required
                value={resForm.hora_inicio}
                onChange={(e) => setResForm({ ...resForm, hora_inicio: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="pr-fin">Hora fin *</Label>
              <Input
                id="pr-fin"
                type="time"
                required
                value={resForm.hora_fin}
                onChange={(e) => setResForm({ ...resForm, hora_fin: e.target.value })}
              />
            </div>
          </div>

          <div>
            <Label htmlFor="pr-nota">Nota / motivo (opcional)</Label>
            <Input
              id="pr-nota"
              value={resForm.nota}
              onChange={(e) => setResForm({ ...resForm, nota: e.target.value })}
              placeholder="Ej. Cumpleaños familiar"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setOpenRes(false)}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingRes}>
              {savingRes ? "Enviando..." : "Enviar Solicitud"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
