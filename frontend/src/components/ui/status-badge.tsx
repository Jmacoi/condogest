import * as React from "react";
import { Check, Clock, AlertCircle, Info } from "lucide-react";
import { cn } from "@/lib/format";

export type FinancialStatus = "solvente" | "pendiente" | "moroso" | "informativo";

const STATUS_CONFIG: Record<
  FinancialStatus,
  {
    defaultLabel: string;
    bg: string;
    text: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  }
> = {
  solvente: {
    defaultLabel: "Pagado",
    bg: "bg-[var(--success-bg)]",
    text: "text-[var(--success-text)]",
    icon: Check,
  },
  pendiente: {
    defaultLabel: "Por verificar",
    bg: "bg-[var(--warning-bg)]",
    text: "text-[var(--warning-text)]",
    icon: Clock,
  },
  moroso: {
    defaultLabel: "Vencido",
    bg: "bg-[var(--danger-bg)]",
    text: "text-[var(--danger-text)]",
    icon: AlertCircle,
  },
  informativo: {
    defaultLabel: "Informativo",
    bg: "bg-[var(--info-bg)]",
    text: "text-[var(--info-text)]",
    icon: Info,
  },
};

export interface FinancialStatusBadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  status: FinancialStatus;
  label?: string;
}

export function FinancialStatusBadge({
  status,
  label,
  className,
  ...props
}: FinancialStatusBadgeProps) {
  const cfg = STATUS_CONFIG[status];
  const Icon = cfg.icon;

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold leading-5",
        cfg.bg,
        cfg.text,
        className
      )}
      {...props}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 stroke-[2.25]" aria-hidden={true} />
      <span>{label ?? cfg.defaultLabel}</span>
    </span>
  );
}
