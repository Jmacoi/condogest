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
      <div className="flex min-h-screen items-center justify-center bg-[var(--neu-bg)] p-4">
        <div className="neu-surface px-6 py-4 text-sm font-medium text-[var(--neu-text-secondary)]">
          Cargando portal del residente...
        </div>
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
    <div className="min-h-screen bg-[var(--neu-bg)] text-[var(--neu-text-primary)] pb-12">
      <div className="sticky top-3 z-30 mx-auto max-w-2xl px-4 pt-3">
        <header className="neu-surface flex min-h-16 items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              {user.membresias.length > 1 ? (
                <div className="relative flex items-center">
                  <select
                    aria-label="Seleccionar condominio"
                    value={condo.id}
                    onChange={(e) => setActiveCondominioId(e.target.value)}
                    className="appearance-none bg-transparent pr-6 text-sm font-bold text-[var(--neu-text-primary)] focus:outline-none cursor-pointer truncate max-w-[170px] sm:max-w-xs"
                  >
                    {user.membresias.map((m) => (
                      <option
                        key={m.condominio.id}
                        value={m.condominio.id}
                        className="bg-[var(--neu-bg)] text-[var(--neu-text-primary)]"
                      >
                        {m.condominio.nombre}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-0 h-4 w-4 text-[var(--neu-text-secondary)]" />
                </div>
              ) : (
                <p className="text-sm font-bold text-[var(--neu-text-primary)] truncate">{condo.nombre}</p>
              )}
              <p className="text-xs text-[var(--neu-text-secondary)] truncate">
                {user.nombre_completo || user.email}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ThemeToggle />
            {canAccessAdmin && (
              <Link
                href="/dashboard"
                className="neu-button min-h-10 px-3 py-1.5 text-xs"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Admin</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              className="neu-button neu-button--danger min-h-10 px-3 py-1.5 text-xs"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Salir</span>
            </button>
          </div>
        </header>
      </div>

      <main className="mx-auto w-full max-w-2xl px-4 pt-5">{children}</main>
    </div>
  );
}

