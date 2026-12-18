"use client";

import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building,
  Calculator,
  Check,
  CheckCircle2,
  Landmark,
  Layers,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole } from "@/lib/format";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Badge } from "@/components/ui/badge";

const FEATURES = [
  {
    icon: RefreshCw,
    title: "Multimoneda BCV automática",
    description:
      "Sincronización diaria de tasas USD y EUR del BCV con conversión exacta en bolívares y respaldo histórico por fecha de pago.",
  },
  {
    icon: CheckCircle2,
    title: "Conciliación y aplicación FIFO",
    description:
      "Valida comprobantes de Pago Móvil, Zelle o transferencias en segundos; el sistema liquida automáticamente las cuotas más antiguas.",
  },
  {
    icon: Calculator,
    title: "Prorrateo exacto por alícuotas",
    description:
      "Emite avisos mensuales y cuotas extraordinarias con precisión decimal, fondo de reserva configurable y saldos a favor.",
  },
  {
    icon: Smartphone,
    title: "Portal del Residente 24/7",
    description:
      "Cada propietario consulta su estado de cuenta, descarga recibos, reporta pagos, reserva áreas comunes y registra averías.",
  },
  {
    icon: MessageCircle,
    title: "Cobranza por WhatsApp y correo",
    description:
      "Envía recordatorios claros con el monto en moneda base y su equivalente actualizado en bolívares sin hojas de cálculo.",
  },
  {
    icon: ShieldCheck,
    title: "Auditoría inmutable y multi-edificio",
    description:
      "Control de acceso por roles (Administrador, Junta, Residente), bitácora completa de movimientos y gestión multi-condominio.",
  },
] as const;

const PLANS = [
  {
    code: "starter",
    name: "Emprendedor / Pequeño",
    units: "Hasta 25 inmuebles",
    price: "$15",
    period: "/mes",
    featured: false,
    ctaLabel: "Probar gratis",
    ctaHref: "/registro",
    highlights: [
      "Facturación y alícuotas automáticas",
      "Tasas BCV diarias y pagos FIFO",
      "Portal del Residente incluido",
      "Cobranza por correo y WhatsApp",
    ],
  },
  {
    code: "residencial",
    name: "Residencial",
    units: "Hasta 80 inmuebles",
    price: "$35",
    period: "/mes",
    featured: false,
    ctaLabel: "Probar gratis",
    ctaHref: "/registro",
    highlights: [
      "Todo lo del plan Emprendedor",
      "Tesorería, bancos y fondo de reserva",
      "Gestión de áreas comunes y votaciones",
      "Reportes financieros en PDF y Excel",
    ],
  },
  {
    code: "comercial",
    name: "Torre / Comercial",
    units: "Hasta 200 inmuebles",
    price: "$70",
    period: "/mes",
    featured: true,
    ctaLabel: "Empezar demo",
    ctaHref: "/registro",
    highlights: [
      "Todo lo del plan Residencial",
      "Proveedores, CxP y nómina de personal",
      "Presupuesto anual y convenios de pago",
      "Estadísticas ejecutivas personalizables",
    ],
  },
  {
    code: "enterprise",
    name: "Administradora / Enterprise",
    units: "Inmuebles ilimitados",
    price: "A medida",
    period: "",
    featured: false,
    ctaLabel: "Solicitar evaluación",
    ctaHref: "/registro",
    highlights: [
      "Cartera multi-condominio centralizada",
      "Roles de equipo y auditoría avanzada",
      "Acompañamiento de migración de datos",
      "Soporte prioritario dedicado",
    ],
  },
] as const;

export default function LandingPage() {
  const { user, loading, activeMembresia } = useAuth();
  const dashboardHref =
    user && (user.membresias.length === 0 || isAdminRole(activeMembresia?.rol))
      ? "/dashboard"
      : "/portal";

  return (
    <div className="min-h-dvh bg-[var(--neu-bg)] text-[var(--neu-text-primary)]">
      {/* Navegación superior */}
      <div className="sticky top-0 z-30 bg-[var(--neu-bg)] px-3.5 pt-3 pb-1 sm:px-6 lg:px-8 lg:pt-4">
        <header className="mx-auto flex min-h-16 max-w-6xl items-center justify-between gap-3 px-3.5 py-2.5 neu-surface sm:px-5">
          <Link href="/" className="flex items-center gap-3 min-w-0 rounded-2xl">
            <BrandMark size="sm" variant="subtle" />
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight leading-tight text-[var(--neu-text-primary)]">
                CondoGest
              </p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--neu-text-muted)]">
                Gestión Patrimonial
              </p>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--neu-text-secondary)]" aria-label="Secciones principales">
            <a href="#perfiles" className="hover:text-[var(--neu-accent)] transition-colors">
              Para quién es
            </a>
            <a href="#funcionalidades" className="hover:text-[var(--neu-accent)] transition-colors">
              Funcionalidades
            </a>
            <a href="#planes" className="hover:text-[var(--neu-accent)] transition-colors">
              Planes
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            {!loading && user ? (
              <Link href={dashboardHref} className="neu-button neu-button--primary min-h-0 h-11 px-4 text-xs sm:text-sm">
                <span>Ir a mi panel</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden sm:inline-flex neu-button min-h-0 h-11 px-4 text-sm"
                >
                  Iniciar sesión
                </Link>
                <Link
                  href="/registro"
                  className="neu-button neu-button--primary min-h-0 h-11 px-3.5 sm:px-4 text-xs sm:text-sm"
                >
                  <span>Probar Demo</span>
                  <ArrowRight className="h-4 w-4 shrink-0 hidden sm:inline" aria-hidden="true" />
                </Link>
              </>
            )}
          </div>
        </header>
      </div>

      <main className="mx-auto max-w-6xl px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pt-14 space-y-20">
        {/* Hero */}
        <section className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="lg:col-span-6 space-y-6">
            <div className="neu-pressed inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs font-semibold">
              <span className="h-2 w-2 rounded-full bg-[var(--neu-brass)]" aria-hidden="true" />
              <span className="neu-text-brass">PropTech &amp; FinTech · Multimoneda BCV</span>
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-[var(--neu-text-primary)] sm:text-4xl lg:text-[2.75rem] lg:leading-[1.12]">
              Administración de condominios con rigor financiero y cercanía humana.
            </h1>

            <p className="text-base leading-relaxed text-[var(--neu-text-secondary)] sm:text-lg">
              Diseñado tanto para <strong className="font-semibold text-[var(--neu-text-primary)]">administradoras profesionales</strong> como para{" "}
              <strong className="font-semibold text-[var(--neu-text-primary)]">juntas de condominio</strong>. Controla alícuotas,
              conciliación bancaria FIFO, tasas BCV y comunicación con residentes desde una sola plataforma.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {!loading && user ? (
                <Link href={dashboardHref} className="neu-button neu-button--primary text-sm">
                  <span>Abrir mi panel</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link href="/registro" className="neu-button neu-button--primary text-sm">
                    <span>Crear cuenta demo gratis</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                  <Link href="/login" className="neu-button text-sm sm:hidden">
                    Iniciar sesión
                  </Link>
                  <Link href="/unirse" className="neu-button text-sm">
                    Soy residente · Unirme
                  </Link>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs font-medium text-[var(--neu-text-muted)]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[var(--neu-success)]" aria-hidden="true" />
                Condominio demo listo al instante
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[var(--neu-success)]" aria-hidden="true" />
                Sin tarjeta para comenzar
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="h-3.5 w-3.5 text-[var(--neu-success)]" aria-hidden="true" />
                Modo Día y Noche descansado
              </span>
            </div>
          </div>

          {/* Vista previa esculpida del producto */}
          <div className="lg:col-span-6">
            <div className="neu-surface overflow-hidden p-4 sm:p-5 space-y-4">
              {/* Barra interna tipo app */}
              <div className="neu-sidebar rounded-2xl px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandMark size="sm" variant="sidebar" className="h-8 w-8 rounded-xl" />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--neu-text-primary)] truncate">
                      Res. Altamira Park · 48 Apts
                    </p>
                    <p className="text-[11px] text-[var(--neu-text-secondary)] truncate">
                      Panel Ejecutivo · Multimoneda USD/VES
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full px-2.5 py-1 text-[11px] font-semibold bg-[var(--neu-surface-subtle)] text-[var(--neu-accent)]">
                  BCV Activa
                </span>
              </div>

              {/* KPIs de muestra */}
              <div className="grid grid-cols-2 gap-3">
                <div className="neu-subtle p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--neu-text-secondary)]">
                    <span>Recaudado del Mes</span>
                    <Landmark className="h-3.5 w-3.5 text-[var(--neu-brass-text)]" aria-hidden="true" />
                  </div>
                  <p className="text-xl font-bold font-mono tabular-nums text-[var(--neu-accent)]">
                    $&nbsp;12.480,00
                  </p>
                  <p className="text-[11px] font-semibold text-[var(--neu-success)]">
                    +14,2% vs mes anterior
                  </p>
                </div>

                <div className="neu-subtle p-3.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-[var(--neu-text-secondary)]">
                    <span>Fondo de Reserva</span>
                    <Layers className="h-3.5 w-3.5 text-[var(--neu-accent)]" aria-hidden="true" />
                  </div>
                  <p className="text-xl font-bold font-mono tabular-nums text-[var(--neu-text-primary)]">
                    $&nbsp;28.950,00
                  </p>
                  <div className="neu-pressed h-2 w-full rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: "84%",
                        background: "linear-gradient(90deg, var(--neu-primary-bg), var(--neu-brass))",
                      }}
                    />
                  </div>
                </div>
              </div>

              {/* Movimientos recientes simulados */}
              <div className="neu-pressed rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs font-semibold text-[var(--neu-text-secondary)]">
                  <span>Conciliación FIFO reciente</span>
                  <span className="font-mono text-[11px] text-[var(--neu-text-muted)]">USD · Bs.</span>
                </div>
                <div className="divide-y divide-[var(--neu-border-muted)] text-xs">
                  <div className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--neu-text-primary)] truncate">Torre A · Apt 4B</p>
                      <p className="text-[11px] text-[var(--neu-text-muted)] truncate">Pago Móvil · Cuota mensual</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-semibold tabular-nums">$&nbsp;185,00</span>
                      <Badge variant="warning">Por verificar</Badge>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--neu-text-primary)] truncate">Torre A · PH-1</p>
                      <p className="text-[11px] text-[var(--neu-text-muted)] truncate">Zelle · Cuota + Fondo</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-semibold tabular-nums">$&nbsp;340,00</span>
                      <Badge variant="success">Conciliado</Badge>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-[var(--neu-text-primary)] truncate">Torre B · Apt 7C</p>
                      <p className="text-[11px] text-[var(--neu-text-muted)] truncate">Efectivo USD · Al día</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono font-semibold tabular-nums">$&nbsp;160,00</span>
                      <Badge variant="success">Conciliado</Badge>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Para quién es */}
        <section id="perfiles" className="scroll-mt-24 space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest neu-text-brass">
              Dos mundos, una sola herramienta
            </p>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Escala desde un edificio pequeño hasta una cartera completa
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            <article className="neu-surface p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="neu-pressed flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
                  <Building className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[var(--neu-text-primary)]">
                    Administradoras Profesionales
                  </h3>
                  <p className="text-xs text-[var(--neu-text-secondary)]">
                    Control financiero y operativo para múltiples edificios
                  </p>
                </div>
              </div>
              <ul className="space-y-2 text-sm text-[var(--neu-text-secondary)]">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Cambio instantáneo entre condominios con aislamiento estricto de datos.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Tesorería, cuentas por pagar a proveedores, nómina y presupuesto anual.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Reportes ejecutivos, aging de morosidad y bitácora de auditoría completa.</span>
                </li>
              </ul>
            </article>

            <article className="neu-surface p-6 space-y-4">
              <div className="flex items-center gap-3">
                <div className="neu-pressed flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--neu-brass-text)]">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-[var(--neu-text-primary)]">
                    Juntas de Condominio
                  </h3>
                  <p className="text-xs text-[var(--neu-text-secondary)]">
                    Claridad, transparencia y menos horas cuadrando recibos
                  </p>
                </div>
              </div>
              <ul className="space-y-2 text-sm text-[var(--neu-text-secondary)]">
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Adiós a las hojas de cálculo: carga gastos y emite avisos en minutos.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Cada vecino revisa su saldo y reporta pagos desde su teléfono 24/7.</span>
                </li>
                <li className="flex items-start gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                  <span>Cartelera digital, actas, votaciones, reservas y seguimiento de averías.</span>
                </li>
              </ul>
            </article>
          </div>
        </section>

        {/* Funcionalidades */}
        <section id="funcionalidades" className="scroll-mt-24 space-y-6">
          <div className="max-w-2xl space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest neu-text-brass">
              Capacidades clave
            </p>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              Todo el ciclo financiero y comunitario en un mismo lugar
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <article key={feat.title} className="neu-surface p-5 space-y-3">
                  <div className="neu-pressed flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--neu-text-primary)]">{feat.title}</h3>
                  <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)]">
                    {feat.description}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Planes Comerciales */}
        <section id="planes" className="scroll-mt-24 space-y-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <p className="text-xs font-bold uppercase tracking-widest neu-text-brass">
                Planes transparentes
              </p>
              <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                Elige el plan según el tamaño de tu condominio
              </h2>
            </div>
            <p className="text-sm text-[var(--neu-text-secondary)]">
              Todos los planes incluyen un entorno demo inmediato para evaluar sin compromiso.
            </p>
          </div>

          <div className="grid gap-5 pt-2 sm:grid-cols-2 xl:grid-cols-4">
            {PLANS.map((plan) => (
              <article
                key={plan.code}
                className={`neu-surface relative flex flex-col justify-between p-5 space-y-5 ${
                  plan.featured ? "border-2 border-[var(--neu-brass)]" : ""
                }`}
              >
                {plan.featured && (
                  <span className="absolute -top-3 right-5 inline-flex items-center rounded-full border border-[var(--neu-brass)] bg-[var(--neu-bg)] px-2.5 py-0.5 text-[11px] font-semibold neu-text-brass shadow-[var(--neu-elevation-sm)]">
                    Recomendado
                  </span>
                )}
                <div className="space-y-4">
                  <div className="min-h-[44px]">
                    <h3 className="text-base font-bold leading-snug text-[var(--neu-text-primary)]">
                      {plan.name}
                    </h3>
                    <p className="text-xs font-medium text-[var(--neu-text-muted)] mt-0.5">
                      {plan.units}
                    </p>
                  </div>

                  <div className="flex items-baseline gap-1 min-h-[38px]">
                    <span className="text-3xl font-bold tracking-tight font-mono tabular-nums text-[var(--neu-text-primary)]">
                      {plan.price}
                    </span>
                    {plan.period && (
                      <span className="text-xs font-medium text-[var(--neu-text-secondary)]">
                        {plan.period}
                      </span>
                    )}
                  </div>

                  <ul className="space-y-2 text-xs leading-relaxed text-[var(--neu-text-secondary)]">
                    {plan.highlights.map((h) => (
                      <li key={h} className="flex items-start gap-2">
                        <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <Link
                  href={plan.ctaHref}
                  className={`neu-button w-full text-xs sm:text-sm ${
                    plan.featured ? "neu-button--primary" : ""
                  }`}
                >
                  {plan.ctaLabel}
                </Link>
              </article>
            ))}
          </div>
        </section>
      </main>

      {/* Footer institucional Grafito */}
      <footer className="neu-sidebar mt-8 border-t border-[var(--neu-border-muted)]">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 sm:px-6 md:flex-row md:items-center md:justify-between lg:px-8">
          <div className="flex items-center gap-3">
            <BrandMark size="sm" variant="sidebar" />
            <div>
              <p className="text-base font-bold text-[var(--neu-text-primary)]">CondoGest</p>
              <p className="text-xs text-[var(--neu-text-secondary)]">
                Plataforma SaaS de gestión patrimonial, facturación BCV y cobranza de condominios.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs font-semibold text-[var(--neu-text-secondary)]">
            <a href="#funcionalidades" className="hover:text-[var(--neu-accent)] transition-colors">
              Funcionalidades
            </a>
            <a href="#planes" className="hover:text-[var(--neu-accent)] transition-colors">
              Planes
            </a>
            <Link href="/login" className="hover:text-[var(--neu-accent)] transition-colors">
              Iniciar sesión
            </Link>
            <Link href="/registro" className="hover:text-[var(--neu-accent)] transition-colors">
              Probar Demo
            </Link>
            <Link href="/unirse" className="hover:text-[var(--neu-accent)] transition-colors">
              Portal Residente
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
