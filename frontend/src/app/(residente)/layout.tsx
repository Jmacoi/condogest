"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, LogOut, ChevronDown, LayoutDashboard, Menu, X, Home, UserCircle2 } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { isAdminRole, ROL_LABELS } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { MiPerfilModal } from "@/components/usuario/mi-perfil-modal";

export default function ResidenteLayout({ children }: { children: React.ReactNode }) {
  const { user, loading, activeMembresia, setActiveCondominioId, logout } = useAuth();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [perfilOpen, setPerfilOpen] = useState(false);
  const drawerRef = useFocusTrap<HTMLElement>(mobileMenuOpen, () => setMobileMenuOpen(false));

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
      <div className="flex min-h-dvh items-center justify-center bg-[var(--neu-bg)] p-4">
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
    <div className="min-h-dvh overflow-x-clip bg-[var(--neu-bg)] text-[var(--neu-text-primary)] pb-12">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] neu-button neu-button--primary text-xs"
      >
        Saltar al contenido principal
      </a>

      {/* Mobile Side Panel (Drawer) */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex sm:hidden"
          role="dialog"
          aria-modal="true"
          aria-label="Menú del portal residente"
        >
          <div
            className="fixed inset-0 bg-slate-950/45 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside
            ref={drawerRef}
            tabIndex={-1}
            className="neu-sidebar relative z-10 flex w-72 max-w-[85vw] flex-col rounded-r-[20px] bg-[var(--neu-bg)] shadow-[var(--neu-elevation-lg)] focus:outline-none"
          >
            <div className="flex h-20 items-center justify-between px-5">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-subtle text-[var(--neu-accent)]">
                  <Building2 className="h-5 w-5" aria-hidden="true" />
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
                <X className="h-5 w-5" aria-hidden="true" />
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
                    <ChevronDown
                      className="pointer-events-none absolute right-3 h-4 w-4 text-[var(--neu-text-secondary)]"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              )}

              <nav className="space-y-2" aria-label="Navegación residente">
                <Link
                  href="/portal"
                  aria-current="page"
                  onClick={() => setMobileMenuOpen(false)}
                  className="neu-pressed flex min-h-[44px] items-center gap-3 rounded-[12px] px-4 py-2.5 text-sm font-semibold text-[var(--neu-accent)]"
                >
                  <Home className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Mi Estado de Cuenta</span>
                </Link>

                {canAccessAdmin && (
                  <Link
                    href="/dashboard"
                    onClick={() => setMobileMenuOpen(false)}
                    className="flex min-h-[44px] items-center gap-3 rounded-[12px] px-4 py-2.5 text-sm font-medium text-[var(--neu-text-secondary)] transition-colors hover:bg-[var(--neu-surface-subtle)] hover:text-[var(--neu-text-primary)]"
                  >
                    <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Panel Administrativo</span>
                  </Link>
                )}
              </nav>

              <div className="neu-subtle p-3.5">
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
                <UserCircle2 className="h-4 w-4" aria-hidden="true" />
                Mi Perfil y Seguridad
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="neu-button neu-button--danger w-full text-sm"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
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
              aria-expanded={mobileMenuOpen}
              className="neu-button h-11 w-11 shrink-0 p-0 rounded-2xl sm:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="hidden sm:flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl neu-subtle text-[var(--neu-accent)]">
              <Building2 className="h-5 w-5" aria-hidden="true" />
            </div>

            <div className="min-w-0 flex-1">
              {user.membresias.length > 1 ? (
                <div className="relative flex items-center max-w-full">
                  <select
                    aria-label="Seleccionar condominio"
                    value={condo.id}
                    onChange={(e) => setActiveCondominioId(e.target.value)}
                    className="w-full appearance-none rounded-lg bg-transparent pr-6 text-sm font-bold text-[var(--neu-text-primary)] focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2 cursor-pointer truncate"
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
                  <ChevronDown
                    className="pointer-events-none absolute right-0 h-4 w-4 text-[var(--neu-text-secondary)]"
                    aria-hidden="true"
                  />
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
              <UserCircle2 className="h-4 w-4" aria-hidden="true" />
              <span>Perfil</span>
            </button>
            {canAccessAdmin && (
              <Link
                href="/dashboard"
                className="hidden sm:inline-flex neu-button min-h-10 px-3 py-1.5 text-xs"
              >
                <LayoutDashboard className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Admin</span>
              </Link>
            )}
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Cerrar sesión"
              className="hidden sm:inline-flex neu-button neu-button--danger min-h-10 px-3 py-1.5 text-xs"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Salir</span>
            </button>
          </div>
        </header>
      </div>

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-2xl px-3.5 pt-5 sm:px-4 focus:outline-none">
        {children}
      </main>
      <MiPerfilModal open={perfilOpen} onClose={() => setPerfilOpen(false)} />
    </div>
  );
}

