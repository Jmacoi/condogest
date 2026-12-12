"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, LogOut, ChevronDown, LayoutDashboard, Menu, X, Home, UserCircle2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole, ROL_LABELS } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { MiPerfilModal } from "@/components/usuario/mi-perfil-modal";

export default function ResidenteLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeMembresia, setActiveCondominioId, logout } = useAuth();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [perfilOpen, setPerfilOpen] = useState(false);

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
    } else if (!activeMembresia) {
      router.replace("/dashboard");
    }
  }, [user, loading, activeMembresia, router]);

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
    setMobileMenuOpen(false);
    logout();
    router.replace("/login");
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-[var(--neu-bg)] text-[var(--neu-text-primary)] pb-12">
      {/* Mobile Side Panel (Drawer) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex sm:hidden">
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col rounded-r-[22px] bg-[var(--neu-bg)] shadow-[var(--neu-elevation-lg)]">
            <div className="flex h-20 items-center justify-between px-5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
                  <Building2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-bold text-[var(--neu-text-primary)]">CondoGest</p>
                  <p className="text-xs text-[var(--neu-text-secondary)] truncate">Portal Residente</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Cerrar menú"
                className="neu-button h-11 w-11 shrink-0 p-0 rounded-2xl"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-4 py-2">
              {user.membresias.length > 1 && (
                <div>
                  <label
                    htmlFor="residente-condo-drawer"
                    className="mb-1.5 block text-xs font-semibold text-[var(--neu-text-secondary)]"
                  >
                    Condominio activo
                  </label>
                  <div className="relative flex items-center">
                    <select
                      id="residente-condo-drawer"
                      value={condo.id}
                      onChange={(e) => {
                        setActiveCondominioId(e.target.value);
                        setMobileMenuOpen(false);
                      }}
                      className="neu-input h-11 min-h-0 appearance-none py-2 pl-4 pr-9 text-sm font-semibold cursor-pointer truncate"
                    >
                      {user.membresias.map((m) => (
                        <option key={m.condominio.id} value={m.condominio.id}>
                          {m.condominio.nombre}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-3 h-4 w-4 text-[var(--neu-text-secondary)]" />
                  </div>
                </div>
              )}

              <nav className="space-y-2" aria-label="Navegación residente">
                <Link
                  href="/portal"
                  onClick={() => setMobileMenuOpen(false)}
                  className="neu-pressed flex min-h-[44px] items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold text-[var(--neu-accent)]"
                >
                  <Home className="h-4 w-4 shrink-0" />
                  <span>Mi Estado de Cuenta</span>
                </Link>

                {canAccessAdmin && (
                  <Link
                    href="/dashboard"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[44px] items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-medium text-[var(--neu-text-secondary)] transition-all hover:text-[var(--neu-text-primary)] hover:shadow-[var(--neu-elevation-sm)]"
                  >
                    <LayoutDashboard className="h-4 w-4 shrink-0" />
                    <span>Panel Administrativo</span>
                  </Link>
                )}
              </nav>

              <div className="neu-pressed rounded-2xl p-3.5">
                <p className="text-xs font-semibold text-[var(--neu-text-primary)] truncate">
                  {user.nombre_completo || user.email}
                </p>
                <p className="text-xs text-[var(--neu-text-secondary)] truncate">{user.email}</p>
                <div className="mt-2.5">
                  <Badge variant="info">{ROL_LABELS[activeMembresia.rol]}</Badge>
                </div>
              </div>
            </div>

            <div className="p-4 space-y-2.5">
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

      {/* Top Bar */}
      <div className="sticky top-3 z-30 mx-auto max-w-2xl px-3.5 pt-3 sm:px-4">
        <header className="neu-surface flex min-h-16 items-center justify-between gap-3 px-3.5 py-2.5 sm:px-4">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menú"
              className="neu-button h-11 w-11 shrink-0 p-0 rounded-2xl sm:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-pressed text-[var(--neu-accent)]">
              <Building2 className="h-5 w-5" />
            </div>

            <div className="min-w-0 flex-1">
              {user.membresias.length > 1 ? (
                <div className="relative flex items-center max-w-full">
                  <select
                    aria-label="Seleccionar condominio"
                    value={condo.id}
                    onChange={(e) => setActiveCondominioId(e.target.value)}
                    className="w-full appearance-none bg-transparent pr-6 text-sm font-bold text-[var(--neu-text-primary)] focus:outline-none cursor-pointer truncate"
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

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => setPerfilOpen(true)}
              aria-label="Mi Perfil y Seguridad"
              className="hidden sm:inline-flex neu-button min-h-10 px-3 py-1.5 text-xs"
            >
              <UserCircle2 className="h-4 w-4" />
              <span>Perfil</span>
            </button>
            {canAccessAdmin && (
              <Link
                href="/dashboard"
                className="hidden sm:inline-flex neu-button min-h-10 px-3 py-1.5 text-xs"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span>Admin</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              className="hidden sm:inline-flex neu-button neu-button--danger min-h-10 px-3 py-1.5 text-xs"
            >
              <LogOut className="h-4 w-4" />
              <span>Salir</span>
            </button>
          </div>
        </header>
      </div>

      <main className="mx-auto w-full max-w-2xl px-3.5 pt-5 sm:px-4">{children}</main>
      <MiPerfilModal open={perfilOpen} onClose={() => setPerfilOpen(false)} />
    </div>
  );
}

