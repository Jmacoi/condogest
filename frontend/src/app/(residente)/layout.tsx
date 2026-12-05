"use client";

import React, { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, LogOut, ChevronDown, LayoutDashboard } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole } from "@/lib/format";
import { ThemeToggle } from "@/components/ui/theme-toggle";

export default function ResidenteLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeMembresia, setActiveCondominioId, logout } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace("/login");
    }
  }, [user, loading, router]);

  if (loading || !user || !activeMembresia) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 dark:bg-slate-950 text-sm text-slate-600 dark:text-slate-400">
        Cargando portal del residente...
      </div>
    );
  }

  const condo = activeMembresia.condominio;
  const canAccessAdmin = isAdminRole(activeMembresia.rol);

  function handleLogout() {
    logout();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 pb-12">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-slate-900/95 backdrop-blur-xs">
        <div className="mx-auto flex h-16 max-w-2xl items-center justify-between gap-2 px-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              {user.membresias.length > 1 ? (
                <div className="relative flex items-center">
                  <select
                    aria-label="Seleccionar condominio"
                    value={condo.id}
                    onChange={(e) => setActiveCondominioId(e.target.value)}
                    className="appearance-none bg-transparent pr-6 text-sm font-bold text-slate-900 dark:text-slate-100 focus:outline-none cursor-pointer truncate max-w-[180px] sm:max-w-xs"
                  >
                    {user.membresias.map((m) => (
                      <option key={m.condominio.id} value={m.condominio.id} className="dark:bg-slate-900">
                        {m.condominio.nombre}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-0 h-4 w-4 text-slate-500 dark:text-slate-400" />
                </div>
              ) : (
                <p className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">{condo.nombre}</p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.nombre_completo || user.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <ThemeToggle />
            {canAccessAdmin && (
              <Link
                href="/dashboard"
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              className="inline-flex h-9 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-rose-600 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-rose-400 transition-colors cursor-pointer"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl px-4 pt-5">{children}</main>
    </div>
  );
}

