import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import type {
  MetodoPago,
  MonedaBase,
  MonedaOriginal,
  RolUsuario,
  TasasSnapshot,
  TipoGrupoInmueble,
  TipoUnidad,
} from "@/types/api";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatMoney(value: string | number | null | undefined, currency?: MonedaBase | MonedaOriginal): string {
  const num = Number(value ?? 0);
  const formatted = new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(num) ? num : 0);

  if (!currency) return formatted;
  if (currency === "VES") return `Bs.\u00A0${formatted}`;
  if (currency === "EUR") return `€\u00A0${formatted}`;
  return `$\u00A0${formatted}`;
}

export function formatRate(value: string | number | null | undefined): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num) || num <= 0) return "—";
  return new Intl.NumberFormat("es-VE", {
    minimumFractionDigits: 4,
    maximumFractionDigits: 4,
  }).format(num);
}

export function formatMonthYear(mes: number, anio: number): string {
  const meses = [
    "Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio",
    "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre",
  ];
  return `${meses[(mes - 1) % 12] ?? mes} ${anio}`;
}

export const METODO_LABELS: Record<MetodoPago, string> = {
  pago_movil: "Pago Móvil (Bs.)",
  transferencia_ves: "Transferencia Bancaria (Bs.)",
  zelle: "Zelle (USD)",
  efectivo_usd: "Efectivo (USD)",
  usdt: "USDT (Cripto)",
  efectivo_eur: "Efectivo (EUR)",
  transferencia_eur: "Transferencia (EUR)",
};

export const METODO_MONEDA: Record<MetodoPago, MonedaOriginal> = {
  pago_movil: "VES",
  transferencia_ves: "VES",
  zelle: "USD",
  efectivo_usd: "USD",
  usdt: "USD",
  efectivo_eur: "EUR",
  transferencia_eur: "EUR",
};

export const ROL_LABELS: Record<RolUsuario, string> = {
  superadmin: "Superadmin",
  administrador: "Administrador",
  junta: "Junta de Condominio",
  propietario: "Propietario",
  inquilino: "Inquilino",
};

export const TIPO_UNIDAD_LABELS: Record<TipoUnidad, string> = {
  apartamento: "Apartamento",
  casa: "Casa",
  local_comercial: "Local Comercial",
  oficina: "Oficina",
  townhouse: "Townhouse",
  estacionamiento: "Estacionamiento",
  deposito: "Depósito",
};

export const TIPO_GRUPO_LABELS: Record<TipoGrupoInmueble, string> = {
  edificio: "Edificio",
  torre: "Torre",
  piso: "Piso",
  zona: "Zona / Sector",
  manzana: "Manzana",
  otro: "Otro",
};

export function isAdminRole(rol: RolUsuario | null | undefined): boolean {
  return rol === "superadmin" || rol === "administrador" || rol === "junta";
}

/**
 * Calcula estimado en tiempo real del equivalente en moneda base (mismo algoritmo BCV que el backend).
 * El cálculo oficial y vinculante siempre lo ejecuta el backend con Decimal.
 */
export function estimarEquivalenteBase(
  montoOriginal: string,
  monedaOrigen: MonedaOriginal,
  monedaBase: MonedaBase,
  tasas: TasasSnapshot | null
): { equivalente: string; tasa: string } | null {
  const monto = Number(montoOriginal);
  if (!Number.isFinite(monto) || monto <= 0) return null;
  if (monedaOrigen === monedaBase) {
    return { equivalente: monto.toFixed(2), tasa: "1.000000" };
  }
  if (!tasas?.usd_ves || !tasas?.eur_ves) return null;
  const usd = Number(tasas.usd_ves);
  const eur = Number(tasas.eur_ves);
  if (usd <= 0 || eur <= 0) return null;

  const vesOf = (m: MonedaOriginal) => (m === "VES" ? 1 : m === "USD" ? usd : eur);
  const factor = vesOf(monedaOrigen) / vesOf(monedaBase);
  return {
    equivalente: (monto * factor).toFixed(2),
    tasa: factor.toFixed(6),
  };
}

/**
 * Construye enlace wa.me con mensaje prellenado de cobranza (unidad, deuda en moneda base + Bs. BCV y enlace al portal).
 */
export function buildWhatsAppCobranzaUrl(params: {
  condominioNombre: string;
  unidad: string;
  propietarioNombre?: string;
  deudaBase: string | number;
  monedaBase: MonedaBase;
  tasas?: TasasSnapshot | null;
  telefono?: string | null;
  portalUrl?: string;
}): string {
  const { condominioNombre, unidad, propietarioNombre, deudaBase, monedaBase, tasas, telefono, portalUrl } = params;
  const deudaNum = Number(deudaBase ?? 0);
  const montoStr = formatMoney(deudaNum, monedaBase);

  let bsFragment = "";
  const tasaStr = monedaBase === "EUR" ? tasas?.eur_ves : tasas?.usd_ves;
  const tasaNum = Number(tasaStr ?? 0);
  if (Number.isFinite(tasaNum) && tasaNum > 0 && deudaNum > 0) {
    bsFragment = ` (equiv. ${formatMoney(deudaNum * tasaNum, "VES")} a tasa BCV ${formatRate(tasaNum)})`;
  }

  const saludo = propietarioNombre ? `Hola ${propietarioNombre},` : "Estimado(a) propietario(a),";
  const link = portalUrl || (typeof window !== "undefined" ? `${window.location.origin}/portal` : "");
  const mensaje = [
    saludo,
    `Le recordamos desde la administración de ${condominioNombre} que la unidad ${unidad} presenta un saldo pendiente de ${montoStr}${bsFragment}.`,
    link ? `Puede consultar su aviso y reportar su pago en el portal: ${link}` : "",
    "¡Muchas gracias!",
  ]
    .filter(Boolean)
    .join("\n\n");

  let digits = (telefono || "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = `58${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith("4")) {
    digits = `58${digits}`;
  }

  const encoded = encodeURIComponent(mensaje);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

