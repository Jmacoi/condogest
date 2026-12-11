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
  CheckCircle2,
  MailWarning,
  FileSpreadsheet,
  ShieldCheck,
  LogOut,
  Menu,
  X,
  ChevronDown,
  Smartphone,
} from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { cn, isAdminRole, ROL_LABELS } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ui/theme-toggle";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/estadisticas", label: "Estadísticas", icon: BarChart3 },
  { href: "/inmuebles", label: "Inmuebles", icon: Home },
  { href: "/gastos", label: "Gastos y Periodos", icon: Receipt },
  { href: "/conciliacion", label: "Conciliación", icon: CheckCircle2 },
  { href: "/morosidad", label: "Cobranza Morosos", icon: MailWarning },
  { href: "/reportes", label: "Reportes PDF / Excel", icon: FileSpreadsheet },
  { href: "/plan", label: "Plan y Seguridad", icon: ShieldCheck },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeMembresia, setActiveCondominioId, logout } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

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

  if (loading || !user || !activeMembresia) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400">
        Cargando panel administrativo...
      </div>
    );
  }

  const condo = activeMembresia.condominio;

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Sidebar Desktop */}
      <aside className="hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:flex">
        <div className="flex h-16 items-center gap-2.5 border-b border-slate-200 dark:border-slate-800 px-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100">CondoGest</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">Panel Ejecutivo</p>
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Navegación administrativa">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors duration-150 cursor-pointer",
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 shadow-xs"
                    : "text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2">
          <Link
            href="/portal"
            className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100 transition-colors"
          >
            <Smartphone className="h-4 w-4" />
            <span>Ver Portal Residente</span>
          </Link>
          <div className="rounded-lg bg-slate-50 p-3 border border-slate-200/70 dark:bg-slate-950/60 dark:border-slate-800">
            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">{user.nombre_completo || user.email}</p>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            <div className="mt-2 flex items-center justify-between">
              <Badge variant="info">{ROL_LABELS[activeMembresia.rol]}</Badge>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-rose-600 dark:text-slate-400 dark:hover:text-rose-400 transition-colors cursor-pointer"
              >
                <LogOut className="h-3.5 w-3.5" />
                Salir
              </button>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-950/60" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white dark:bg-slate-900 shadow-xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">
                  <Building2 className="h-4 w-4" />
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-slate-100">CondoGest</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-1 p-3">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-3 text-sm font-medium transition-colors",
                      active
                        ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950"
                        : "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 dark:border-slate-800 p-4">
              <button
                type="button"
                onClick={handleLogout}
                className="flex w-full items-center justify-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 py-2.5 text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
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
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden cursor-pointer"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="relative flex items-center gap-2 min-w-0">
              <label htmlFor="condominio-selector" className="sr-only">
                Seleccionar condominio activo
              </label>
              <div className="relative flex items-center">
                <select
                  id="condominio-selector"
                  value={condo.id}
                  onChange={(e) => setActiveCondominioId(e.target.value)}
                  className="h-10 appearance-none rounded-lg border border-slate-200 bg-slate-50 pl-3 pr-9 text-sm font-semibold text-slate-900 hover:border-slate-300 focus:outline-none focus:ring-2 focus:ring-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-slate-600 dark:focus:ring-slate-300 cursor-pointer max-w-[220px] sm:max-w-xs truncate"
                >
                  {user.membresias.map((m) => (
                    <option key={m.condominio.id} value={m.condominio.id}>
                      {m.condominio.nombre} ({m.condominio.moneda_base})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2.5 h-4 w-4 text-slate-500 dark:text-slate-400" />
              </div>

              <div className="hidden sm:flex items-center gap-2">
                <Badge variant="default" className="font-mono">
                  {condo.rif}
                </Badge>
                <Badge variant="success">Base: {condo.moneda_base}</Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400">
              Fondo Reserva: <strong className="text-slate-800 dark:text-slate-200">{condo.porcentaje_fondo_reserva}%</strong>
            </span>
            <ThemeToggle />
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6 lg:p-8">{children}</main>
      </div>
    </div>
  );
}

