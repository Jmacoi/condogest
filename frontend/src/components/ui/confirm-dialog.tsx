"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label, Textarea } from "@/components/ui/input";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void | Promise<void>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: "primary" | "destructive";
  loading?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirmar",
  cancelLabel = "Cancelar",
  variant = "primary",
  loading = false,
  requireReason = false,
  reasonLabel = "Motivo",
  reasonPlaceholder = "Indica el motivo de esta acción...",
}: ConfirmDialogProps) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const disabled = loading || (requireReason && reason.trim().length < 3);

  return (
    <Dialog open={open} onClose={loading ? () => {} : onClose} title={title} maxWidthClass="max-w-md">
      <div className="space-y-4">
        <div className="neu-subtle flex items-start gap-3 rounded-2xl p-4 text-sm text-[var(--neu-text-primary)]">
          <AlertTriangle
            className={`mt-0.5 h-5 w-5 shrink-0 ${
              variant === "destructive" ? "text-[var(--neu-danger)]" : "text-[var(--neu-warning)]"
            }`}
            aria-hidden="true"
          />
          <p>{description}</p>
        </div>

        {requireReason && (
          <div>
            <Label htmlFor="confirm-reason">
              {reasonLabel} <span className="text-[var(--neu-danger)]" aria-hidden="true">*</span>
            </Label>
            <Textarea
              id="confirm-reason"
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              aria-describedby="confirm-reason-hint"
              aria-invalid={reason.length > 0 && reason.trim().length < 3 ? true : undefined}
              required
            />
            <p id="confirm-reason-hint" className="mt-1.5 text-xs text-[var(--neu-text-secondary)]">
              {reason.trim().length < 3
                ? "Escribe al menos 3 caracteres para habilitar la confirmación."
                : "Motivo válido."}
            </p>
          </div>
        )}

        <div className="flex justify-end gap-2.5 pt-1">
          <Button type="button" variant="outline" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={variant}
            disabled={disabled}
            isLoading={loading}
            onClick={() => void onConfirm(reason.trim())}
          >
            {loading ? "Procesando..." : confirmLabel}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
