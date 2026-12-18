"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Building,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Landmark,
  Layers,
  Mail,
  Menu,
  RefreshCw,
  Send,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole } from "@/lib/format";
import { BrandMark } from "@/components/ui/brand-mark";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { Badge } from "@/components/ui/badge";

const ROTATING_WORDS = ["sistema", "panel", "flujo", "control"] as const;

const MARQUEE_ITEMS = [
  { title: "Pago Móvil y Transferencias", sub: "Bancos nacionales en Bs." },
  { title: "Zelle, Efectivo y EUR", sub: "Pagos mixtos registrados" },
  { title: "Tasa Oficial BCV", sub: "Sincronización diaria automática" },
  { title: "Compatible con Excel", sub: "Importación y exportación rápida" },
  { title: "Recibos y Balances PDF", sub: "Comprobantes listos para enviar" },
  { title: "100% Web Responsivo", sub: "Sin instalar apps en tu teléfono" },
  { title: "Respaldo en la Nube", sub: "Acceso 24/7 con historial seguro" },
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
      "Registra la relación mensual (o clona el mes anterior en 1 clic). CondoGest prorratea cada rubro y calcula el equivalente actualizado en bolívares.",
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
      "Liquidación automática de las cuotas más antiguas primero",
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
    ctaLabel: "Probar Demo Gratis",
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
    ctaLabel: "Probar Demo Gratis",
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
    ctaLabel: "Probar Demo Gratis",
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

const FAQ_ITEMS = [
  {
    q: "¿Cómo migramos nuestro condominio si hoy llevamos todo en Excel?",
    a: "Puedes importar tu directorio de apartamentos, alícuotas y propietarios directamente desde una plantilla de Excel en minutos. Los saldos pendientes y fondos actuales se cargan como punto de partida para que comiences a emitir recibos de inmediato sin rehacer el historial.",
  },
  {
    q: "¿Cómo maneja CondoGest los pagos mixtos en dólares y bolívares a tasa BCV?",
    a: "El sistema sincroniza la tasa oficial BCV de USD y EUR cada día. Si un propietario paga una parte en Pago Móvil (Bs.) y otra en Zelle o efectivo (USD), cada pago queda respaldado con la tasa exacta de su fecha y se abona automáticamente a sus cuotas más antiguas.",
  },
  {
    q: "¿Los vecinos tienen que descargar una aplicación en su teléfono?",
    a: "No. El Portal del Residente funciona directamente desde el navegador de cualquier teléfono o computadora. Tus vecinos entran con su enlace o código de condominio para revisar su saldo, descargar recibos PDF y reportar pagos sin ocupar memoria en su celular.",
  },
  {
    q: "¿Qué pasa cuando cambia la junta de condominio o el administrador?",
    a: "Toda la información, comprobantes, gastos y actas pertenecen al condominio, no a una cuenta personal. En el relevo de junta solo asignas el acceso a los nuevos miembros y retiras los anteriores: el edificio conserva 100% de su historia contable intacta.",
  },
] as const;

const CONTACT_EMAIL = "contacto@condogest.app";

export default function LandingPage() {
  const { user, loading, activeMembresia } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [wordIdx, setWordIdx] = useState(0);
  const [activeStep, setActiveStep] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Formulario breve Enterprise
  const [leadNombre, setLeadNombre] = useState("");
  const [leadEdificios, setLeadEdificios] = useState("2 a 5 edificios");
  const [leadContacto, setLeadContacto] = useState("");
  const [leadSent, setLeadSent] = useState(false);

  const dashboardHref =
    user && (user.membresias.length === 0 || isAdminRole(activeMembresia?.rol))
      ? "/dashboard"
      : "/portal";

  useEffect(() => {
    let rafId: number | null = null;
    const update = () => {
      rafId = null;
      const y = window.scrollY;
      setScrolled((prev) => {
        if (!prev && y > 32) return true;
        if (prev && y < 12) return false;
        return prev;
      });
    };
    update();
    const onScroll = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(update);
      }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
    };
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

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileMenuOpen]);

  async function handleCopyEmail() {
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
      setCopiedEmail(true);
      window.setTimeout(() => setCopiedEmail(false), 2400);
    } catch {
      setCopiedEmail(false);
    }
  }

  function handleLeadSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!leadNombre.trim() || !leadContacto.trim()) return;
    setLeadSent(true);
  }

  const currentStep = PROCESS_STEPS[activeStep];

  return (
    <div id="inicio" className="min-h-dvh max-w-full overflow-x-clip bg-[var(--neu-bg)] text-[var(--neu-text-primary)]">
      {/* Navbar con contracción visible a cápsula flotante y transición fluida sin saltos */}
      <div className="sticky top-0 z-30 px-4 py-3 sm:px-6 lg:px-8">
        <header
          className={`relative isolate mx-auto flex h-16 items-center justify-between gap-3 transition-[max-width,padding] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            scrolled
              ? "max-w-5xl px-3.5 sm:px-5"
              : "max-w-6xl px-2 sm:px-3"
          }`}
        >
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 -z-10 neu-surface border border-[var(--neu-border-muted)] dark:border-white/[0.10] bg-[var(--neu-bg)]/95 dark:bg-[#252421]/95 backdrop-blur-md shadow-[0_10px_30px_-10px_rgba(28,25,21,0.18)] dark:shadow-[0_14px_34px_-10px_rgba(0,0,0,0.55)] transition-[opacity,transform] duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              scrolled ? "opacity-100 scale-100" : "opacity-0 scale-[0.98]"
            }`}
          />
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-2 bottom-0 h-px bg-[var(--neu-border-muted)] transition-opacity duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              scrolled ? "opacity-0" : "opacity-100"
            }`}
          />
          <a href="#inicio" className="flex items-center gap-2.5 sm:gap-3 min-w-0 rounded-2xl">
            <BrandMark size="sm" variant="surface" />
            <div className="min-w-0">
              <p className="text-base font-bold tracking-tight leading-tight text-[var(--neu-text-primary)] truncate">
                CondoGest
              </p>
              <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--neu-text-muted)] truncate">
                Gestión Patrimonial
              </p>
            </div>
          </a>

          <nav
            className="hidden md:flex items-center gap-6 text-sm font-medium text-[var(--neu-text-secondary)]"
            aria-label="Secciones principales"
          >
            <a href="#capacidades" className="hover:text-[var(--neu-accent)] transition-colors duration-200">
              Capacidades
            </a>
            <a href="#proceso" className="hover:text-[var(--neu-accent)] transition-colors duration-200">
              Proceso
            </a>
            <a href="#planes" className="hover:text-[var(--neu-accent)] transition-colors duration-200">
              Planes
            </a>
            <a href="#faq" className="hover:text-[var(--neu-accent)] transition-colors duration-200">
              Preguntas
            </a>
            <a href="#contacto" className="hover:text-[var(--neu-accent)] transition-colors duration-200">
              Contacto
            </a>
          </nav>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <ThemeToggle />
            {!loading && user ? (
              <Link
                href={dashboardHref}
                className="hidden md:inline-flex neu-button neu-button--primary min-h-0 h-11 px-4 text-xs sm:text-sm transition-all duration-200 hover:-translate-y-0.5"
              >
                <span>Ir a mi panel</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link
                  href="/login"
                  className="hidden md:inline-flex neu-button min-h-0 h-11 px-4 text-sm transition-all duration-200 hover:-translate-y-0.5"
                >
                  Iniciar sesión
                </Link>
                <Link
                  href="/registro"
                  className="hidden md:inline-flex neu-button neu-button--primary min-h-0 h-11 px-4 text-sm transition-all duration-200 hover:-translate-y-0.5"
                >
                  <span>Probar Demo Gratis</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
              </>
            )}

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-label={mobileMenuOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-nav-drawer"
              className="md:hidden inline-flex items-center justify-center neu-button min-h-0 h-11 w-11 p-0"
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>
          </div>
        </header>
      </div>

      {/* Drawer móvil limpio (< md) */}
      {mobileMenuOpen && (
        <div className="md:hidden">
          <div
            aria-hidden="true"
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 z-40 bg-black/50 backdrop-blur-xs"
          />
          <aside
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menú de navegación"
            className="fixed inset-y-0 right-0 z-50 flex w-[min(86vw,320px)] max-w-full flex-col justify-between overflow-y-auto neu-surface rounded-none rounded-l-2xl border-l border-[var(--neu-border-muted)] dark:border-white/[0.08] p-5"
          >
            <div className="space-y-6">
              <div className="flex items-center justify-between gap-3 border-b border-[var(--neu-border-muted)] pb-4">
                <div className="flex items-center gap-2.5 min-w-0">
                  <BrandMark size="sm" variant="subtle" />
                  <div className="min-w-0">
                    <p className="text-sm font-bold tracking-tight text-[var(--neu-text-primary)] truncate">
                      CondoGest
                    </p>
                    <p className="text-[10px] font-medium uppercase tracking-wider text-[var(--neu-text-muted)] truncate">
                      Menú
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Cerrar menú"
                  className="neu-button min-h-0 h-11 w-11 p-0 inline-flex items-center justify-center shrink-0"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>

              <nav aria-label="Navegación móvil" className="flex flex-col gap-1.5">
                {[
                  { href: "#capacidades", label: "Capacidades" },
                  { href: "#proceso", label: "Proceso" },
                  { href: "#planes", label: "Planes" },
                  { href: "#faq", label: "Preguntas" },
                  { href: "#contacto", label: "Contacto" },
                ].map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center justify-between rounded-xl px-3.5 text-sm font-semibold text-[var(--neu-text-primary)] hover:bg-[var(--neu-surface-subtle)] transition-colors duration-200"
                  >
                    <span>{item.label}</span>
                    <ArrowRight className="h-4 w-4 text-[var(--neu-text-muted)]" aria-hidden="true" />
                  </a>
                ))}
                {(!user || loading) && (
                  <Link
                    href="/login"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[48px] items-center justify-between rounded-xl px-3.5 text-sm font-semibold text-[var(--neu-accent)] hover:bg-[var(--neu-surface-subtle)] transition-colors duration-200"
                  >
                    <span>Iniciar sesión</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
              </nav>
            </div>

            <div className="space-y-3 border-t border-[var(--neu-border-muted)] pt-5">
              {!loading && user ? (
                <Link
                  href={dashboardHref}
                  onClick={() => setMobileMenuOpen(false)}
                  className="neu-button neu-button--primary w-full min-h-[48px] text-sm"
                >
                  <span>Ir a mi panel</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link
                    href="/registro"
                    onClick={() => setMobileMenuOpen(false)}
                    className="neu-button neu-button--primary w-full min-h-[48px] text-sm"
                  >
                    <span>Crear cuenta demo gratis</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </Link>
                  <Link
                    href="/unirse"
                    onClick={() => setMobileMenuOpen(false)}
                    className="neu-button neu-button--ghost w-full min-h-[48px] text-xs font-medium text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] border border-[var(--neu-border-muted)] dark:border-white/[0.08]"
                  >
                    Soy residente · Unirme
                  </Link>
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      <main className="max-w-full overflow-x-hidden">
        {/* HERO EDITORIAL CON RETÍCULA ARQUITECTÓNICA */}
        <section className="relative max-w-full overflow-hidden cg-arch-grid">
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
              <div className="lg:col-span-6 min-w-0 space-y-6">
                <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass break-words">
                  — Gestión Financiera y Cobranza · Multimoneda BCV
                </p>

                <h1 className="text-3xl leading-tight font-bold tracking-tight text-[var(--neu-text-primary)] break-words sm:text-5xl lg:text-[3.25rem] lg:leading-[1.08]">
                  Administración de condominios en un solo{" "}
                  <span
                    key={ROTATING_WORDS[wordIdx]}
                    className="inline-block border-b-[3px] border-[var(--neu-brass)] pb-0.5 text-[var(--neu-accent)] transition-opacity duration-300"
                  >
                    {ROTATING_WORDS[wordIdx]}
                  </span>
                  .
                </h1>

                <p className="max-w-xl break-words text-base leading-relaxed text-[var(--neu-text-secondary)] sm:text-lg">
                  Diseñado para{" "}
                  <strong className="font-semibold text-[var(--neu-text-primary)]">
                    administradoras profesionales
                  </strong>{" "}
                  y{" "}
                  <strong className="font-semibold text-[var(--neu-text-primary)]">
                    juntas de condominio
                  </strong>
                  . Controla alícuotas, conciliación bancaria, tasas BCV diarias y el portal de
                  vecinos con claridad y sin hojas de cálculo.
                </p>

                {/* CTAs mobile-first: botón sólido ancho completo + secundarios compactos */}
                <div className="flex flex-col w-full gap-3 pt-1">
                  {!loading && user ? (
                    <Link
                      href={dashboardHref}
                      className="neu-button neu-button--primary w-full sm:w-fit min-h-[48px] px-6 text-sm sm:text-base transition-all duration-200 hover:-translate-y-0.5"
                    >
                      <span>Ir a mi panel</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </Link>
                  ) : (
                    <Link
                      href="/registro"
                      className="neu-button neu-button--primary w-full sm:w-fit min-h-[48px] px-6 text-sm sm:text-base transition-all duration-200 hover:-translate-y-0.5"
                    >
                      <span>Crear cuenta demo gratis</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </Link>
                  )}

                  {(!user || loading) && (
                    <div className="flex flex-col w-full gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-3">
                      <Link
                        href="/login"
                        className="neu-button neu-button--ghost w-full sm:w-auto min-h-[48px] sm:min-h-0 sm:h-10 px-4 text-xs sm:text-sm font-medium text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] border border-[var(--neu-border-muted)] dark:border-white/[0.08] transition-all duration-200"
                      >
                        Iniciar sesión
                      </Link>
                      <Link
                        href="/unirse"
                        className="neu-button neu-button--ghost w-full sm:w-auto min-h-[48px] sm:min-h-0 sm:h-10 px-4 text-xs sm:text-sm font-medium text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] border border-[var(--neu-border-muted)] dark:border-white/[0.08] transition-all duration-200"
                      >
                        Soy residente · Unirme
                      </Link>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs font-medium text-[var(--neu-text-secondary)] sm:flex-nowrap sm:gap-x-5">
                  <span className="inline-flex items-center gap-1.5 sm:whitespace-nowrap break-words">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-success)] shrink-0" aria-hidden="true" />
                    Demo al instante
                  </span>
                  <span className="inline-flex items-center gap-1.5 sm:whitespace-nowrap break-words">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-success)] shrink-0" aria-hidden="true" />
                    Sin tarjeta
                  </span>
                  <span className="inline-flex items-center gap-1.5 sm:whitespace-nowrap break-words">
                    <Check className="h-3.5 w-3.5 text-[var(--neu-success)] shrink-0" aria-hidden="true" />
                    100% web sin instalación
                  </span>
                </div>
              </div>

              {/* Maqueta esculpida del Panel Ejecutivo */}
              <div className="lg:col-span-6 relative min-w-0">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -inset-3 sm:-inset-6 -z-10 rounded-[2rem] opacity-70 blur-2xl dark:opacity-85"
                  style={{
                    background:
                      "radial-gradient(circle at 50% 45%, rgba(45, 133, 173, 0.20) 0%, rgba(45, 133, 173, 0.06) 45%, transparent 72%)",
                  }}
                />
                <div className="neu-surface overflow-hidden p-4 sm:p-5 space-y-4 border border-[var(--neu-border-muted)] dark:border-white/[0.08]">
                  <div className="neu-sidebar rounded-2xl px-4 py-3 flex items-center justify-between gap-3 border border-[var(--neu-border-muted)] dark:border-white/[0.08]">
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

                  <div className="grid grid-cols-1 min-[400px]:grid-cols-2 gap-3">
                    <div className="neu-subtle min-w-0 p-3 sm:p-3.5 space-y-1.5 border border-[var(--neu-border-muted)] dark:border-white/[0.08]">
                      <div className="flex items-center justify-between text-xs text-[var(--neu-text-secondary)]">
                        <span className="truncate">Recaudado del Mes</span>
                        <Landmark className="h-3.5 w-3.5 shrink-0 text-[var(--neu-brass-text)]" aria-hidden="true" />
                      </div>
                      <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--neu-accent)]">
                        $&nbsp;12.480,00
                      </p>
                      <p className="text-[11px] font-semibold text-[var(--neu-success)]">
                        +14,2% vs mes anterior
                      </p>
                    </div>

                    <div className="neu-subtle min-w-0 p-3 sm:p-3.5 space-y-1.5 border border-[var(--neu-border-muted)] dark:border-white/[0.08]">
                      <div className="flex items-center justify-between text-xs text-[var(--neu-text-secondary)]">
                        <span className="truncate">Fondo de Reserva</span>
                        <Layers className="h-3.5 w-3.5 shrink-0 text-[var(--neu-accent)]" aria-hidden="true" />
                      </div>
                      <p className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[var(--neu-text-primary)]">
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

                  <div className="neu-pressed rounded-2xl p-3.5 space-y-2.5 border border-[var(--neu-border-muted)] dark:border-white/[0.08]">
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

          {/* Cinta horizontal continua de compatibilidad y confianza */}
          <div className="relative border-y border-[var(--neu-border-muted)] bg-[var(--neu-surface-subtle)]/70 py-4 overflow-hidden">
            <div className="cg-marquee-track" aria-label="Compatibilidad y respaldo de la plataforma">
              {[0, 1].map((dup) => (
                <div key={dup} className="flex items-center gap-10 pr-10" aria-hidden={dup === 1}>
                  {MARQUEE_ITEMS.map((item) => (
                    <div key={`${dup}-${item.title}`} className="flex items-baseline gap-2.5 shrink-0">
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--neu-brass)] self-center" />
                      <span className="text-base font-bold tracking-tight text-[var(--neu-text-primary)]">
                        {item.title}
                      </span>
                      <span className="font-mono text-xs text-[var(--neu-text-secondary)] dark:text-[#d4cec2]">
                        {item.sub}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* CAPACIDADES EN BENTO GRID 2x2 LIMPIO */}
        <section id="capacidades" className="scroll-mt-24 mx-auto max-w-6xl overflow-x-hidden px-4 py-20 sm:px-6 lg:px-8">
          <div className="max-w-3xl space-y-2 mb-12">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
              — Capacidades
            </p>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl leading-tight">
              <span className="text-[var(--neu-text-primary)]">Todo lo que tu condominio necesita.</span>{" "}
              <span className="text-[var(--neu-text-muted)]">Bajo un mismo techo.</span>
            </h2>
          </div>

          <div className="grid gap-6 md:grid-cols-2">
            {/* Bento 01: Facturación y Tasas BCV */}
            <article className="neu-surface min-w-0 flex flex-col justify-between gap-6 p-5 sm:p-7 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/40 dark:hover:border-[var(--neu-brass)]/40">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="neu-pressed flex h-10 w-10 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                    <RefreshCw className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="neu-pressed rounded-full border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                    Multimoneda BCV
                  </span>
                </div>
                <h3 className="text-xl font-bold tracking-tight text-[var(--neu-text-primary)]">
                  Facturación clara con tasa BCV diaria
                </h3>
                <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] line-clamp-2">
                  Calcula alícuotas, fondo de reserva y avisos en USD o EUR con su equivalente
                  actualizado en bolívares sin tocar fórmulas.
                </p>
              </div>

              {/* Mini-componente UI: Snapshot Tasas BCV */}
              <div className="neu-pressed rounded-2xl border border-transparent dark:border-white/[0.07] p-4 space-y-2.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--neu-text-muted)]">
                  <span className="uppercase tracking-wider">Tasas BCV del Día</span>
                  <span className="inline-flex items-center gap-1.5 text-[var(--neu-success)]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[var(--neu-success)]" />
                    Sincronizada
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="neu-subtle min-w-0 border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-3 py-2">
                    <p className="text-[11px] text-[var(--neu-text-muted)]">USD / VES</p>
                    <p className="font-mono text-sm font-bold tabular-nums text-[var(--neu-text-primary)]">
                      Bs.&nbsp;52,4800
                    </p>
                  </div>
                  <div className="neu-subtle min-w-0 border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-3 py-2">
                    <p className="text-[11px] text-[var(--neu-text-muted)]">EUR / VES</p>
                    <p className="font-mono text-sm font-bold tabular-nums text-[var(--neu-text-primary)]">
                      Bs.&nbsp;56,8200
                    </p>
                  </div>
                </div>
              </div>
            </article>

            {/* Bento 02: Conciliación Bancaria y Pagos FIFO */}
            <article className="neu-surface min-w-0 flex flex-col justify-between gap-6 p-5 sm:p-7 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/40 dark:hover:border-[var(--neu-brass)]/40">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="neu-pressed flex h-10 w-10 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="neu-pressed rounded-full border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                    Cero descuadres
                  </span>
                </div>
                <h3 className="text-xl font-bold tracking-tight text-[var(--neu-text-primary)]">
                  Conciliación rápida de comprobantes
                </h3>
                <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] line-clamp-2">
                  Aprueba Pago Móvil, Zelle o efectivo en segundos; cada abono liquida primero las
                  cuotas más antiguas y guarda saldos a favor.
                </p>
              </div>

              {/* Mini-componente UI: Fila de Conciliación FIFO */}
              <div className="neu-pressed rounded-2xl border border-transparent dark:border-white/[0.07] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-[var(--neu-text-primary)] truncate">
                      Torre A · Apt 4B
                    </p>
                    <p className="text-[11px] text-[var(--neu-text-muted)]">
                      Pago Móvil · Ref. #004829
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-sm font-bold tabular-nums neu-text-brass">
                      $&nbsp;185,00
                    </span>
                    <Badge variant="success">Conciliado</Badge>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--neu-border-muted)] pt-2.5 text-[11px]">
                  <span className="text-[var(--neu-text-muted)]">Orden aplicado</span>
                  <span className="font-mono font-semibold text-[var(--neu-text-primary)]">
                    Ene ✓ → Feb ✓ → Mar ✓
                  </span>
                </div>
              </div>
            </article>

            {/* Bento 03: Portal del Residente 24/7 */}
            <article className="neu-surface min-w-0 flex flex-col justify-between gap-6 p-5 sm:p-7 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/40 dark:hover:border-[var(--neu-brass)]/40">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="neu-pressed flex h-10 w-10 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                    <Smartphone className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="neu-pressed rounded-full border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                    Sin descargar app
                  </span>
                </div>
                <h3 className="text-xl font-bold tracking-tight text-[var(--neu-text-primary)]">
                  Portal del Residente y Comunidad 24/7
                </h3>
                <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] line-clamp-2">
                  Cada propietario revisa su estado de cuenta, descarga recibos PDF, reporta pagos y
                  reserva áreas comunes desde su teléfono.
                </p>
              </div>

              {/* Mini-componente UI: Tarjeta Portal Vecino */}
              <div className="neu-pressed rounded-2xl border border-transparent dark:border-white/[0.07] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-[var(--neu-text-primary)]">
                      Mi Apartamento · 7C
                    </p>
                    <p className="text-[11px] text-[var(--neu-text-muted)]">Saldo actual: $&nbsp;0,00</p>
                  </div>
                  <Badge variant="success">Solvente</Badge>
                </div>
                <div className="flex flex-wrap gap-2">
                  <span className="neu-subtle border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-[var(--neu-text-primary)]">
                    Recibo PDF
                  </span>
                  <span className="neu-subtle border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-1 text-[11px] font-semibold neu-text-brass">
                    Reportar pago
                  </span>
                  <span className="neu-subtle border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-1 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                    Áreas comunes
                  </span>
                </div>
              </div>
            </article>

            {/* Bento 04: Control de Edificios y Tesorería */}
            <article className="neu-surface min-w-0 flex flex-col justify-between gap-6 p-5 sm:p-7 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/40 dark:hover:border-[var(--neu-brass)]/40">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="neu-pressed flex h-10 w-10 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                    <Building2 className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="neu-pressed rounded-full border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--neu-text-secondary)]">
                    Multi-condominio
                  </span>
                </div>
                <h3 className="text-xl font-bold tracking-tight text-[var(--neu-text-primary)]">
                  Tesorería, proveedores y varios edificios
                </h3>
                <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] line-clamp-2">
                  Lleva cuentas bancarias, nómina, proveedores y balances para asambleas en uno o
                  múltiples condominios desde el mismo panel.
                </p>
              </div>

              {/* Mini-componente UI: Selector Multi-edificio + Fondo */}
              <div className="neu-pressed rounded-2xl border border-transparent dark:border-white/[0.07] p-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold">
                  <span className="neu-sidebar rounded-lg border border-white/[0.07] px-2.5 py-1 text-[var(--neu-accent)]">
                    Res. Altamira Park
                  </span>
                  <span className="neu-subtle border border-[var(--neu-border-muted)] dark:border-white/[0.07] px-2.5 py-1 text-[var(--neu-text-secondary)]">
                    Torre Las Mercedes
                  </span>
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[var(--neu-text-muted)]">Meta Fondo de Reserva</span>
                    <span className="font-mono font-bold text-[var(--neu-success)]">84%</span>
                  </div>
                  <div className="neu-subtle h-2 w-full rounded-full overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: "84%",
                        background: "linear-gradient(90deg, var(--neu-brass-text), var(--neu-brass))",
                      }}
                    />
                  </div>
                </div>
              </div>
            </article>
          </div>

          {/* Dos perfiles objetivo */}
          <div className="mt-8 grid gap-6 md:grid-cols-2">
            <article className="neu-surface flex flex-col justify-between gap-4 p-6 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/45 dark:hover:border-[var(--neu-brass)]/45">
              <div className="flex items-start gap-3.5">
                <div className="neu-pressed flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                  <Building className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                    Para Administradoras Profesionales
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] dark:text-[#dcd6ca]">
                    Cartera multi-edificio, nómina, proveedores y control de equipo
                  </p>
                </div>
              </div>
              <a
                href="#plan-enterprise"
                className="inline-flex items-center gap-1.5 pt-2.5 border-t border-[var(--neu-border-muted)] text-xs font-semibold neu-text-brass hover:underline underline-offset-4 transition-colors duration-200"
              >
                <span>Ver plan Administradora / Enterprise</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </article>

            <article className="neu-surface flex flex-col justify-between gap-4 p-6 border border-transparent dark:border-white/[0.07] transition-all duration-200 hover:-translate-y-0.5 hover:border-[var(--neu-brass)]/45 dark:hover:border-[var(--neu-brass)]/45">
              <div className="flex items-start gap-3.5">
                <div className="neu-pressed flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-transparent dark:border-white/[0.07] neu-text-brass">
                  <Users className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                    Para Juntas de Condominio
                  </h3>
                  <p className="text-sm leading-relaxed text-[var(--neu-text-secondary)] dark:text-[#dcd6ca]">
                    Cobranza por WhatsApp, balances claros y transparencia vecinal
                  </p>
                </div>
              </div>
              <a
                href="#plan-residencial"
                className="inline-flex items-center gap-1.5 pt-2.5 border-t border-[var(--neu-border-muted)] text-xs font-semibold neu-text-brass hover:underline underline-offset-4 transition-colors duration-200"
              >
                <span>Ver plan Residencial recomendado</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </article>
          </div>
        </section>

        {/* BLOQUE OSCURO INTERACTIVO: PROCESO EN 3 PASOS */}
        <section id="proceso" className="scroll-mt-20 max-w-full overflow-x-hidden neu-sidebar cg-diag-grid border-y border-[var(--neu-border-muted)]">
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
              <div className="lg:col-span-6 min-w-0 flex flex-col gap-3" role="tablist" aria-label="Pasos del proceso">
                {PROCESS_STEPS.map((step, idx) => {
                  const isActive = idx === activeStep;
                  return (
                    <button
                      key={step.roman}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      onClick={() => setActiveStep(idx)}
                      className={`relative overflow-hidden rounded-2xl p-5 text-left transition-all duration-200 cursor-pointer ${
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

              <div className="lg:col-span-6 min-w-0">
                <div className="relative flex h-full flex-col justify-between overflow-hidden rounded-2xl border border-[var(--neu-border-muted)] bg-[var(--neu-surface-subtle)] p-5 sm:p-7">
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
        <section id="planes" className="scroll-mt-24 mx-auto max-w-6xl overflow-x-hidden px-4 py-20 sm:px-6 lg:px-8 space-y-10">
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
                id={`plan-${plan.code}`}
                className={`scroll-mt-28 neu-surface relative flex flex-col justify-between p-5 space-y-5 transition-all duration-200 hover:-translate-y-0.5 ${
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
                    className={`neu-button w-full text-xs sm:text-sm transition-all duration-200 hover:-translate-y-0.5 ${
                      plan.featured ? "neu-button--primary" : ""
                    }`}
                  >
                    {plan.ctaLabel}
                  </a>
                ) : (
                  <Link
                    href={plan.ctaHref}
                    className={`neu-button w-full text-xs sm:text-sm transition-all duration-200 hover:-translate-y-0.5 ${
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

        {/* PREGUNTAS FRECUENTES (FAQ) */}
        <section id="faq" className="scroll-mt-24 mx-auto max-w-4xl overflow-x-hidden px-4 pb-20 sm:px-6 lg:px-8 space-y-8">
          <div className="space-y-2 text-center">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
              — Preguntas frecuentes
            </p>
            <h2 className="text-3xl font-bold tracking-tight sm:text-4xl">
              Dudas comunes antes de dar el paso
            </h2>
          </div>

          <div className="space-y-3.5">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q} className="neu-surface overflow-hidden">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={`faq-panel-${idx}`}
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 sm:px-6 sm:py-5 text-left cursor-pointer transition-colors duration-200 hover:bg-[var(--neu-surface-subtle)]/60"
                  >
                    <span className="text-sm sm:text-base font-semibold text-[var(--neu-text-primary)]">
                      {item.q}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      className={`h-5 w-5 shrink-0 text-[var(--neu-accent)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        isOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  <div
                    id={`faq-panel-${idx}`}
                    aria-hidden={!isOpen}
                    className={`grid transition-[grid-template-rows,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${
                      isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
                    }`}
                  >
                    <div className="overflow-hidden">
                      <div className="border-t border-[var(--neu-border-muted)] px-5 pb-5 pt-3.5 sm:px-6 text-sm leading-relaxed text-[var(--neu-text-secondary)]">
                        {item.a}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* BLOQUE ENMARCADO DE CONTACTO Y EVALUACIÓN ENTERPRISE */}
        <section id="contacto" className="scroll-mt-24 mx-auto max-w-6xl overflow-x-hidden px-4 pb-20 sm:px-6 lg:px-8">
          <div className="neu-surface p-5 sm:p-10">
            <div className="grid gap-8 lg:grid-cols-12 lg:gap-10 items-start">
              {/* Columna izquierda: propuesta + correo comercial + acceso demo */}
              <div className="lg:col-span-6 min-w-0 space-y-6">
                <div className="space-y-2.5">
                  <p className="font-mono text-xs font-medium uppercase tracking-[0.14em] neu-text-brass">
                    — Contacto y evaluación Enterprise
                  </p>
                  <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                    ¿Administras varios edificios o necesitas una propuesta a medida?
                  </h2>
                  <p className="text-sm sm:text-base text-[var(--neu-text-secondary)]">
                    Déjanos tus datos para preparar una evaluación personalizada o entra hoy mismo a
                    probar el sistema completo sin compromiso.
                  </p>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Link
                    href="/registro"
                    className="neu-button neu-button--primary text-sm transition-all duration-200 hover:-translate-y-0.5"
                  >
                    <Sparkles className="h-4 w-4" aria-hidden="true" />
                    <span>Probar Demo Gratis</span>
                  </Link>
                  <Link
                    href="/unirse"
                    className="neu-button text-sm transition-all duration-200 hover:-translate-y-0.5"
                  >
                    Unirme como residente
                  </Link>
                </div>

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
                    className="neu-button min-h-0 h-9 px-3 text-xs shrink-0 transition-all duration-200 hover:-translate-y-0.5"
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
              </div>

              {/* Columna derecha: Formulario breve Enterprise */}
              <div className="lg:col-span-6 min-w-0">
                <div className="neu-pressed rounded-2xl p-5 sm:p-6">
                  {leadSent ? (
                    <div className="space-y-4 py-4 text-center">
                      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl neu-surface text-[var(--neu-success)]">
                        <ShieldCheck className="h-6 w-6" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                          ¡Solicitud registrada, {leadNombre}!
                        </h3>
                        <p className="text-xs sm:text-sm text-[var(--neu-text-secondary)]">
                          Recibimos tu interés para <strong>{leadEdificios}</strong>. Te contactaremos
                          por <strong>{leadContacto}</strong> o puedes enviarnos el resumen directo por
                          correo ahora mismo.
                        </p>
                      </div>
                      <div className="flex flex-wrap justify-center gap-2.5 pt-1">
                        <a
                          href={`mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(
                            `Evaluación Enterprise CondoGest — ${leadNombre}`
                          )}&body=${encodeURIComponent(
                            `Hola equipo de CondoGest,\n\nSoy ${leadNombre}.\nCantidad de edificios: ${leadEdificios}\nWhatsApp o correo: ${leadContacto}\n\nQuisiera coordinar una evaluación del plan Enterprise.`
                          )}`}
                          className="neu-button neu-button--primary min-h-0 h-10 px-4 text-xs transition-all duration-200 hover:-translate-y-0.5"
                        >
                          <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Enviar por correo</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setLeadSent(false);
                            setLeadNombre("");
                            setLeadContacto("");
                          }}
                          className="neu-button min-h-0 h-10 px-4 text-xs transition-all duration-200"
                        >
                          Nueva consulta
                        </button>
                      </div>
                    </div>
                  ) : (
                    <form onSubmit={handleLeadSubmit} className="space-y-4">
                      <div>
                        <h3 className="text-base font-bold text-[var(--neu-text-primary)]">
                          Solicitar evaluación Enterprise
                        </h3>
                        <p className="text-xs text-[var(--neu-text-secondary)] mt-0.5">
                          Te respondemos con un plan a la medida de tu cartera.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="lead-nombre"
                          className="mb-1.5 block text-xs font-semibold text-[var(--neu-text-secondary)]"
                        >
                          Nombre o administradora
                        </label>
                        <input
                          id="lead-nombre"
                          type="text"
                          required
                          value={leadNombre}
                          onChange={(e) => setLeadNombre(e.target.value)}
                          placeholder="Ej. María Mendoza / Admin. Altamira"
                          className="neu-input h-11 min-h-0 text-sm"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="lead-edificios"
                          className="mb-1.5 block text-xs font-semibold text-[var(--neu-text-secondary)]"
                        >
                          Cantidad de edificios
                        </label>
                        <select
                          id="lead-edificios"
                          value={leadEdificios}
                          onChange={(e) => setLeadEdificios(e.target.value)}
                          className="neu-input h-11 min-h-0 text-sm cursor-pointer"
                        >
                          <option value="1 edificio">1 edificio (más de 200 unidades)</option>
                          <option value="2 a 5 edificios">2 a 5 edificios</option>
                          <option value="6 a 15 edificios">6 a 15 edificios</option>
                          <option value="Más de 15 edificios">Más de 15 edificios</option>
                        </select>
                      </div>

                      <div>
                        <label
                          htmlFor="lead-contacto"
                          className="mb-1.5 block text-xs font-semibold text-[var(--neu-text-secondary)]"
                        >
                          WhatsApp o correo electrónico
                        </label>
                        <input
                          id="lead-contacto"
                          type="text"
                          required
                          value={leadContacto}
                          onChange={(e) => setLeadContacto(e.target.value)}
                          placeholder="Ej. +58 412 555 0199 o correo@empresa.com"
                          className="neu-input h-11 min-h-0 text-sm"
                        />
                      </div>

                      <button
                        type="submit"
                        className="neu-button neu-button--primary w-full text-sm transition-all duration-200 hover:-translate-y-0.5"
                      >
                        <Send className="h-4 w-4" aria-hidden="true" />
                        <span>Solicitar evaluación</span>
                      </button>
                    </form>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Footer institucional Grafito */}
      <footer className="max-w-full overflow-x-hidden neu-sidebar border-t border-[var(--neu-border-muted)]">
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
                  <a href="#capacidades" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Capacidades
                  </a>
                </li>
                <li>
                  <a href="#proceso" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Proceso en 3 pasos
                  </a>
                </li>
                <li>
                  <a href="#planes" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Planes y precios
                  </a>
                </li>
                <li>
                  <a href="#faq" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Preguntas frecuentes
                  </a>
                </li>
                <li>
                  <a href="#contacto" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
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
                  <Link href="/login" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Iniciar sesión
                  </Link>
                </li>
                <li>
                  <Link href="/registro" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Probar Demo Gratis
                  </Link>
                </li>
                <li>
                  <Link href="/unirse" className="hover:text-[var(--neu-text-primary)] transition-colors duration-200">
                    Unirme como residente
                  </Link>
                </li>
              </ul>
            </div>
          </div>

          <div className="mt-10 flex flex-col gap-2 border-t border-[var(--neu-border-muted)] pt-6 text-[11px] text-[var(--neu-text-secondary)] sm:flex-row sm:items-center sm:justify-between">
            <span>© {new Date().getFullYear()} CondoGest. Todos los derechos reservados.</span>
            <span className="font-mono">Multimoneda BCV · Alícuotas Exactas · Conciliación FIFO</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
