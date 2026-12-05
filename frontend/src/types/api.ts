export type MonedaBase = "USD" | "EUR";
export type MonedaOriginal = "VES" | "USD" | "EUR";
export type RolUsuario = "superadmin" | "administrador" | "junta" | "propietario" | "inquilino";

export interface CondominioResumen {
  id: string;
  nombre: string;
  rif: string;
  direccion: string;
  moneda_base: MonedaBase;
  metodo_calculo: "alicuota" | "cuota_fija" | "mixto";
  porcentaje_fondo_reserva: string;
  dia_vencimiento: number;
}

export interface Membresia {
  id: string;
  rol: RolUsuario;
  condominio: CondominioResumen;
}

export interface UsuarioMe {
  id: string;
  email: string;
  nombre_completo: string;
  telefono: string;
  membresias: Membresia[];
}

export interface TasasSnapshot {
  fecha_usd: string | null;
  usd_ves: string | null;
  fecha_eur: string | null;
  eur_ves: string | null;
  eur_usd: string | null;
}

export interface Inmueble {
  id: string;
  torre_o_zona: string;
  identificador: string;
  alicuota: string;
  saldo_a_favor_base: string;
  propietario_email: string;
  propietario_nombre: string;
  inquilino_email: string | null;
  deuda_base: string;
}

export interface Periodo {
  id: string;
  anio: number;
  mes: number;
  estado: "borrador" | "emitido" | "cerrado";
  fecha_emision: string | null;
  total_gastos_base: string;
  cantidad_gastos: number;
  cantidad_avisos: number;
}

export interface Gasto {
  id: string;
  periodo: string;
  categoria: string;
  descripcion: string;
  proveedor: string;
  monto_base: string;
  tipo_reparto: "alicuota" | "cuota_fija" | "individual";
  inmueble: string | null;
  inmueble_label: string | null;
  archivo_factura_url: string | null;
  anulado: boolean;
  creado_en: string;
}

export interface DetalleAviso {
  id: string;
  concepto: string;
  monto_correspondiente_base: string;
}

export interface AvisoCobro {
  id: string;
  inmueble: string;
  inmueble_label: string;
  periodo: string;
  periodo_label: string;
  numero_recibo: string;
  monto_total_base: string;
  monto_pagado_base: string;
  saldo_pendiente_base: string;
  estado: "pendiente" | "parcial" | "pagado" | "anulado";
  fecha_vencimiento: string;
  detalles: DetalleAviso[];
}

export type MetodoPago =
  | "pago_movil"
  | "transferencia_ves"
  | "zelle"
  | "efectivo_usd"
  | "usdt"
  | "efectivo_eur"
  | "transferencia_eur";

export interface Pago {
  id: string;
  inmueble: string;
  inmueble_label: string;
  usuario_reporta_nombre?: string;
  usuario_reporta_email?: string;
  fecha_pago: string;
  metodo: MetodoPago;
  referencia: string;
  moneda_original: MonedaOriginal;
  monto_original: string;
  tasa_aplicada: string;
  monto_equivalente_base: string;
  comprobante_img_url: string | null;
  estado: "por_validar" | "aprobado" | "rechazado";
  validado_por_email?: string | null;
  motivo_rechazo: string | null;
  creado_en?: string;
}

export interface DashboardAdminData {
  moneda_base: MonedaBase;
  tasas: TasasSnapshot;
  recaudacion_mes_base: string;
  facturado_total_base: string;
  deuda_total_base: string;
  porcentaje_morosidad: string;
  pagos_por_validar: number;
  total_inmuebles: number;
  inmuebles_solventes: number;
  inmuebles_morosos: number;
  serie_mensual: {
    periodo: string;
    facturado_base: string;
    recaudado_base: string;
    pendiente_base: string;
  }[];
}

export interface ResidenteInmuebleResumen {
  id: string;
  torre_o_zona: string;
  identificador: string;
  label: string;
  alicuota: string;
  saldo_a_favor_base: string;
  deuda_base: string;
  solvente: boolean;
}

export interface ResidenteResumenData {
  moneda_base: MonedaBase;
  deuda_total_base: string;
  saldo_a_favor_total_base: string;
  equivalentes: {
    ves: string;
    otra: string;
    otra_moneda: MonedaBase;
    tasa_base_ves: string;
    tasa_otra_ves: string;
  } | null;
  tasas: TasasSnapshot;
  inmuebles: ResidenteInmuebleResumen[];
  avisos: AvisoCobro[];
  pagos: Pago[];
}

