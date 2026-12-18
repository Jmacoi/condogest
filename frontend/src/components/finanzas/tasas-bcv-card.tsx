"use client";

import React, { useEffect, useState } from "react";
import axios from "axios";
import { RefreshCw } from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { formatRate } from "@/lib/format";
import type { TasasSnapshot } from "@/types/api";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

interface TasasBcvCardProps {
  tasas: TasasSnapshot;
  showCruce?: boolean;
  onSynced?: (updated: TasasSnapshot) => void;
}

function formatTimestamp(iso?: string | null, fallbackDate?: string | null): string {
  if (iso) {
    const dt = new Date(iso);
    if (!Number.isNaN(dt.getTime())) {
      return `Actualizado: ${dt.toLocaleTimeString("es-VE", { hour: "2-digit", minute: "2-digit" })} (${dt.toLocaleDateString("es-VE")})`;
    }
  }
  if (fallbackDate) return `Actualizado: ${fallbackDate}`;
  return "Sin tasa registrada";
}

export function TasasBcvCard({ tasas, showCruce = false, onSynced }: TasasBcvCardProps) {
  const [current, setCurrent] = useState<TasasSnapshot>(tasas);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState<{ type: "ok" | "warn"; text: string } | null>(null);

  useEffect(() => {
    setCurrent(tasas);
  }, [tasas]);

  async function handleSync() {
    if (syncing) return;
    setSyncing(true);
    setNotice(null);
    try {
      const res = await api.post<TasasSnapshot & { actualizado?: boolean; fuente?: string }>(
        "/tasas/sincronizar/"
      );
      const next: TasasSnapshot = {
        fecha_usd: res.data.fecha_usd ?? current.fecha_usd,
        usd_ves: res.data.usd_ves ?? current.usd_ves,
        fecha_eur: res.data.fecha_eur ?? current.fecha_eur,
        eur_ves: res.data.eur_ves ?? current.eur_ves,
        eur_usd: res.data.eur_usd ?? current.eur_usd,
        ultima_actualizacion: res.data.ultima_actualizacion ?? new Date().toISOString(),
      };
      setCurrent(next);
      onSynced?.(next);
      setNotice({
        type: res.data.actualizado ? "ok" : "warn",
        text: res.data.actualizado
          ? "Tasas BCV actualizadas."
          : "Fuentes BCV no disponibles; se conserva la última tasa válida.",
      });
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        const retry = Number((err.response.data as { retry_after?: number })?.retry_after ?? 60);
        const mins = Math.max(1, Math.ceil(retry / 60));
        setNotice({
          type: "warn",
          text: `Sincronización en espera (~${mins} min).`,
        });
      } else {
        setNotice({
          type: "warn",
          text: extractErrorMessage(err, "No se pudo sincronizar las tasas BCV."),
        });
      }
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardDescription className="font-medium text-[var(--neu-text-secondary)]">
          Tasas BCV del Día
        </CardDescription>
        <button
          type="button"
          onClick={handleSync}
          disabled={syncing}
          title="Sincronizar tasas BCV ahora"
          aria-label="Sincronizar tasas BCV ahora"
          className="neu-button h-11 w-11 min-h-0 shrink-0 rounded-2xl p-0 text-[var(--neu-accent)]"
        >
          <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} aria-hidden="true" />
        </button>
      </CardHeader>
      <CardContent>
        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-[var(--neu-text-secondary)] whitespace-nowrap shrink-0">USD / VES</span>
            <span className="text-lg font-bold tabular-nums text-[var(--neu-text-primary)] whitespace-nowrap">
              Bs. {formatRate(current.usd_ves)}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-xs font-medium text-[var(--neu-text-secondary)] whitespace-nowrap shrink-0">EUR / VES</span>
            <span className="text-base font-semibold tabular-nums text-[var(--neu-text-primary)] whitespace-nowrap">
              Bs. {formatRate(current.eur_ves)}
            </span>
          </div>
          {showCruce && current.eur_usd && (
            <p className="pt-0.5 text-xs font-mono text-[var(--neu-text-secondary)]">
              Cruce EUR/USD: {current.eur_usd}
            </p>
          )}
        </div>
        <p className="mt-2.5 text-xs text-[var(--neu-text-secondary)]">
          {formatTimestamp(current.ultima_actualizacion, current.fecha_usd)}
        </p>
        {notice && (
          <p
            className={`mt-1.5 text-[11px] font-semibold ${
              notice.type === "ok" ? "text-[var(--neu-success)]" : "text-[var(--neu-warning)]"
            }`}
          >
            {notice.text}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
