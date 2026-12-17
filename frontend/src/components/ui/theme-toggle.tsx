"use client";

import React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/theme-context";
import { cn } from "@/lib/format";

export function ThemeToggle({ className }: { className?: string }) {
  const { resolvedTheme, toggleTheme } = useTheme();
  const isDark = resolvedTheme === "dark";

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? "Cambiar a modo claro" : "Cambiar a modo noche"}
      title={isDark ? "Modo claro" : "Modo noche"}
      className={cn("neu-button min-h-0 h-11 w-11 rounded-full p-0", className)}
    >
      {isDark ? <Sun className="h-5 w-5 text-[var(--neu-brass)]" /> : <Moon className="h-5 w-5" />}
    </button>
  );
}
