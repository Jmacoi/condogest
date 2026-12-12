"use client";

import React, { useState } from "react";
import { AlertCircle, Plus } from "lucide-react";
import { api, extractErrorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import type { CondominioResumen, MonedaBase, TipoPropiedad, UsuarioMe } from "@/types/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Input, Label, Select, Textarea } from "@/components/ui/input";

const TIPO_PROPIEDAD_OPTIONS: { value: TipoPropiedad; label: string }[] = [
  { value: "condominio", label: "Condominio" },
  { value: "edificio", label: "Edificio" },
  { value: "torre", label: "Torre" },
  { value: "urbanizacion", label: "Urbanización" },
  { value: "centro_comercial", label: "Centro Comercial" },
  { value: "mixto", label: "Mixto" },
];

interface CrearCondominioFormProps {
  onSuccess?: (condo: CondominioResumen) => void;
  onCancel?: () => void;
  submitLabel?: string;
}

export function CrearCondominioForm({
  onSuccess,
  onCancel,
  submitLabel = "Crear nuevo condominio",
}: CrearCondominioFormProps) {
  const { applyUser, setActiveCondominioId } = useAuth();
  const [nombre, setNombre] = useState("");
  const [tipoPropiedad, setTipoPropiedad] = useState<TipoPropiedad>("condominio");
  const [rif, setRif] = useState("");
  const [monedaBase, setMonedaBase] = useState<MonedaBase>("USD");
  const [fondoReserva, setFondoReserva] = useState("10.00");
  const [diaVencimiento, setDiaVencimiento] = useState("5");
  const [direccion, setDireccion] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const planCodigo =
        typeof window !== "undefined" ? sessionStorage.getItem("condo_onboarding_plan_codigo") || "" : "";

      const res = await api.post<{ condominio: CondominioResumen; usuario: UsuarioMe }>("/condominios/", {
        nombre: nombre.trim(),
        tipo_propiedad: tipoPropiedad,
        rif: rif.trim().toUpperCase(),
        moneda_base: monedaBase,
        porcentaje_fondo_reserva: fondoReserva || "0.00",
        dia_vencimiento: Number(diaVencimiento) || 5,
        direccion: direccion.trim(),
        ...(planCodigo ? { plan_codigo: planCodigo } : {}),
      });

      if (typeof window !== "undefined") {
        sessionStorage.removeItem("condo_onboarding_plan");
        sessionStorage.removeItem("condo_onboarding_plan_codigo");
      }

      applyUser(res.data.usuario);
      setActiveCondominioId(res.data.condominio.id);

      setNombre("");
      setRif("");
      setDireccion("");
      onSuccess?.(res.data.condominio);
    } catch (err) {
      setError(extractErrorMessage(err, "No se pudo crear el condominio. Verifica los datos."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-left">
      {error && (
        <div
          role="alert"
          className="neu-pressed flex items-start gap-2.5 rounded-2xl px-4 py-3 text-sm font-medium text-[var(--neu-danger)]"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="nc-nombre">Nombre *</Label>
          <Input
            id="nc-nombre"
            required
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
            placeholder="Ej. Residencias El Parque"
          />
        </div>
        <div>
          <Label htmlFor="nc-tipo">Tipo</Label>
          <Select
            id="nc-tipo"
            value={tipoPropiedad}
            onChange={(e) => setTipoPropiedad(e.target.value as TipoPropiedad)}
          >
            {TIPO_PROPIEDAD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="nc-rif">RIF *</Label>
          <Input
            id="nc-rif"
            required
            value={rif}
            onChange={(e) => setRif(e.target.value)}
            placeholder="Ej. J-30123456-7"
          />
        </div>
        <div>
          <Label htmlFor="nc-moneda">Moneda Base *</Label>
          <Select
            id="nc-moneda"
            value={monedaBase}
            onChange={(e) => setMonedaBase(e.target.value as MonedaBase)}
          >
            <option value="USD">Dólares (USD)</option>
            <option value="EUR">Euros (EUR)</option>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="nc-fondo">Fondo de Reserva (%)</Label>
          <Input
            id="nc-fondo"
            type="number"
            step="0.01"
            min="0"
            max="100"
            value={fondoReserva}
            onChange={(e) => setFondoReserva(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="nc-dia">Día de Vencimiento (1-28)</Label>
          <Input
            id="nc-dia"
            type="number"
            min="1"
            max="28"
            value={diaVencimiento}
            onChange={(e) => setDiaVencimiento(e.target.value)}
          />
        </div>
      </div>

      <div>
        <Label htmlFor="nc-dir">Dirección (opcional)</Label>
        <Textarea
          id="nc-dir"
          value={direccion}
          onChange={(e) => setDireccion(e.target.value)}
          placeholder="Ej. Av. Francisco de Miranda, Caracas"
        />
      </div>

      <div className="flex flex-wrap justify-end gap-2.5 pt-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
            Cancelar
          </Button>
        )}
        <Button type="submit" variant="primary" disabled={saving}>
          <Plus className="h-4 w-4" />
          {saving ? "Creando..." : submitLabel}
        </Button>
      </div>
    </form>
  );
}

interface CrearCondominioModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: (condo: CondominioResumen) => void;
}

export function CrearCondominioModal({ open, onClose, onSuccess }: CrearCondominioModalProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Crear nuevo condominio"
      description="Configura los datos base para administrar un nuevo condominio con total aislamiento."
      maxWidthClass="max-w-xl"
    >
      <CrearCondominioForm
        onCancel={onClose}
        onSuccess={(condo) => {
          onClose();
          onSuccess?.(condo);
        }}
      />
    </Dialog>
  );
}
