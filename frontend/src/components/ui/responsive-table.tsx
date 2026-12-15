import React from "react";
import { cn } from "@/lib/format";

interface ResponsiveTableProps {
  caption: string;
  ariaLabel?: string;
  className?: string;
  children: React.ReactNode;
}

/**
 * Contenedor de tabla responsivo y accesible:
 * - Contiene el scroll horizontal dentro de la tabla sin desbordar la página.
 * - Focusable por teclado (tabIndex=0 + role="region") para llegar a columnas lejanas.
 * - Incluye <caption> oculto visualmente para lectores de pantalla.
 */
export function ResponsiveTable({
  caption,
  ariaLabel,
  className,
  children,
}: ResponsiveTableProps) {
  return (
    <div
      role="region"
      aria-label={ariaLabel ?? caption}
      tabIndex={0}
      className={cn(
        "min-w-0 w-full overflow-x-auto rounded-xl focus-visible:outline-2 focus-visible:outline-[var(--neu-accent)] focus-visible:outline-offset-2",
        className
      )}
    >
      <table className="w-full text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}
