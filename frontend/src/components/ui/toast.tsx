"use client";

import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

interface ToastContextValue {
  show: (type: ToastType, message: string) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  info: (message: string) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    (type: ToastType, message: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
      const duration = type === "error" ? 7000 : 4500;
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      show,
      success: (msg) => show("success", msg),
      error: (msg) => show("error", msg),
      info: (msg) => show("info", msg),
      dismiss,
    }),
    [show, dismiss]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notificaciones"
        className="pointer-events-none fixed inset-x-3 bottom-4 z-[60] flex flex-col items-end gap-2.5 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-full sm:max-w-sm"
      >
        {toasts.map((t) => {
          const isError = t.type === "error";
          const Icon = t.type === "success" ? CheckCircle2 : isError ? AlertCircle : Info;
          const colorClass =
            t.type === "success"
              ? "text-[var(--neu-accent)]"
              : isError
                ? "text-[var(--neu-danger)]"
                : "text-[var(--neu-info)]";

          return (
            <div
              key={t.id}
              role={isError ? "alert" : "status"}
              aria-live={isError ? "assertive" : "polite"}
              className="pointer-events-auto neu-surface flex w-full items-start gap-3 p-3.5 text-sm shadow-[var(--neu-elevation-lg)]"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${colorClass}`} aria-hidden="true" />
              <p className="min-w-0 flex-1 font-medium text-[var(--neu-text-primary)]">{t.message}</p>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Cerrar notificación"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)] cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast debe usarse dentro de ToastProvider");
  }
  return ctx;
}
