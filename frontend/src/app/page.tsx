"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { isAdminRole } from "@/lib/format";
import { Building2 } from "lucide-react";

export default function HomeRedirectPage() {
  const { user, loading, activeMembresia } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (user.membresias.length === 0 || isAdminRole(activeMembresia?.rol)) {
      router.replace("/dashboard");
    } else {
      router.replace("/portal");
    }
  }, [user, loading, activeMembresia, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[var(--neu-bg)] text-[var(--neu-text-secondary)]">
      <div className="neu-surface flex h-14 w-14 items-center justify-center rounded-2xl text-[var(--neu-accent)]">
        <Building2 className="h-7 w-7" />
      </div>
      <p className="text-sm font-medium">Cargando CondoGest...</p>
    </div>
  );
}

