import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

const ACCESS_KEY = "condo_access_token";
const REFRESH_KEY = "condo_refresh_token";
const CONDOMINIO_KEY = "condo_active_id";

export const tokenStorage = {
  getAccess: () => (typeof window !== "undefined" ? localStorage.getItem(ACCESS_KEY) : null),
  getRefresh: () => (typeof window !== "undefined" ? localStorage.getItem(REFRESH_KEY) : null),
  getCondominioId: () => (typeof window !== "undefined" ? localStorage.getItem(CONDOMINIO_KEY) : null),
  setTokens: (access: string, refresh?: string) => {
    if (typeof window === "undefined") return;
    localStorage.setItem(ACCESS_KEY, access);
    if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
  },
  setCondominioId: (id: string | null) => {
    if (typeof window === "undefined") return;
    if (id) localStorage.setItem(CONDOMINIO_KEY, id);
    else localStorage.removeItem(CONDOMINIO_KEY);
  },
  clear: () => {
    if (typeof window === "undefined") return;
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(CONDOMINIO_KEY);
  },
};

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 65000,
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = tokenStorage.getAccess();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  const condoId = tokenStorage.getCondominioId();
  if (condoId && !config.headers["X-Condominio-ID"]) {
    config.headers["X-Condominio-ID"] = condoId;
  }
  return config;
});

let refreshPromise: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  const refresh = tokenStorage.getRefresh();
  if (!refresh) return null;
  try {
    const res = await axios.post<{ access: string; refresh?: string }>(`${API_BASE_URL}/auth/refresh/`, { refresh });
    tokenStorage.setTokens(res.data.access, res.data.refresh);
    return res.data.access;
  } catch {
    tokenStorage.clear();
    return null;
  }
}

api.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const original = error.config as (InternalAxiosRequestConfig & { _retry?: boolean }) | undefined;
    if (error.response?.status === 401 && original && !original._retry && !original.url?.includes("/auth/login/")) {
      original._retry = true;
      if (!refreshPromise) {
        refreshPromise = refreshAccessToken().finally(() => {
          refreshPromise = null;
        });
      }
      const newAccess = await refreshPromise;
      if (newAccess) {
        original.headers.Authorization = `Bearer ${newAccess}`;
        return api(original);
      }
      if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
        window.location.href = "/login";
      }
    }
    return Promise.reject(error);
  }
);

export function extractErrorMessage(err: unknown, fallback = "Ocurrió un error inesperado."): string {
  if (axios.isAxiosError(err)) {
    const raw = err.response?.data as unknown;
    if (!raw) return err.message || fallback;
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed || trimmed.startsWith("<")) return fallback;
      return trimmed.slice(0, 220);
    }
    if (Array.isArray(raw) && raw.length > 0) {
      const joined = raw.map(String).join(" • ").trim();
      if (joined) return joined;
    }
    if (typeof raw === "object") {
      const data = raw as Record<string, unknown>;
      if (typeof data.detail === "string" && data.detail.trim()) return data.detail.trim();
      if (Array.isArray(data.errores) && data.errores.length > 0) {
        return data.errores.map(String).join(" • ");
      }
      const firstKey = Object.keys(data)[0];
      if (firstKey) {
        const val = data[firstKey];
        if (Array.isArray(val) && val.length > 0) return `${firstKey}: ${String(val[0])}`;
        if (typeof val === "string" && val.trim()) return val.trim();
      }
    }
  }
  return fallback;
}

export async function downloadProtectedFile(endpoint: string, fallbackFilename: string): Promise<void> {
  const res = await api.get<Blob>(endpoint, { responseType: "blob" });
  const contentDisposition = res.headers["content-disposition"] as string | undefined;
  let filename = fallbackFilename;
  if (contentDisposition) {
    const match = /filename="?([^"]+)"?/i.exec(contentDisposition);
    if (match?.[1]) filename = match[1];
  }
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

