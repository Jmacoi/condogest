"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, tokenStorage } from "@/lib/api";
import type { Membresia, UsuarioMe } from "@/types/api";

interface RegisterPayload {
  email: string;
  password: string;
  nombre_completo: string;
  telefono?: string;
}

interface AuthContextValue {
  user: UsuarioMe | null;
  loading: boolean;
  activeMembresia: Membresia | null;
  login: (email: string, password: string) => Promise<UsuarioMe>;
  register: (payload: RegisterPayload) => Promise<UsuarioMe>;
  logout: () => void;
  setActiveCondominioId: (id: string) => void;
  applyUser: (me: UsuarioMe) => void;
  refreshMe: () => Promise<UsuarioMe | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UsuarioMe | null>(null);
  const [activeCondoId, setActiveCondoIdState] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const syncCondominio = useCallback((me: UsuarioMe) => {
    const stored = tokenStorage.getCondominioId();
    const match = me.membresias.find((m) => m.condominio.id === stored) ?? me.membresias[0] ?? null;
    const chosenId = match?.condominio.id ?? null;
    tokenStorage.setCondominioId(chosenId);
    setActiveCondoIdState(chosenId);
  }, []);

  const refreshMe = useCallback(async (): Promise<UsuarioMe | null> => {
    const token = tokenStorage.getAccess();
    if (!token) {
      setUser(null);
      setActiveCondoIdState(null);
      setLoading(false);
      return null;
    }
    try {
      const res = await api.get<UsuarioMe>("/auth/me/");
      setUser(res.data);
      syncCondominio(res.data);
      return res.data;
    } catch {
      tokenStorage.clear();
      setUser(null);
      setActiveCondoIdState(null);
      return null;
    } finally {
      setLoading(false);
    }
  }, [syncCondominio]);

  useEffect(() => {
    void refreshMe();
  }, [refreshMe]);

  const login = useCallback(
    async (email: string, password: string): Promise<UsuarioMe> => {
      const res = await api.post<{ access: string; refresh: string }>("/auth/login/", { email, password });
      tokenStorage.setTokens(res.data.access, res.data.refresh);
      const meRes = await api.get<UsuarioMe>("/auth/me/");
      setUser(meRes.data);
      syncCondominio(meRes.data);
      return meRes.data;
    },
    [syncCondominio]
  );

  const register = useCallback(
    async (payload: RegisterPayload): Promise<UsuarioMe> => {
      const res = await api.post<{ access: string; refresh: string; usuario: UsuarioMe }>(
        "/auth/registro/",
        payload
      );
      tokenStorage.setTokens(res.data.access, res.data.refresh);
      setUser(res.data.usuario);
      syncCondominio(res.data.usuario);
      return res.data.usuario;
    },
    [syncCondominio]
  );

  const logout = useCallback(() => {
    const refresh = tokenStorage.getRefresh();
    if (refresh) {
      api.post("/auth/logout/", { refresh }).catch(() => {});
    }
    tokenStorage.clear();
    setUser(null);
    setActiveCondoIdState(null);
  }, []);

  const setActiveCondominioId = useCallback((id: string) => {
    tokenStorage.setCondominioId(id);
    setActiveCondoIdState(id);
  }, []);

  const applyUser = useCallback(
    (me: UsuarioMe) => {
      setUser(me);
      syncCondominio(me);
    },
    [syncCondominio]
  );

  const activeMembresia = useMemo(() => {
    if (!user) return null;
    return user.membresias.find((m) => m.condominio.id === activeCondoId) ?? user.membresias[0] ?? null;
  }, [user, activeCondoId]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loading,
      activeMembresia,
      login,
      register,
      logout,
      setActiveCondominioId,
      applyUser,
      refreshMe,
    }),
    [user, loading, activeMembresia, login, register, logout, setActiveCondominioId, applyUser, refreshMe]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth debe usarse dentro de AuthProvider");
  return ctx;
}

