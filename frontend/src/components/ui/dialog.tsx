"use client";

import React, { useEffect, useId } from "react";
import { X } from "lucide-react";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  maxWidthClass?: string;
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  maxWidthClass = "max-w-lg",
}: DialogProps) {
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        className={`neu-surface w-full ${maxWidthClass} max-h-[90vh] overflow-y-auto`}
        style={{ boxShadow: "var(--neu-elevation-lg)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 p-5 pb-3 sm:p-6 sm:pb-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-semibold text-[var(--neu-text-primary)]">
              {title}
            </h2>
            {description && <p className="mt-0.5 text-sm text-[var(--neu-text-secondary)]">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar ventana"
            className="neu-button min-h-0 h-11 w-11 shrink-0 rounded-full p-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-5 pt-2 sm:p-6 sm:pt-2">{children}</div>
      </div>
    </div>
  );
}
