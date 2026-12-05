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
    if (isAdminRole(activeMembresia?.rol)) {
      router.replace("/dashboard");
    } else {
      router.replace("/portal");
    }
  }, [user, loading, activeMembresia, router]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 text-slate-600 dark:bg-slate-950 dark:text-slate-400">
      <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-950 shadow-sm">
        <Building2 className="h-6 w-6" />
      </div>
      <p className="text-sm font-medium">Cargando CondoGest...</p>
    </div>
  );
}

