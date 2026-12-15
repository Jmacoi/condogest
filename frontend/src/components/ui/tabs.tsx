"use client";

import React, { useRef } from "react";
import { cn } from "@/lib/format";

export interface TabItem<T extends string = string> {
  value: T;
  label: string;
  badge?: number | string;
  icon?: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}

interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  fullWidth?: boolean;
}

export function Tabs<T extends string = string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  fullWidth = false,
}: TabsProps<T>) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  function handleKeyDown(e: React.KeyboardEvent, idx: number) {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % items.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = items.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      onChange(items[nextIdx].value);
      tabRefs.current[nextIdx]?.focus();
    }
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={cn(
        "neu-pressed inline-flex flex-wrap gap-1 rounded-[14px] p-1",
        fullWidth && "flex w-full",
        className
      )}
    >
      {items.map((item, idx) => {
        const selected = item.value === value;
        const Icon = item.icon;
        return (
          <button
            key={item.value}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${item.value}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(item.value)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "inline-flex min-h-[38px] items-center justify-center gap-1.5 rounded-[10px] px-3.5 py-2 text-xs font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2",
              fullWidth && "flex-1",
              selected
                ? "bg-[var(--neu-bg)] text-[var(--neu-accent)] shadow-[var(--neu-elevation-sm)]"
                : "text-[var(--neu-text-secondary)] hover:text-[var(--neu-text-primary)]"
            )}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden={true} />}
            <span className="truncate">{item.label}</span>
            {item.badge !== undefined && item.badge !== null && item.badge !== 0 && (
              <span
                className={cn(
                  "inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                  selected
                    ? "bg-[var(--neu-success-soft)] text-[var(--neu-accent)]"
                    : "bg-[var(--neu-surface-subtle)] text-[var(--neu-text-secondary)]"
                )}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
