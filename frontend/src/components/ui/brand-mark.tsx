import React from "react";
import { cn } from "@/lib/format";

export interface BrandMarkProps {
  size?: "sm" | "md" | "lg";
  variant?: "surface" | "subtle" | "sidebar";
  className?: string;
}

const SIZE_STYLES = {
  sm: { box: "h-10 w-10 rounded-2xl", svg: 20 },
  md: { box: "h-12 w-12 rounded-2xl", svg: 24 },
  lg: { box: "h-16 w-16 rounded-3xl", svg: 32 },
} as const;

/**
 * Emblema arquitectónico oficial de CondoGest (trazo geométrico Latón + Contraste).
 * Se adapta automáticamente a superficies claras, oscuras y al sidebar Grafito.
 */
export function BrandMark({ size = "sm", variant = "subtle", className }: BrandMarkProps) {
  const { box, svg } = SIZE_STYLES[size];
  const surfaceClass =
    variant === "surface"
      ? "neu-surface"
      : variant === "sidebar"
        ? "neu-surface border-[var(--neu-accent)]/35"
        : "neu-subtle";

  return (
    <div
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center text-[var(--neu-text-primary)]",
        box,
        surfaceClass,
        className
      )}
    >
      <svg
        width={svg}
        height={svg}
        viewBox="0 0 24 24"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        <path
          d="M4 20V7.2L12 3L20 7.2V20"
          stroke="var(--neu-brass, #a4722e)"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M9 20V11.5H15V20"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinejoin="round"
        />
        <path
          d="M12 7.2V9.2"
          stroke="var(--neu-brass, #a4722e)"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
        <path
          d="M3 20H21"
          stroke="var(--neu-brass, #a4722e)"
          strokeWidth="1.9"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
