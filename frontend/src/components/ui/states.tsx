import React from "react";
import { AlertTriangle, Inbox, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/format";

interface EmptyStateProps {
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  description?: string;
  action?:
    | {
        label: string;
        onClick: () => void;
        variant?: "primary" | "outline" | "default";
      }
    | React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  const isActionConfig =
    action !== null &&
    typeof action === "object" &&
    !React.isValidElement(action) &&
    "label" in action &&
    "onClick" in action;

  return (
    <div
      className={cn(
        "neu-subtle flex flex-col items-center justify-center px-6 py-10 text-center",
        className
      )}
    >
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--neu-bg)] text-[var(--neu-text-secondary)] shadow-[var(--neu-elevation-sm)]">
        <Icon className="h-5 w-5" aria-hidden={true} />
      </div>
      <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{title}</p>
      {description && (
        <p className="mt-1 max-w-md text-xs text-[var(--neu-text-secondary)]">{description}</p>
      )}
      {action &&
        (isActionConfig ? (
          <Button
            type="button"
            size="sm"
            variant={action.variant ?? "primary"}
            onClick={action.onClick}
            className="mt-4"
          >
            {action.label}
          </Button>
        ) : (
          <div className="mt-4">{action}</div>
        ))}
    </div>
  );
}

interface ErrorStateProps {
  title?: string;
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

export function ErrorState({
  title = "No se pudo cargar esta sección",
  message,
  onRetry,
  retrying = false,
  className,
}: ErrorStateProps) {
  return (
    <Card className={className}>
      <CardContent className="p-6">
        <div
          role="alert"
          className="neu-subtle flex flex-col items-start justify-between gap-4 p-4 sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-3 min-w-0">
            <AlertTriangle
              className="mt-0.5 h-5 w-5 shrink-0 text-[var(--neu-danger)]"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[var(--neu-text-primary)]">{title}</p>
              <p className="mt-0.5 text-xs text-[var(--neu-danger)]">{message}</p>
            </div>
          </div>
          {onRetry && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={onRetry}
              isLoading={retrying}
              className="shrink-0"
            >
              {!retrying && <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
              Reintentar
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2.5 py-2" aria-busy="true" aria-label="Cargando datos">
      {Array.from({ length: rows }).map((_, r) => (
        <div
          key={r}
          className="grid gap-3 rounded-xl bg-[var(--neu-surface-subtle)] p-3.5 animate-pulse"
          style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        >
          {Array.from({ length: cols }).map((__, c) => (
            <div key={c} className="h-4 rounded-md bg-[var(--neu-shadow-dark)]/25" />
          ))}
        </div>
      ))}
    </div>
  );
}
