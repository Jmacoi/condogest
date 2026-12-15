"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Building2,
  TrendingUp,
  AlertTriangle,
  Clock,
  Landmark,
  Search,
  Check,
  ArrowLeft,
  Keyboard,
} from "lucide-react";
import { FinancialStatusBadge, type FinancialStatus } from "@/components/ui/status-badge";
import { ResponsiveTable } from "@/components/ui/responsive-table";

interface FacturaDemo {
  id: string;
  unidad: string;
  propietario: string;
  periodo: string;
  alicuota: string;
  montoUsd: number;
  montoVes: number;
  estado: FinancialStatus;
  etiquetaEstado: string;
  referencia: string;
}

const TASA_BCV = 46.85;

const FACTURAS_DEMO: FacturaDemo[] = [
  {
    id: "AV-2026-041",
    unidad: "Torre A · 12-B",
    propietario: "María Elena Quintero",
    periodo: "Marzo 2026",
    alicuota: "1.45%",
    montoUsd: 142.5,
    montoVes: 142.5 * TASA_BCV,
    estado: "solvente",
    etiquetaEstado: "Pagado",
    referencia: "PM-849201",
  },
  {
    id: "AV-2026-042",
    unidad: "Torre A · 04-A",
    propietario: "Carlos Andrés Mendoza",
    periodo: "Marzo 2026",
    alicuota: "1.20%",
    montoUsd: 118.0,
    montoVes: 118.0 * TASA_BCV,
    estado: "pendiente",
    etiquetaEstado: "Por verificar",
    referencia: "TRF-009412",
  },
  {
    id: "AV-2026-043",
    unidad: "Torre B · 08-C",
    propietario: "Inversiones Los Palos Grandes",
    periodo: "Ene–Mar 2026",
    alicuota: "2.10%",
    montoUsd: 615.8,
    montoVes: 615.8 * TASA_BCV,
    estado: "moroso",
    etiquetaEstado: "Vencido (62d)",
    referencia: "Sin abono",
  },
  {
    id: "AV-2026-044",
    unidad: "Torre B · 02-A",
    propietario: "Lucía Fernández",
    periodo: "Marzo 2026",
    alicuota: "1.15%",
    montoUsd: 113.25,
    montoVes: 113.25 * TASA_BCV,
    estado: "solvente",
    etiquetaEstado: "Pagado",
    referencia: "ZELLE-4418",
  },
  {
    id: "AV-2026-045",
    unidad: "Torre C · PH-1",
    propietario: "Roberto Silva & Asoc.",
    periodo: "Marzo 2026",
    alicuota: "2.85%",
    montoUsd: 280.4,
    montoVes: 280.4 * TASA_BCV,
    estado: "informativo",
    etiquetaEstado: "Convenio activo",
    referencia: "CONV-2026-03",
  },
];

const AUDIT_CONTRASTE = [
  { combo: "#0F172A sobre #FFFFFF", uso: "Montos y texto principal", ratio: "17.8 : 1", nivel: "AAA", fg: "#0F172A", bg: "#FFFFFF" },
  { combo: "#475569 sobre #FFFFFF", uso: "Texto secundario / etiquetas", ratio: "7.5 : 1", nivel: "AAA", fg: "#475569", bg: "#FFFFFF" },
  { combo: "#FFFFFF sobre #2563EB", uso: "Botones primarios", ratio: "5.1 : 1", nivel: "AA", fg: "#FFFFFF", bg: "#2563EB" },
  { combo: "#64748B sobre #FFFFFF", uso: "Bordes de inputs / controles", ratio: "4.7 : 1", nivel: "AA", fg: "#64748B", bg: "#FFFFFF" },
  { combo: "#166534 sobre #DCFCE7", uso: "Badge: Solvente / Pagado", ratio: "6.9 : 1", nivel: "AA+", fg: "#166534", bg: "#DCFCE7" },
  { combo: "#92400E sobre #FEF3C7", uso: "Badge: Pendiente / Por verificar", ratio: "7.0 : 1", nivel: "AAA", fg: "#92400E", bg: "#FEF3C7" },
  { combo: "#991B1B sobre #FEE2E2", uso: "Badge: Moroso / Vencido", ratio: "7.4 : 1", nivel: "AAA", fg: "#991B1B", bg: "#FEE2E2" },
];

function fmtUsd(n: number) {
  return new Intl.NumberFormat("es-VE", { style: "currency", currency: "USD" }).format(n);
}

function fmtVes(n: number) {
  return `Bs. ${new Intl.NumberFormat("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
}

export default function PreviewDisenoPage() {
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<"todos" | FinancialStatus>("todos");
  const [unidadPago, setUnidadPago] = useState("Torre A · 04-A");
  const [montoPago, setMontoPago] = useState("118.00");
  const [referenciaPago, setReferenciaPago] = useState("");
  const [errorRef, setErrorRef] = useState<string | null>(null);
  const [registrado, setRegistrado] = useState(false);

  const filtradas = FACTURAS_DEMO.filter((f) => {
    const matchEstado = filtroEstado === "todos" || f.estado === filtroEstado;
    const q = busqueda.trim().toLowerCase();
    const matchTexto =
      !q ||
      f.unidad.toLowerCase().includes(q) ||
      f.propietario.toLowerCase().includes(q) ||
      f.referencia.toLowerCase().includes(q);
    return matchEstado && matchTexto;
  });

  function handleSimularPago(e: React.FormEvent) {
    e.preventDefault();
    if (!referenciaPago.trim()) {
      setErrorRef("Ingresa el número de referencia bancaria para conciliar.");
      setRegistrado(false);
      return;
    }
    setErrorRef(null);
    setRegistrado(true);
  }

  return (
    <div className="cg-canvas min-h-dvh">
      {/* Barra superior ejecutiva */}
      <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--surface-card)]/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-default)] text-white">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-base font-bold tracking-tight text-[var(--text-primary)]">
                  CondoGest
                </span>
                <FinancialStatusBadge status="informativo" label="Versión Preliminar · WCAG 2.1 AA/AAA" />
              </div>
              <p className="text-xs text-[var(--text-muted)]">
                Paleta PropTech / FinTech (60% #F4F6F9 · 30% #FFFFFF · 10% #2563EB)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <Link href="/dashboard" className="cg-btn-secondary">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver al Dashboard actual
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
        {/* Encabezado */}
        <section className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              Panel de Facturación y Cobranza
            </h1>
            <p className="text-sm text-[var(--text-muted)]">
              Res. Parque Ávila · Periodo Marzo 2026 · Moneda base USD con equivalencia BCV
            </p>
          </div>
          <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
            <Keyboard className="h-4 w-4 text-[var(--accent-default)]" aria-hidden="true" />
            Presiona <kbd className="rounded border border-[var(--border-interactive)] bg-[var(--surface-card)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-primary)]">Tab</kbd> para validar <code className="font-mono">:focus-visible</code>
          </p>
        </section>

        {/* 4 KPIs */}
        <section aria-label="Indicadores financieros" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="cg-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Recaudación del Mes
              </span>
              <TrendingUp className="h-4 w-4 text-[var(--success-text)]" aria-hidden="true" />
            </div>
            <p className="monto-financiero mt-2 text-2xl font-bold text-[var(--text-primary)]">
              $14,820.50
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <FinancialStatusBadge status="solvente" label="84.2% cobrado" />
              <span className="monto-financiero text-xs text-[var(--text-muted)]">Bs. 694.340,43</span>
            </div>
          </div>

          <div className="cg-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Morosidad Global
              </span>
              <AlertTriangle className="h-4 w-4 text-[var(--danger-text)]" aria-hidden="true" />
            </div>
            <p className="monto-financiero mt-2 text-2xl font-bold text-[var(--text-primary)]">
              15.8%
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <FinancialStatusBadge status="moroso" label="$2,780.00 vencido" />
            </div>
          </div>

          <div className="cg-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Pagos por Validar
              </span>
              <Clock className="h-4 w-4 text-[var(--warning-text)]" aria-hidden="true" />
            </div>
            <p className="monto-financiero mt-2 text-2xl font-bold text-[var(--text-primary)]">
              7
            </p>
            <div className="mt-2.5 flex items-center justify-between gap-2">
              <FinancialStatusBadge status="pendiente" label="Por verificar" />
              <span className="monto-financiero text-xs text-[var(--text-muted)]">$845.00</span>
            </div>
          </div>

          <div className="cg-card p-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Tasa Oficial BCV
              </span>
              <Landmark className="h-4 w-4 text-[var(--accent-default)]" aria-hidden="true" />
            </div>
            <p className="monto-financiero mt-2 text-2xl font-bold text-[var(--text-primary)]">
              Bs. {TASA_BCV.toFixed(2)}
            </p>
            <p className="mt-2.5 text-xs text-[var(--text-muted)]">
              Actualizada hoy · 09:00 AM
            </p>
          </div>
        </section>

        {/* Grid principal: Tabla de Facturación + Formulario rápido */}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Tabla financiera */}
          <section className="cg-card lg:col-span-2 overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-[var(--border-subtle)] p-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Estado de Cuenta por Unidad
                </h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Cifras alineadas con <code className="font-mono">tabular-nums</code> y estados con Color + Ícono + Etiqueta
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar unidad o ref..."
                    aria-label="Buscar unidad o referencia"
                    className="cg-input pl-9"
                  />
                </div>
                <select
                  value={filtroEstado}
                  onChange={(e) => setFiltroEstado(e.target.value as "todos" | FinancialStatus)}
                  aria-label="Filtrar por estado financiero"
                  className="cg-input w-auto cursor-pointer"
                >
                  <option value="todos">Todos los estados</option>
                  <option value="solvente">Solvente / Pagado</option>
                  <option value="pendiente">Pendiente / Por verificar</option>
                  <option value="moroso">Moroso / Vencido</option>
                  <option value="informativo">Informativo</option>
                </select>
              </div>
            </div>

            <div className="p-2 sm:p-3">
              <ResponsiveTable
                caption="Facturación y cobranza por unidad"
                className="focus-visible:outline-[var(--accent-default)]"
              >
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="px-4 py-3">Unidad / Propietario</th>
                    <th className="px-4 py-3 text-right">Alícuota</th>
                    <th className="px-4 py-3 text-right">Monto USD</th>
                    <th className="px-4 py-3 text-right">Equiv. VES</th>
                    <th className="px-4 py-3">Estado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filtradas.map((row) => (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-[var(--surface-subtle)]"
                    >
                      <td className="px-4 py-3.5">
                        <p className="font-semibold text-[var(--text-primary)]">{row.unidad}</p>
                        <p className="text-xs text-[var(--text-muted)]">
                          {row.propietario} · <span className="font-mono">{row.referencia}</span>
                        </p>
                      </td>
                      <td className="currency px-4 py-3.5 text-right text-xs font-medium text-[var(--text-muted)]">
                        {row.alicuota}
                      </td>
                      <td className="currency px-4 py-3.5 text-right font-semibold text-[var(--text-primary)]">
                        {fmtUsd(row.montoUsd)}
                      </td>
                      <td className="currency px-4 py-3.5 text-right text-xs text-[var(--text-muted)]">
                        {fmtVes(row.montoVes)}
                      </td>
                      <td className="px-4 py-3.5">
                        <FinancialStatusBadge status={row.estado} label={row.etiquetaEstado} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </ResponsiveTable>
            </div>
          </section>

          {/* Formulario rápido de carga de pago (prueba de bordes #64748B y :focus-visible) */}
          <section className="cg-card p-5">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">
              Registro Rápido de Pago
            </h2>
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              Inputs con borde interactivo <code className="font-mono">#64748B</code> (4.7:1) y foco por teclado optimizado.
            </p>

            <form onSubmit={handleSimularPago} className="mt-4 space-y-4" noValidate>
              <div>
                <label htmlFor="preview-unidad" className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
                  Unidad
                </label>
                <select
                  id="preview-unidad"
                  value={unidadPago}
                  onChange={(e) => setUnidadPago(e.target.value)}
                  className="cg-input cursor-pointer"
                >
                  {FACTURAS_DEMO.map((f) => (
                    <option key={f.id} value={f.unidad}>
                      {f.unidad} — {f.propietario}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="preview-monto" className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
                  Monto recibido (USD)
                </label>
                <input
                  id="preview-monto"
                  type="text"
                  inputMode="decimal"
                  value={montoPago}
                  onChange={(e) => setMontoPago(e.target.value)}
                  className="cg-input monto-financiero"
                />
              </div>

              <div>
                <label htmlFor="preview-ref" className="mb-1.5 block text-sm font-medium text-[var(--text-primary)]">
                  Número de referencia <span className="text-[var(--danger-text)]">*</span>
                </label>
                <input
                  id="preview-ref"
                  type="text"
                  placeholder="Ej. PM-904512"
                  value={referenciaPago}
                  onChange={(e) => {
                    setReferenciaPago(e.target.value);
                    if (errorRef) setErrorRef(null);
                  }}
                  aria-invalid={errorRef ? true : undefined}
                  aria-describedby={errorRef ? "preview-ref-error" : undefined}
                  className="cg-input font-mono"
                />
                {errorRef && (
                  <p id="preview-ref-error" role="alert" className="mt-1.5 text-xs font-medium text-[var(--danger-text)]">
                    {errorRef}
                  </p>
                )}
              </div>

              <div>
                <label htmlFor="preview-disabled" className="mb-1.5 block text-sm font-medium text-[var(--text-muted)]">
                  Tasa BCV aplicada (solo lectura)
                </label>
                <input
                  id="preview-disabled"
                  type="text"
                  disabled
                  value={`Bs. ${TASA_BCV.toFixed(2)} / USD`}
                  className="cg-input monto-financiero"
                />
              </div>

              <div className="flex flex-wrap gap-2.5 pt-1">
                <button type="submit" className="cg-btn-primary flex-1">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  Aprobar Pago
                </button>
                <button type="button" disabled className="cg-btn-primary">
                  Deshabilitado
                </button>
              </div>

              {registrado && (
                <div
                  role="status"
                  className="rounded-xl bg-[var(--success-bg)] px-3.5 py-2.5 text-xs font-semibold text-[var(--success-text)]"
                >
                  Pago de ${montoPago} para {unidadPago} (Ref. {referenciaPago}) listo para conciliar.
                </div>
              )}
            </form>
          </section>
        </div>

        {/* Auditoría visual de contraste WCAG 2.1 */}
        <section className="cg-card p-5">
          <h2 className="text-base font-semibold text-[var(--text-primary)]">
            Auditoría de Contraste Aplicada (WCAG 2.1 AA / AAA)
          </h2>
          <p className="mt-1 text-xs text-[var(--text-muted)]">
            Verificación en vivo de las combinaciones de la guía de diseño.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {AUDIT_CONTRASTE.map((item) => (
              <div
                key={item.combo}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3"
              >
                <div
                  className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] px-3 py-2 text-xs font-semibold"
                  style={{ backgroundColor: item.bg, color: item.fg }}
                >
                  <span>Aa 123.45</span>
                  <span className="monto-financiero">{item.ratio}</span>
                </div>
                <p className="mt-2 text-xs font-semibold text-[var(--text-primary)]">{item.uso}</p>
                <p className="mt-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                  {item.combo} · <strong>{item.nivel}</strong>
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
