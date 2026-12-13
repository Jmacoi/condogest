"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Building2,
  LayoutDashboard,
  BarChart3,
  Home,
  Receipt,
  Landmark,
  Truck,
  CheckCircle2,
  MailWarning,
  FileSpreadsheet,
  ShieldCheck,
  History,
  MessageSquareText,
  Briefcase,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Smartphone,
  Sparkles,
  Settings2,
  UserCircle2,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cn, isAdminRole, ROL_LABELS } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { CrearCondominioForm, CrearCondominioModal } from "@/components/condominio/crear-condominio-modal";
import { EditarCondominioModal } from "@/components/condominio/editar-condominio-modal";
import { MiPerfilModal } from "@/components/usuario/mi-perfil-modal";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/estadisticas", label: "Estadísticas", icon: BarChart3 },
  { href: "/inmuebles", label: "Inmuebles", icon: Home },
  { href: "/gastos", label: "Gastos y Periodos", icon: Receipt },
  { href: "/tesoreria", label: "Tesorería y Bancos", icon: Landmark },
  { href: "/proveedores", label: "Proveedores y CxP", icon: Truck },
  { href: "/nomina", label: "Nómina y Personal", icon: Briefcase },
  { href: "/conciliacion", label: "Conciliación", icon: CheckCircle2 },
  { href: "/morosidad", label: "Cobranza Morosos", icon: MailWarning },
  { href: "/comunidad", label: "Comunidad y Buzón", icon: MessageSquareText },
  { href: "/reportes", label: "Reportes PDF / Excel", icon: FileSpreadsheet },
  { href: "/auditoria", label: "Auditoría", icon: History },
  { href: "/plan", label: "Plan y Seguridad", icon: ShieldCheck },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeMembresia, setActiveCondominioId, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [createCondoOpen, setCreateCondoOpen] = useState(false);
  const [editCondoOpen, setEditCondoOpen] = useState(false);
  const [perfilOpen, setPerfilOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (activeMembresia && !isAdminRole(activeMembresia.rol)) {
      router.replace("/portal");
    }
  }, [user, loading, activeMembresia, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--neu-bg)] p-4">
        <div className="neu-surface px-6 py-4 text-sm font-medium text-[var(--neu-text-secondary)]">
          Cargando panel administrativo...
        </div>
      </div>
    );
  }

  if (!activeMembresia) {
    const planActivado =
      typeof window !== "undefined" ? sessionStorage.getItem("condo_onboarding_plan") : null;
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center bg-[var(--neu-bg)] px-4 py-10">
        <div className="absolute right-4 top-4 sm:right-6 sm:top-6">
          <ThemeToggle />
        </div>
        <div className="neu-surface w-full max-w-xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <Building2 className="h-7 w-7" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-[var(--neu-text-primary)]">
              Crear nuevo condominio
            </h1>
            {planActivado && (
              <div className="flex justify-center pt-1">
                <Badge variant="success">Plan activado: {planActivado}</Badge>
              </div>
            )}
            <p className="text-sm text-[var(--neu-text-secondary)]">
              Registra los datos de tu condominio para comenzar a operar con información real.
            </p>
          </div>

          <CrearCondominioForm onSuccess={() => router.replace("/dashboard")} />

          <div className="flex justify-center pt-1">
            <button
              type="button"
              onClick={() => {
                logout();
                router.replace("/login");
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-danger)] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Cerrar sesión
            </button>
          </div>
        </div>
      </div>
    );
  }

  const condo = activeMembresia.condominio;

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-screen overflow-x-clip bg-[var(--neu-bg)] text-[var(--neu-text-primary)]">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col neu-surface lg:sticky lg:top-4 lg:my-4 lg:ml-4 lg:flex lg:h-[calc(100vh-2rem)]">
        <div className="flex h-16 shrink-0 items-center gap-3 px-4">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-base font-bold tracking-tight text-[var(--neu-text-primary)]">CondoGest</p>
            <p className="text-xs text-[var(--neu-text-secondary)] truncate">Panel Ejecutivo</p>
          </div>
        </div>

        <div className="neu-scroll-well flex-1 min-h-0 overflow-hidden mx-2 rounded-2xl">
          <nav className="h-full space-y-1 overflow-y-auto px-2 py-2.5" aria-label="Navegación administrativa">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex min-h-[40px] items-center gap-3 rounded-2xl px-3.5 py-2 text-sm transition-all duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2",
                    active
                      ? "neu-pressed font-semibold text-[var(--neu-accent)]"
                      : "font-medium text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] hover:shadow-[var(--neu-elevation-sm)]"
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="shrink-0 p-3 space-y-2">
          <Link
            href="/portal"
            className="flex min-h-[40px] items-center gap-2.5 rounded-2xl px-3.5 py-1.5 text-xs font-semibold text-[var(--neu-text-secondary)] transition-all duration-150 hover:text-[var(--neu-accent)] hover:shadow-[var(--neu-elevation-sm)] focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2"
          >
            <Smartphone className="h-4 w-4 shrink-0" />
            <span>Ver Portal Residente</span>
          </Link>
          <div className="neu-pressed rounded-2xl p-3 space-y-2">
            <div>
              <p className="text-xs font-semibold text-[var(--neu-text-primary)] truncate">
                {user.nombre_completo || user.email}
              </p>
              <p className="text-xs text-[var(--neu-text-secondary)] truncate">{user.email}</p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <Badge variant="info">{ROL_LABELS[activeMembresia.rol]}</Badge>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setPerfilOpen(true)}
                  title="Mi Perfil y Seguridad"
                  className="inline-flex items-center gap-1 rounded-xl px-1.5 py-1 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2"
                >
                  <UserCircle2 className="h-3.5 w-3.5" />
                  Perfil
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 rounded-xl px-1.5 py-1 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-danger)] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Salir
                </button>
              </div>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col rounded-r-[22px] bg-[var(--neu-bg)] shadow-[var(--neu-elevation-lg)]">
            <div className="flex h-20 items-center justify-between px-5">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
                  <Building2 className="h-5 w-5" />
                </div>
                <span className="text-base font-bold text-[var(--neu-text-primary)]">CondoGest</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="neu-button h-11 w-11 p-0 rounded-2xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="neu-scroll-well flex-1 min-h-0 overflow-hidden mx-2.5 rounded-2xl">
              <nav className="h-full space-y-1.5 overflow-y-auto px-2 py-3" aria-label="Navegación móvil">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileMenuOpen(false)}
                      className={cn(
                        "flex min-h-[44px] items-center gap-3 rounded-2xl px-3.5 py-2.5 text-sm transition-all duration-150",
                        active
                          ? "neu-pressed font-semibold text-[var(--neu-accent)]"
                          : "font-medium text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] hover:shadow-[var(--neu-elevation-sm)]"
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="p-4 space-y-2.5">
              <Link
                href="/portal"
                onClick={() => setMobileMenuOpen(false)}
                className="flex min-h-[44px] items-center gap-2.5 rounded-2xl px-3.5 py-2 text-xs font-semibold text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)] hover:shadow-[var(--neu-elevation-sm)]"
              >
                <Smartphone className="h-4 w-4 shrink-0" />
                <span>Ver Portal Residente</span>
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setPerfilOpen(true);
                }}
                className="neu-button w-full text-sm"
              >
                <UserCircle2 className="h-4 w-4" />
                Mi Perfil y Seguridad
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="neu-button neu-button--danger w-full text-sm"
              >
                <LogOut className="h-4 w-4" />
                Cerrar sesión
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Bar with Condominio Switcher */}
        <header className="sticky top-3 z-30 mx-3.5 mt-3 flex min-h-16 items-center justify-between gap-2.5 px-3.5 py-2.5 neu-surface sm:mx-6 sm:px-5 lg:mx-8 lg:top-4 lg:mt-4">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="neu-button h-11 w-11 shrink-0 p-0 rounded-2xl lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="relative flex items-center gap-2.5 min-w-0 flex-1">
              <label htmlFor="condominio-selector" className="sr-only">
                Seleccionar condominio activo
              </label>
              <div className="relative flex items-center min-w-0 flex-1 sm:flex-initial">
                <select
                  id="condominio-selector"
                  value={condo.id}
                  onChange={(e) => {
                    if (e.target.value === "__create__") {
                      if (condo.es_demo) {
                        router.push("/plan");
                      } else {
                        setCreateCondoOpen(true);
                      }
                      return;
                    }
                    setActiveCondominioId(e.target.value);
                  }}
                  className="neu-input h-11 min-h-0 w-full appearance-none py-2 pl-3.5 pr-9 text-sm font-semibold cursor-pointer sm:max-w-xs truncate"
                >
                  {user.membresias.map((m) => (
                    <option key={m.condominio.id} value={m.condominio.id}>
                      {m.condominio.nombre} ({m.condominio.moneda_base})
                    </option>
                  ))}
                  <option value="__create__">+ Crear nuevo condominio</option>
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-[var(--neu-text-secondary)]" />
              </div>

              {(activeMembresia.rol === "administrador" || activeMembresia.rol === "superadmin") && (
                <button
                  type="button"
                  onClick={() => setEditCondoOpen(true)}
                  title="Editar o eliminar condominio"
                  aria-label="Editar o eliminar condominio"
                  className="neu-button h-11 w-11 min-h-0 shrink-0 rounded-2xl p-0 text-[var(--neu-text-secondary)] hover:text-[var(--neu-accent)]"
                >
                  <Settings2 className="h-4 w-4" />
                </button>
              )}

              <div className="hidden sm:flex items-center gap-2 shrink-0">
                <Badge variant="default" className="font-mono">
                  {condo.rif}
                </Badge>
                <Badge variant="success">Base: {condo.moneda_base}</Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="hidden md:inline text-xs text-[var(--neu-text-secondary)]">
              Fondo Reserva:{" "}
              <strong className="font-semibold text-[var(--neu-text-primary)]">
                {condo.porcentaje_fondo_reserva}%
              </strong>
            </span>
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-7xl flex-1 p-3.5 sm:p-6 lg:p-8">
          {user.email_verificado === false && (
            <div className="mb-4 neu-pressed flex flex-col gap-3 rounded-2xl px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <MailWarning className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 text-[var(--neu-warning)]" />
                <p className="text-xs sm:text-sm font-medium text-[var(--neu-text-primary)]">
                  <strong className="font-semibold text-[var(--neu-warning)]">Correo sin verificar</strong> — Ingresa el
                  código de 6 dígitos enviado a <span className="font-semibold">{user.email}</span> para poder activar
                  un plan real.
                </p>
              </div>
              <Link
                href="/verificar-correo"
                className="neu-button shrink-0 min-h-10 px-4 py-1.5 text-xs text-[var(--neu-warning)]"
              >
                Verificar Correo
              </Link>
            </div>
          )}
          {condo.es_demo && (
            <div className="mb-5 neu-pressed flex flex-col gap-3 rounded-2xl px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                <Sparkles className="mt-0.5 sm:mt-0 h-4 w-4 shrink-0 text-[var(--neu-accent)]" />
                <p className="text-xs sm:text-sm font-medium text-[var(--neu-text-primary)]">
                  <strong className="font-semibold text-[var(--neu-accent)]">Modo Demo activo</strong> — Estás
                  explorando con datos de prueba. Elige un plan para comenzar con tus datos reales.
                </p>
              </div>
              <Link
                href="/plan"
                className="neu-button neu-button--primary shrink-0 min-h-10 px-4 py-1.5 text-xs"
              >
                Elegir Plan Real
              </Link>
            </div>
          )}
          {children}
        </main>
      </div>
      <CrearCondominioModal
        open={createCondoOpen}
        onClose={() => setCreateCondoOpen(false)}
        onSuccess={() => router.replace("/dashboard")}
      />
      <EditarCondominioModal
        open={editCondoOpen}
        condo={condo}
        onClose={() => setEditCondoOpen(false)}
        onDeleted={() => router.replace("/dashboard")}
      />
      <MiPerfilModal open={perfilOpen} onClose={() => setPerfilOpen(false)} />
    </div>
  );
}

