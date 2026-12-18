"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building,
  Check,
  Copy,
  Landmark,
  Layers,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole } from "@/lib/format";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Badge } from "@/components/ui/badge";

const ROTATING_WORDS = ["sistema", "panel", "flujo", "control"] as const;

const MARQUEE_ITEMS = [
  { title: "Multimoneda BCV", sub: "USD · EUR · VES diario" },
  { title: "Conciliación FIFO", sub: "Liquidación automática" },
  { title: "Alícuotas exactas", sub: "Precisión decimal" },
  { title: "Portal Residente", sub: "Recibos y pagos 24/7" },
  { title: "Cobranza WhatsApp", sub: "Recordatorios claros" },
  { title: "Multi-condominio", sub: "Aislamiento por edificio" },
  { title: "Auditoría inmutable", sub: "Trazabilidad completa" },
] as const;

const CAPABILITIES = [
  {
    index: "01",
    title: "Facturación y Multimoneda BCV",
    description:
      "Sincronización diaria de tasas USD y EUR del BCV con respaldo histórico por fecha de pago. Prorrateo exacto por alícuotas, cuotas extraordinarias y fondo de reserva configurable sin hojas de cálculo.",
    tag: "Precisión Decimal",
    metricLabel: "Tasa BCV sincronizada",
    metricValue: "USD / EUR → VES",
    detail: "Cálculo oficial inmutable en backend",
  },
  {
    index: "02",
    title: "Conciliación Bancaria y Aplicación FIFO",
    description:
      "Valida comprobantes de Pago Móvil, Zelle, efectivo o transferencias desde una sola bandeja. Al aprobar un pago, CondoGest liquida automáticamente las cuotas más antiguas y registra cualquier saldo a favor.",
    tag: "Cero descuadres",
    metricLabel: "Orden de aplicación",
    metricValue: "FIFO automático",
    detail: "Recibos emitidos y conciliados en 1 clic",
  },
  {
    index: "03",
    title: "Portal del Residente y Comunidad 24/7",
    description:
      "Cada propietario consulta su estado de cuenta en tiempo real, descarga avisos en PDF, reporta pagos con comprobante, reserva áreas comunes, participa en votaciones y reporta averías.",
    tag: "Transparencia total",
    metricLabel: "Autoservicio vecinal",
    metricValue: "24/7 desde móvil",
    detail: "Menos consultas repetitivas por chat",
  },
  {
    index: "04",
    title: "Tesorería, Proveedores y Multi-Condominio",
    description:
      "Administra desde una junta pequeña hasta decenas de edificios con aislamiento estricto. Controla cuentas bancarias, cuentas por pagar a proveedores, nómina de personal, presupuesto anual y auditoría.",
    tag: "Escala empresarial",
    metricLabel: "Arquitectura SaaS",
    metricValue: "Multi-edificio",
    detail: "Roles Administrador, Junta y Residente",
  },
] as const;

const PROCESS_STEPS = [
  {
    roman: "I",
    code: "01 / 03",
    title: "Configura tu edificio y alícuotas",
    summary:
      "Importa tus unidades, torres, propietarios y porcentajes de alícuota en minutos — o prueba todo al instante con nuestro condominio demo precargado.",
    bullets: [
      "Estructura por torres, pisos, zonas o locales comerciales",
      "Verificación automática de suma de alícuotas al 100%",
      "Invitación masiva de vecinos con código o enlace directo",
    ],
    previewTitle: "Directorio y Alícuotas",
    previewBadge: "100,00000% cuadrado",
    previewRows: [
      { left: "Torre A · 24 unidades", right: "50,00%" },
      { left: "Torre B · 24 unidades", right: "50,00%" },
      { left: "Fondo de Reserva", right: "10,00%" },
    ],
  },
  {
    roman: "II",
    code: "02 / 03",
    title: "Carga gastos y emite avisos BCV",
    summary:
      "Registra la relación mensual (o clona el mes anterior en 1 clic). CondoGest prorratea cada rubro con precisión decimal y calcula el equivalente actualizado en bolívares.",
    bullets: [
      "Soporte para gastos ordinarios, extraordinarios y por torre",
      "Tasa BCV diaria USD y EUR vinculada automáticamente",
      "Emisión simultánea de avisos PDF y notificación por correo",
    ],
    previewTitle: "Emisión de Periodo",
    previewBadge: "48 avisos emitidos",
    previewRows: [
      { left: "Gastos operativos del mes", right: "$ 4.820,00" },
      { left: "Aporte Fondo de Reserva (10%)", right: "$ 482,00" },
      { left: "Total facturado (USD)", right: "$ 5.302,00" },
    ],
  },
  {
    roman: "III",
    code: "03 / 03",
    title: "Concilia pagos FIFO y cobra sin fricción",
    summary:
      "Los residentes suben su comprobante desde el portal. Tú verificas y apruebas en segundos mientras el sistema actualiza solvencia, tesorería y alertas de morosidad.",
    bullets: [
      "Liquidación FIFO automática a las cuotas más antiguas",
      "Recordatorios de cobranza por WhatsApp con monto en Bs. y USD",
      "Balance mensual en PDF listo para asambleas de copropietarios",
    ],
    previewTitle: "Bandeja de Conciliación",
    previewBadge: "Aplicación FIFO activa",
    previewRows: [
      { left: "Apto 4B · Pago Móvil", right: "$ 185,00" },
      { left: "PH-1 · Zelle (USD)", right: "$ 340,00" },
      { left: "Recaudación efectiva", right: "86,4%" },
    ],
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
    ctaHref: "#contacto",
    highlights: [
      "Cartera multi-condominio centralizada",
      "Roles de equipo y auditoría avanzada",
      "Acompañamiento de migración de datos",
      "Soporte prioritario dedicado",
    ],
  },
] as const;

const CONTACT_EMAIL = "contacto@condogest.app";

export default function LandingPage() {
  const { user, loading, activeMembresia } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [wordIdx, setWordIdx] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [copiedEmail, setCopiedEmail] = useState(false);

  const dashboardHref =
    user && (user.membresias.length === 0 || isAdminRole(activeMembresia?.rol))
      ? "/dashboard"
      : "/portal";

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;
    const id = window.setInterval(() => {
      setWordIdx((prev) => (prev + 1) % ROTATING_WORDS.length);
    }, 3200);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq?.matches) return;
    const id = window.setInterval(() => {
      setActiveStep((prev) => (prev + 1) % PROCESS_STEPS.length);
    }, 6000);
    return () => window.clearInterval(id);
  }, [activeStep]);

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2400);
    } catch {
      setCopiedEmail(false);
    }
  }

  const currentStep = PROCESS_STEPS[activeStep];

  return (
    <div id="inicio" className="min-h-dvh bg-[var(--neu-bg)] text-[var(--neu-text-primary)]">
      {/* Navbar con transición suave a cápsula flotante al hacer scroll */}
      <div
        className={`sticky top-0 z-30 transition-all duration-300 ${
          scrolled
            ? "bg-[var(--neu-bg)]/95 px-3.5 pt-3 pb-1.5 backdrop-blur-xs sm:px-6 lg:px-8"
            : "bg-transparent px-3.5 pt-3 pb-1 sm:px-6 lg:px-8 lg:pt-4"
        }`}
      >
        <header
          className={`mx-auto flex min-h-16 items-center justify-between gap-3 transition-all duration-300 ${
            scrolled
              ? "max-w-5xl neu-surface px-3.5 py-2 sm:px-5"
              : "max-w-6xl border-b border-[var(--neu-border-muted)] px-1 py-2.5 sm:px-2"
          }`}
        >
          <a href="#inicio" className="flex items-center gap-3 min-w-0 rounded-2xl">
            <BrandMark size="sm" variant={scrolled ? "subtle" : "surface"} />
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight leading-tight text-[var(--neu-text-primary)]">
                CondoGest
              </p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--neu-text-muted)]">
                Gestión Patrimonial
              </p>
            </div>
          </a>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--neu-text-secondary)]"
            aria-label="Secciones principales"
          >
            <a href="#capacidades" className="hover:text-[var(--neu-accent)] transition-colors">
              Capacidades
            </a>
            <a href="#proceso" className="hover:text-[var(--neu-accent)] transition-colors">
              Proceso
            </a>
            <a href="#planes" className="hover:text-[var(--neu-accent)] transition-colors">
              Planes
            </a>
            <a href="#contacto" className="hover:text-[var(--neu-accent)] transition-colors">
              Contacto
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            {!loading && user ? (
              <Link
                href={dashboardHref}
                className="neu-button neu-button--primary min-h-0 h-11 px-4 text-xs sm:text-sm"
              >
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

      <main>
        {/* HERO EDITORIAL CON RETÍCULA ARQUITECTÓNICA */}
        <section className="relative overflow-hidden cg-arch-grid">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                "radial-gradient(ellipse at 50% 35%, transparent 35%, var(--neu-bg) 88%)",
            }}
          />

          <div className="relative mx-auto max-w-6xl px-4 pb-12 pt-10 sm:px-6 lg:px-8 lg:pb-16 lg:pt-16">
            <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
              <div className="lg:col-span-6 space-y-6">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
                  — Plataforma PropTech &amp; FinTech · Multimoneda BCV
                </p>

                <h1 className="text-4xl font-bold tracking-tight text-[var(--neu-text-primary)] sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
                  Administración de condominios en un solo{" "}
                  <span
                    key={ROTATING_WORDS[wordIdx]}
                    className="inline-block border-b-[3px] border-[var(--neu-brass)] pb-0.5 text-[var(--neu-accent)] transition-opacity duration-300"
                  >
                    {ROTATING_WORDS[wordIdx]}
                  </span>
                  .
                </h1>

                <p className="max-w-xl text-base leading-relaxed text-[var(--neu-text-secondary)] sm:text-lg">
                  Diseñado para{" "}
                  <strong className="font-semibold text-[var(--neu-text-primary)]">
                    administradoras profesionales
                  </strong>{" "}
                  y{" "}
                  <strong className="font-semibold text-[var(--neu-text-primary)]">
                    juntas de condominio
                  </strong>
                  . Controla alícuotas, conciliación bancaria FIFO, tasas BCV diarias y el portal de
                  residentes con rigor financiero y cercanía humana.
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
                    Sin tarjeta para probar
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-success)]" aria-hidden="true" />
                    Modo Día y Noche descansado
                  </span>
                </div>
              </div>

              {/* Maqueta esculpida del Panel Ejecutivo */}
              <div className="lg:col-span-6">
                <div className="neu-surface overflow-hidden p-4 sm:p-5 space-y-4">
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

                  <div className="neu-pressed rounded-2xl p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-semibold text-[var(--neu-text-secondary)]">
                      <span>Conciliación FIFO reciente</span>
                      <span className="font-mono text-[11px] text-[var(--neu-text-muted)]">USD · Bs.</span>
                    </div>
                    <div className="divide-y divide-[var(--neu-border-muted)] text-xs">
                      <div className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--neu-text-primary)] truncate">
                            Torre A · Apt 4B
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-muted)] truncate">
                            Pago Móvil · Cuota mensual
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-semibold tabular-nums">$&nbsp;185,00</span>
                          <Badge variant="warning">Por verificar</Badge>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--neu-text-primary)] truncate">
                            Torre A · PH-1
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-muted)] truncate">
                            Zelle · Cuota + Fondo
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono font-semibold tabular-nums">$&nbsp;340,00</span>
                          <Badge variant="success">Conciliado</Badge>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2">
                        <div className="min-w-0">
                          <p className="font-semibold text-[var(--neu-text-primary)] truncate">
                            Torre B · Apt 7C
                          </p>
                          <p className="text-[11px] text-[var(--neu-text-muted)] truncate">
                            Efectivo USD · Al día
                          </p>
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
            </div>
          </div>

          {/* Cinta horizontal continua de capacidades (estilo editorial Lumi) */}
          <div className="relative border-y border-[var(--neu-border-muted)] bg-[var(--neu-surface-subtle)]/70 py-4 overflow-hidden">
            <div className="cg-marquee-track" aria-label="Capacidades de la plataforma">
              {[0, 1].map((dup) => (
                <div key={dup} className="flex items-center gap-10 pr-10" aria-hidden={dup === 1}>
                  {MARQUEE_ITEMS.map((item) => (
                    <div key={`${dup}-${item.title}`} className="flex items-baseline gap-2.5 shrink-0">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--neu-brass)] self-center" />
                      <span className="text-base font-bold tracking-tight text-[var(--neu-text-primary)]">
                        {item.title}
                      </span>
                      <span className="font-mono text-xs text-[var(--neu-text-muted)]">
                        {item.sub}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CAPACIDADES EN FILAS EDITORIALES NUMERADAS (01 - 04) */}
        <section id="capacidades" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-2 mb-12">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
              — Capacidades
            </p>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl leading-tight">
              <span className="text-[var(--neu-text-primary)]">Todo lo que tu condominio necesita.</span>{" "}
              <span className="text-[var(--neu-text-muted)]">Bajo un mismo techo.</span>
            </h2>
          </div>

          <div className="divide-y divide-[var(--neu-border-muted)] border-y border-[var(--neu-border-muted)]">
            {CAPABILITIES.map((cap) => (
              <article
                key={cap.index}
                className="grid items-center gap-6 py-8 lg:grid-cols-12 lg:gap-10"
              >
                <div className="lg:col-span-7 flex items-start gap-5">
                  <span className="font-mono text-sm font-semibold neu-text-brass pt-1 shrink-0">
                    {cap.index}
                  </span>
                  <div className="space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h3 className="text-xl font-bold tracking-tight text-[var(--neu-text-primary)]">
                        {cap.title}
                      </h3>
                      <span className="neu-pressed rounded-full px-2.5 py-0.5 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                        {cap.tag}
                      </span>
                    </div>
                    <p className="text-sm sm:text-base leading-relaxed text-[var(--neu-text-secondary)]">
                      {cap.description}
                    </p>
                  </div>
                </div>

                <div className="lg:col-span-5">
                  <div className="neu-surface p-4 sm:p-5 flex items-center justify-between gap-4">
                    <div className="min-w-0 space-y-1">
                      <p className="font-mono text-[11px] uppercase tracking-wider text-[var(--neu-text-muted)]">
                        {cap.metricLabel}
                      </p>
                      <p className="text-lg font-bold tracking-tight text-[var(--neu-accent)]">
                        {cap.metricValue}
                      </p>
                      <p className="text-xs text-[var(--neu-text-secondary)]">{cap.detail}</p>
                    </div>
                    <div className="neu-pressed flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl font-mono text-xs font-bold neu-text-brass">
                      {cap.index}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>

          {/* Dos perfiles objetivo */}
          <div className="mt-14 grid gap-6 md:grid-cols-2">
            <article className="neu-surface p-6 space-y-3">
              <div className="flex items-center gap-3">
                <div className="neu-pressed flex h-11 w-11 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
                  <Building className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                    Para Administradoras Profesionales
                  </h3>
                  <p className="text-xs text-[var(--neu-text-secondary)]">
                    Cartera multi-edificio, nómina, proveedores y auditoría inmutable
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)]">
                Cambia entre edificios al instante con aislamiento estricto de datos, reportes
                consolidados y control de roles para todo tu equipo contable.
              </p>
            </article>

            <article className="neu-surface p-6 space-y-3">
              <div className="flex items-center gap-3">
                <div className="neu-pressed flex h-11 w-11 items-center justify-center rounded-2xl neu-text-brass">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                    Para Juntas de Condominio
                  </h3>
                  <p className="text-xs text-[var(--neu-text-secondary)]">
                    Claridad, transparencia y menos horas cuadrando recibos
                  </p>
                </div>
              </div>
              <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)]">
                Emite avisos en minutos sin pelearte con Excel, envía recordatorios por WhatsApp y
                dale a cada vecino acceso 24/7 a su estado de cuenta y recibos.
              </p>
            </article>
          </div>
        </section>

        {/* BLOQUE OSCURO INTERACTIVO: PROCESO EN 3 PASOS (Banda Grafito a ancho completo) */}
        <section id="proceso" className="scroll-mt-20 neu-sidebar cg-diag-grid border-y border-[var(--neu-border-muted)]">
          <div className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8">
            <div className="max-w-2xl space-y-2 mb-12">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] text-[var(--neu-accent)]">
                — Proceso
              </p>
              <h2 className="text-3xl font-bold tracking-tight text-[var(--neu-text-primary)] sm:text-4xl">
                De hojas de cálculo a control total en tres pasos.
              </h2>
            </div>

            <div className="grid items-stretch gap-8 lg:grid-cols-12">
              {/* Acordeón clickeable / auto-avanzable */}
              <div className="lg:col-span-6 flex flex-col gap-3" role="tablist" aria-label="Pasos del proceso">
                {PROCESS_STEPS.map((step, idx) => {
                  const isActive = idx === activeStep;
                  return (
                    <button
                      key={step.roman}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveStep(idx)}
                      className={`relative overflow-hidden rounded-2xl p-5 text-left transition-all cursor-pointer ${
                        isActive
                          ? "neu-pressed border border-[var(--neu-accent)]/40"
                          : "border border-[var(--neu-border-muted)] bg-[var(--neu-surface-subtle)]/40 hover:bg-[var(--neu-surface-subtle)]"
                      }`}
                    >
                      <div className="flex items-start gap-4">
                        <span
                          className={`font-mono text-sm font-bold pt-0.5 ${
                            isActive ? "text-[var(--neu-accent)]" : "text-[var(--neu-text-secondary)]"
                          }`}
                        >
                          {step.roman}
                        </span>
                        <div className="min-w-0 space-y-1.5">
                          <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                            {step.title}
                          </h3>
                          <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)]">
                            {step.summary}
                          </p>
                        </div>
                      </div>

                      {isActive && (
                        <span
                          key={`bar-${activeStep}`}
                          aria-hidden="true"
                          className="cg-step-bar absolute bottom-0 left-0 h-[2.5px] w-full bg-[var(--neu-accent)]"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Tarjeta sincronizada a la derecha */}
              <div className="lg:col-span-6">
                <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--neu-border-muted)] bg-[var(--neu-surface-subtle)] p-6 sm:p-7">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none select-none absolute -right-2 -top-4 font-mono text-[8.5rem] font-bold leading-none text-[var(--neu-text-primary)]/[0.04]"
                  >
                    {currentStep.roman}
                  </span>

                  <div className="relative space-y-5">
                    <div className="flex items-center justify-between gap-3">
                      <span className="font-mono text-xs font-semibold tracking-widest text-[var(--neu-accent)]">
                        {currentStep.code}
                      </span>
                      <span className="rounded-full border border-[var(--neu-accent)]/35 bg-[var(--neu-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--neu-accent)]">
                        {currentStep.previewBadge}
                      </span>
                    </div>

                    <h3 className="text-xl font-bold text-[var(--neu-text-primary)]">
                      {currentStep.previewTitle}
                    </h3>

                    <ul className="space-y-2 text-sm text-[var(--neu-text-secondary)]">
                      {currentStep.bullets.map((b) => (
                        <li key={b} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-[var(--neu-success)]" aria-hidden="true" />
                          <span>{b}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="relative mt-6 rounded-xl border border-[var(--neu-border-muted)] bg-[var(--neu-bg)] p-4 divide-y divide-[var(--neu-border-muted)] text-xs">
                    {currentStep.previewRows.map((row) => (
                      <div key={row.left} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                        <span className="text-[var(--neu-text-secondary)]">{row.left}</span>
                        <span className="font-mono font-semibold tabular-nums text-[var(--neu-text-primary)]">
                          {row.right}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PLANES COMERCIALES */}
        <section id="planes" className="scroll-mt-24 mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8 space-y-10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
                — Planes transparentes
              </p>
              <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
                Elige el plan según el tamaño de tu condominio
              </h2>
            </div>
            <p className="max-w-sm text-sm text-[var(--neu-text-secondary)]">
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

                {plan.ctaHref.startsWith("#") ? (
                  <a
                    href={plan.ctaHref}
                    className={`neu-button w-full text-xs sm:text-sm ${
                      plan.featured ? "neu-button--primary" : ""
                    }`}
                  >
                    {plan.ctaLabel}
                  </a>
                ) : (
                  <Link
                    href={plan.ctaHref}
                    className={`neu-button w-full text-xs sm:text-sm ${
                      plan.featured ? "neu-button--primary" : ""
                    }`}
                  >
                    {plan.ctaLabel}
                  </Link>
                )}
              </article>
            ))}
          </div>
        </section>

        {/* BLOQUE ENMARCADO DE CONTACTO Y EVALUACIÓN ENTERPRISE */}
        <section id="contacto" className="scroll-mt-24 mx-auto max-w-6xl px-4 pb-20 sm:px-6 lg:px-8">
          <div className="neu-surface p-6 sm:p-10 space-y-8">
            <div className="grid items-center gap-6 lg:grid-cols-12">
              <div className="lg:col-span-7 space-y-2.5">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
                  — Contacto y evaluación
                </p>
                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  ¿Administras varios edificios o quieres una propuesta a medida?
                </h2>
                <p className="text-sm sm:text-base text-[var(--neu-text-secondary)]">
                  Prueba la plataforma completa hoy mismo con nuestro Modo Demo o escríbenos para
                  coordinar la migración de tu cartera de condominios.
                </p>
              </div>
              <div className="lg:col-span-5 flex flex-wrap gap-3 lg:justify-end">
                <Link href="/registro" className="neu-button neu-button--primary text-sm">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  <span>Probar Modo Demo</span>
                </Link>
                <Link href="/login" className="neu-button text-sm">
                  Iniciar sesión
                </Link>
              </div>
            </div>

            <div className="grid gap-4 border-t border-[var(--neu-border-muted)] pt-6 md:grid-cols-2">
              <div className="neu-subtle flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="neu-pressed flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-[var(--neu-accent)]">
                    <Mail className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--neu-text-muted)]">Correo comercial</p>
                    <p className="font-mono text-sm font-semibold text-[var(--neu-text-primary)] truncate">
                      {CONTACT_EMAIL}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCopyEmail}
                  className="neu-button min-h-0 h-9 px-3 text-xs shrink-0"
                >
                  {copiedEmail ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-[var(--neu-success)]" aria-hidden="true" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Copiar dirección</span>
                    </>
                  )}
                </button>
              </div>

              <div className="neu-subtle flex flex-wrap items-center justify-between gap-3 p-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="neu-pressed flex h-10 w-10 shrink-0 items-center justify-center rounded-xl neu-text-brass">
                    <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[var(--neu-text-muted)]">
                      ¿Ya vives en un condominio con CondoGest?
                    </p>
                    <p className="text-sm font-semibold text-[var(--neu-text-primary)]">
                      Activa tu acceso al Portal del Residente
                    </p>
                  </div>
                </div>
                <Link href="/unirse" className="neu-button min-h-0 h-9 px-3 text-xs shrink-0">
                  Unirme con código
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer institucional Grafito */}
      <footer className="neu-sidebar border-t border-[var(--neu-border-muted)]">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6 lg:px-8">
          <div className="grid gap-8 md:grid-cols-12">
            <div className="md:col-span-6 space-y-3">
              <div className="flex items-center gap-3">
                <BrandMark size="sm" variant="sidebar" />
                <div>
                  <p className="text-base font-bold text-[var(--neu-text-primary)]">CondoGest</p>
                  <p className="text-[11px] uppercase tracking-wider text-[var(--neu-text-secondary)]">
                    Gestión Patrimonial
                  </p>
                </div>
              </div>
              <p className="max-w-md text-xs leading-relaxed text-[var(--neu-text-secondary)]">
                Plataforma SaaS para administración, facturación multimoneda BCV, conciliación FIFO
                y cobranza de condominios y edificios comerciales.
              </p>
            </div>

            <div className="md:col-span-3 space-y-2.5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--neu-accent)]">
                Navegar
              </p>
              <ul className="space-y-1.5 text-xs font-medium text-[var(--neu-text-secondary)]">
                <li>
                  <a href="#capacidades" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Capacidades
                  </a>
                </li>
                <li>
                  <a href="#proceso" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Proceso en 3 pasos
                  </a>
                </li>
                <li>
                  <a href="#planes" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Planes y precios
                  </a>
                </li>
                <li>
                  <a href="#contacto" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Contacto
                  </a>
                </li>
              </ul>
            </div>

            <div className="md:col-span-3 space-y-2.5">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--neu-accent)]">
                Acceso
              </p>
              <ul className="space-y-1.5 text-xs font-medium text-[var(--neu-text-secondary)]">
                <li>
                  <Link href="/login" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Iniciar sesión
                  </Link>
                </li>
                <li>
                  <Link href="/registro" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Probar Demo Gratis
                  </Link>
                </li>
                <li>
                  <Link href="/unirse" className="hover:text-[var(--neu-text-primary)] transition-colors">
                    Unirme como residente
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[var(--neu-border-muted)] pt-6 text-[11px] text-[var(--neu-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} CondoGest. Todos los derechos reservados.</span>
            <span className="font-mono">Multimoneda BCV · Precisión Decimal · FIFO</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
