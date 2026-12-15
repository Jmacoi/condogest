export type MonedaBase = "USD" | "EUR";
export type MonedaOriginal = "VES" | "USD" | "EUR";
export type RolUsuario = "superadmin" | "administrador" | "junta" | "propietario" | "inquilino";
export type TipoPropiedad =
  | "edificio"
  | "centro_comercial"
  | "urbanizacion"
  | "torre"
  | "condominio"
  | "mixto";

export interface CondominioResumen {
  id: string;
  nombre: string;
  tipo_propiedad?: TipoPropiedad;
  rif: string;
  direccion: string;
  moneda_base: MonedaBase;
  metodo_calculo: "alicuota" | "cuota_fija" | "mixto";
  porcentaje_fondo_reserva: string;
  dia_vencimiento: number;
  es_demo?: boolean;
  codigo_invitacion?: string;
  registro_residentes_activo?: boolean;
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
  email_verificado?: boolean;
  membresias: Membresia[];
}

export interface TasasSnapshot {
  fecha_usd: string | null;
  usd_ves: string | null;
  fecha_eur: string | null;
  eur_ves: string | null;
  eur_usd: string | null;
  ultima_actualizacion?: string | null;
}

export type TipoGrupoInmueble = "edificio" | "torre" | "piso" | "zona" | "manzana" | "otro";
export type TipoUnidad =
  | "apartamento"
  | "casa"
  | "local_comercial"
  | "oficina"
  | "townhouse"
  | "estacionamiento"
  | "deposito";

export interface GrupoInmueble {
  id: string;
  nombre: string;
  tipo: TipoGrupoInmueble;
  padre: string | null;
  orden: number;
  ruta_completa: string;
  cantidad_inmuebles: number;
}

export type EstadoOcupacion = "ocupado" | "alquilado" | "sin_inquilino";

export interface Inmueble {
  id: string;
  torre_o_zona: string;
  identificador: string;
  tipo_unidad: TipoUnidad;
  estado_ocupacion?: EstadoOcupacion;
  grupo: string | null;
  grupo_nombre: string | null;
  piso_o_nivel: string;
  alicuota: string;
  saldo_a_favor_base: string;
  deuda_inicial_base?: string;
  moroso_manual?: boolean;
  propietario_email: string;
  propietario_nombre: string;
  propietario_telefono?: string;
  inquilino_email: string | null;
  deuda_base: string;
  es_moroso?: boolean;
}

export interface Periodo {
  id: string;
  anio: number;
  mes: number;
  tipo_cuota?: "ordinaria" | "extraordinaria";
  titulo?: string;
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
  grupo_objetivo: string | null;
  grupo_objetivo_label: string | null;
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
  estado: "por_validar" | "aprobado" | "rechazado" | "anulado";
  validado_por_email?: string | null;
  motivo_rechazo: string | null;
  motivo_anulacion?: string | null;
  lote_id?: string | null;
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
  correos_pendientes?: {
    morosos_sin_notificar: number;
    correos_fallidos: number;
    sugerencias_abiertas: number;
    solicitudes_residentes: number;
    total: number;
  };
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

export interface CuentaBancariaPublica {
  id: string;
  banco_o_plataforma: string;
  tipo: TipoCuentaBancaria;
  titular: string;
  titular_documento: string;
  numero_o_dato: string;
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
  politica_pronto_pago?: {
    descuento_pronto_pago_pct: string;
    dias_pronto_pago: number;
    tasa_mora_mensual_pct: string;
  };
  inmuebles: ResidenteInmuebleResumen[];
  cuentas_bancarias?: CuentaBancariaPublica[];
  avisos: AvisoCobro[];
  pagos: Pago[];
}

export type WidgetSize = "sm" | "md" | "lg";

export interface WidgetCatalogoItem {
  id: string;
  titulo: string;
  descripcion: string;
  default_size: WidgetSize;
  default_visible: boolean;
}

export interface WidgetLayoutItem {
  id: string;
  visible: boolean;
  size: WidgetSize;
}

export interface EstadisticasWidgetsPayload {
  kpi_tasas_bcv?: TasasSnapshot;
  kpi_recaudacion_mes?: {
    recaudacion_mes_base: string;
    pagos_por_validar: number;
  };
  kpi_morosidad?: {
    facturado_total_base: string;
    deuda_total_base: string;
    porcentaje_morosidad: string;
    total_inmuebles: number;
    inmuebles_solventes: number;
    inmuebles_morosos: number;
  };
  kpi_fondo_reserva?: {
    acumulado_base: string;
    porcentaje_configurado: string;
  };
  chart_facturado_vs_recaudado?: {
    periodo: string;
    facturado_base: string;
    recaudado_base: string;
    pendiente_base: string;
  }[];
  chart_morosidad_por_categoria?: {
    por_grupo: {
      categoria: string;
      facturado_base: string;
      deuda_base: string;
      morosidad_pct: string;
    }[];
    por_tipo_unidad: {
      tipo: string;
      facturado_base: string;
      deuda_base: string;
      morosidad_pct: string;
    }[];
  };
  chart_metodos_pago?: {
    metodo: MetodoPago;
    label: string;
    total_base: string;
    cantidad: number;
    porcentaje: string;
  }[];
  table_antiguedad_saldos?: {
    rangos: {
      id: string;
      label: string;
      monto_base: string;
      avisos: number;
    }[];
    top_morosos: {
      inmueble_id: string;
      inmueble: string;
      categoria: string;
      propietario: string;
      deuda_base: string;
      avisos: number;
      max_dias_mora: number;
    }[];
  };
}

export interface EstadisticasResponse {
  moneda_base: MonedaBase;
  catalogo: WidgetCatalogoItem[];
  layout: WidgetLayoutItem[];
  widgets: EstadisticasWidgetsPayload;
}

export interface PoliticaCobranza {
  activo: boolean;
  dias_previos_recordatorio: number;
  dias_gracia_morosidad: number;
  frecuencia_recordatorio_dias: number;
  adjuntar_pdf_aviso: boolean;
  mensaje_personalizado: string;
  tasa_mora_mensual_pct?: string;
  descuento_pronto_pago_pct?: string;
  dias_pronto_pago?: number;
}

export interface HistorialNotificacion {
  id: string;
  inmueble: string | null;
  inmueble_label: string | null;
  tipo: "aviso_emitido" | "recordatorio_previo" | "morosidad" | "pago_aprobado" | "pago_rechazado";
  destinatario_email: string;
  adjunto_pdf: boolean;
  estado: "enviado" | "fallido";
  detalle_error: string;
  creado_en: string;
}

export interface NotificarMorososResult {
  procesados: number;
  enviados: number;
  omitidos_antispam: number;
  errores: number;
}

export interface PlanSuscripcion {
  id: string;
  codigo: string;
  nombre: string;
  descripcion: string;
  max_inmuebles: number;
  precio_mensual_base: string;
  permite_notificacion_morosos: boolean;
  permite_estadisticas_avanzadas: boolean;
  permite_categorias_jerarquicas: boolean;
  orden: number;
}

export interface SuscripcionActualResponse {
  suscripcion: {
    id: string;
    estado: "prueba" | "activa" | "vencida" | "suspendida";
    fecha_inicio: string;
    fecha_fin: string | null;
    plan: PlanSuscripcion;
    inmuebles_usados: number;
    limite_inmuebles: number;
    porcentaje_uso: number;
  };
  planes: PlanSuscripcion[];
}

export type TipoCuentaBancaria =
  | "pago_movil"
  | "transferencia_ves"
  | "zelle"
  | "usdt"
  | "transferencia_eur";

export interface CuentaBancariaCondominio {
  id: string;
  banco_o_plataforma: string;
  tipo: TipoCuentaBancaria;
  titular: string;
  titular_documento: string;
  numero_o_dato: string;
  nota_interna: string;
  activa: boolean;
  creado_en: string;
}

export type CategoriaSugerencia = "sugerencia" | "queja" | "mantenimiento" | "solicitud";
export type EstadoSugerencia = "abierta" | "en_revision" | "respondida" | "cerrada";

export interface Sugerencia {
  id: string;
  categoria: CategoriaSugerencia;
  asunto: string;
  descripcion: string;
  estado: EstadoSugerencia;
  respuesta_admin: string;
  respondido_en: string | null;
  respondido_por_nombre: string | null;
  autor_nombre: string;
  autor_email: string;
  inmueble: string | null;
  inmueble_label: string | null;
  creado_en: string;
  actualizado_en: string;
}

export type TipoReunion = "ordinaria" | "extraordinaria" | "junta";
export type EstadoReunion = "programada" | "realizada" | "cancelada";

export interface ReunionCondominio {
  id: string;
  titulo: string;
  tipo: TipoReunion;
  fecha_hora: string;
  lugar_o_enlace: string;
  orden_del_dia: string;
  estado: EstadoReunion;
  creado_por_nombre: string;
  notificada_en: string | null;
  total_asistira: number;
  total_no_asistira: number;
  mi_confirmacion: "asistira" | "no_asistira" | null;
  creado_en: string;
}

export type CargoEmpleado =
  | "conserje"
  | "vigilancia"
  | "mantenimiento"
  | "jardineria"
  | "administracion"
  | "otro";
export type FrecuenciaPagoEmpleado = "mensual" | "quincenal" | "semanal";

export interface Empleado {
  id: string;
  nombre_completo: string;
  documento_identidad: string;
  cargo: CargoEmpleado;
  cargo_label: string;
  telefono: string;
  datos_pago: string;
  salario_mensual_base: string;
  frecuencia_pago: FrecuenciaPagoEmpleado;
  frecuencia_label: string;
  fecha_ingreso: string;
  activo: boolean;
  creado_en: string;
}

export interface PagoNomina {
  id: string;
  empleado: string;
  empleado_nombre: string;
  empleado_cargo: string;
  fecha_pago: string;
  concepto: string;
  metodo: MetodoPago;
  moneda_original: MonedaOriginal;
  monto_original: string;
  tasa_aplicada: string;
  monto_equivalente_base: string;
  referencia: string;
  estado: "pagado" | "anulado";
  motivo_anulacion: string;
  registrado_por_nombre: string;
  gasto_asociado: string | null;
  creado_en: string;
}

export type ProveedorCorreo = "sistema" | "resend" | "smtp";

export interface ConfiguracionCorreo {
  id: string;
  proveedor: ProveedorCorreo;
  nombre_remitente: string;
  correo_respuesta: string;
  remitente_personalizado: string;
  smtp_host: string;
  smtp_port: number;
  smtp_user: string;
  smtp_use_tls: boolean;
  enviar_aviso_al_emitir: boolean;
  enviar_recibo_al_aprobar: boolean;
  notificar_pago_rechazado: boolean;
  adjuntar_pdf: boolean;
  tiene_api_key: boolean;
  tiene_smtp_password: boolean;
}

export interface SolicitudAccesoResidente {
  id: string;
  usuario: string;
  usuario_email: string;
  usuario_nombre: string;
  usuario_telefono: string;
  inmueble: string;
  inmueble_label: string;
  propietario_actual_nombre?: string;
  propietario_actual_email?: string;
  inquilino_actual_email?: string;
  rol_solicitado: "propietario" | "inquilino";
  estado: "pendiente" | "aprobada" | "rechazada";
  motivo_rechazo: string;
  revisado_por_nombre: string | null;
  revisado_en: string | null;
  creado_en: string;
}

export interface UnirseInfoResponse {
  condominio_id: string;
  condominio_nombre: string;
  tipo_propiedad: TipoPropiedad;
  codigo_invitacion: string;
  inmuebles: Array<{
    id: string;
    label: string;
    torre_o_zona: string;
    identificador: string;
    propietario_activo?: boolean;
  }>;
}


export interface AuditLogItem {
  id: string;
  fecha_hora: string;
  usuario_email: string;
  usuario_nombre: string;
  tabla_afectada: string;
  registro_id: string;
  accion: string;
  datos_anteriores: Record<string, unknown> | null;
  datos_nuevos: Record<string, unknown> | null;
}

export interface AuditLogResponse {
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  acciones_disponibles: string[];
  results: AuditLogItem[];
}

export interface CuentaTesoreriaResumen {
  id: string;
  banco_o_plataforma: string;
  tipo: string;
  tipo_label: string;
  moneda_cuenta: MonedaOriginal;
  titular: string;
  activa: boolean;
  saldo_base: string;
  saldo_original: string;
  ingresos_base: string;
  egresos_base: string;
}

export interface TesoreriaResumen {
  moneda_base: MonedaBase;
  total_cuentas_base: string;
  total_ingresos_base: string;
  total_egresos_base: string;
  fondo_reserva: {
    saldo_base: string;
    aportes_base: string;
    retiros_base: string;
  };
  cuentas: CuentaTesoreriaResumen[];
}

export type TipoMovimientoCuenta =
  | "ingreso"
  | "egreso"
  | "transferencia_entrada"
  | "transferencia_salida"
  | "ajuste";

export interface MovimientoCuenta {
  id: string;
  cuenta: string;
  cuenta_label: string;
  tipo: TipoMovimientoCuenta;
  tipo_label: string;
  moneda_original: MonedaOriginal;
  monto_original: string;
  tasa_aplicada: string;
  monto_equivalente_base: string;
  fecha: string;
  concepto: string;
  referencia: string;
  estado: "activo" | "anulado";
  motivo_anulacion: string;
  pago: string | null;
  gasto: string | null;
  pago_nomina: string | null;
  movimiento_par: string | null;
  registrado_por_nombre: string;
  creado_en: string;
}

export interface MovimientoFondoReserva {
  id: string;
  tipo: "aporte" | "retiro";
  monto_base: string;
  fecha: string;
  concepto: string;
  comprobante_url: string | null;
  estado: "activo" | "anulado";
  motivo_anulacion: string;
  cuenta: string | null;
  cuenta_label: string | null;
  registrado_por_nombre: string;
  creado_en: string;
}

export interface Proveedor {
  id: string;
  nombre: string;
  rif_o_documento: string;
  categoria: string;
  telefono: string;
  email: string;
  datos_pago: string;
  activo: boolean;
  facturas_pendientes: number;
  saldo_pendiente_base: string;
  creado_en: string;
}

export interface FacturaProveedor {
  id: string;
  proveedor: string;
  proveedor_nombre: string;
  proveedor_categoria: string;
  numero_factura: string;
  fecha_emision: string;
  fecha_vencimiento: string;
  dias_para_vencer: number | null;
  concepto: string;
  moneda_original: MonedaOriginal;
  monto_original: string;
  tasa_aplicada: string;
  monto_equivalente_base: string;
  estado: "pendiente" | "pagada" | "anulada";
  fecha_pago: string | null;
  referencia_pago: string;
  motivo_anulacion: string;
  archivo_factura_url: string | null;
  gasto: string | null;
  movimiento_cuenta: string | null;
  registrado_por_nombre: string;
  creado_en: string;
}

export type PrioridadTicket = "baja" | "media" | "alta" | "urgente";
export type EstadoTicket = "abierto" | "en_proceso" | "resuelto" | "cerrado";

export interface TicketMantenimiento {
  id: string;
  inmueble: string | null;
  inmueble_label: string | null;
  reportado_por: string;
  reportado_por_nombre: string;
  titulo: string;
  descripcion: string;
  ubicacion: string;
  prioridad: PrioridadTicket;
  estado: EstadoTicket;
  foto_url: string | null;
  costo_estimado_base: string | null;
  proveedor: string | null;
  proveedor_nombre: string | null;
  respuesta_admin: string;
  resuelto_en: string | null;
  creado_en: string;
  actualizado_en: string;
}

export type CategoriaDocumento = "acta_asamblea" | "reglamento" | "presupuesto" | "comunicado" | "otro";

export interface DocumentoCondominio {
  id: string;
  titulo: string;
  categoria: CategoriaDocumento;
  categoria_label: string;
  descripcion: string;
  archivo_url: string;
  publicado_por_nombre: string;
  notificar_residentes: boolean;
  creado_en: string;
}

export interface AreaComun {
  id: string;
  nombre: string;
  descripcion: string;
  capacidad: number;
  requiere_solvencia: boolean;
  costo_reserva_base: string;
  horario_inicio: string;
  horario_fin: string;
  activa: boolean;
  creado_en: string;
}

export interface ReservaAreaComun {
  id: string;
  area: string;
  area_nombre: string;
  inmueble: string;
  inmueble_label: string;
  usuario: string;
  usuario_nombre: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  estado: "pendiente" | "aprobada" | "rechazada" | "cancelada";
  nota: string;
  motivo_rechazo: string;
  creado_en: string;
}

export interface VotacionResultadoOpcion {
  opcion: string;
  votos: number;
  alicuota_total: string;
  porcentaje: string;
}

export interface VotacionResultados {
  votacion_id: string;
  titulo: string;
  modo_conteo: "por_unidad" | "por_alicuota";
  estado: "abierta" | "cerrada";
  total_votos: number;
  total_alicuota: string;
  resultados: VotacionResultadoOpcion[];
}

export interface VotacionCondominio {
  id: string;
  titulo: string;
  descripcion: string;
  reunion: string | null;
  modo_conteo: "por_unidad" | "por_alicuota";
  opciones: string[];
  fecha_cierre: string;
  estado: "abierta" | "cerrada";
  abierta_vigente: boolean;
  resultados: VotacionResultados;
  mis_votos_inmuebles: { inmueble_id: string; inmueble_label: string; opcion: string }[];
  creado_en: string;
}

export interface MiembroEquipoAdmin {
  id: string;
  usuario_id: string;
  email: string;
  nombre_completo: string;
  telefono: string;
  rol: RolUsuario;
  creado_en: string;
  es_usuario_actual: boolean;
}
