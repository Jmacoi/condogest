# Arquitectura del Sistema SaaS de Gestión y Cobranza de Condominios

> **Instrucción para el Agente (Antigravity):** Este documento es la fuente de verdad técnica del proyecto. Antes de generar cualquier modelo, endpoint o componente, valida que cumpla estrictamente con las reglas y el esquema aquí definidos.

---

## 1. Stack Tecnológico (Camino B: Corporativo / Ejecutivo)

*   **Backend (API REST):** Python 3.12+ con **Django 5.x** + **Django REST Framework (DRF)** + `djangorestframework-simplejwt` (Autenticación JWT).
*   **Base de Datos:** **PostgreSQL 16+** (Única fuente de verdad, transacciones ACID).
*   **Frontend (SPA/SSR Ejecutivo):** **Next.js (App Router)** + **TypeScript** + **Tailwind CSS** + **shadcn/ui** (Diseño limpio, corporativo, responsive y accesible).
*   **Tareas Asíncronas y Cron Jobs:** **Celery** + **Redis** (Actualización diaria de tasas BCV USD/EUR, envío de correos, cálculo de mora).
*   **Generación de Documentos:**
    *   **PDFs (Avisos de Cobro, Recibos, Solvencias):** `WeasyPrint` (HTML/CSS a PDF).
    *   **Excel (Importación masiva y Exportación contable):** `openpyxl` (con tipos numéricos reales y fórmulas vivas).
*   **Almacenamiento de Archivos:** S3 Compatible (AWS S3 / Cloudflare R2) para comprobantes de pago y facturas de gastos.

---

## 2. Reglas Innegociables de Desarrollo (Mandamientos)

1.  **Precisión Financiera:** **NUNCA** usar `FloatField` ni `float` para dinero, tasas de cambio o alícuotas. Usar siempre `DecimalField` en Django y `NUMERIC` en PostgreSQL.
2.  **Inmutabilidad Contable:** **NUNCA** ejecutar `DELETE` físico sobre `Gastos`, `AvisosCobro`, `Pagos` o `AplicacionPagos`. Las correcciones se manejan mediante estados (`anulado`, `rechazado`) o notas de crédito/débito, registrando todo en `AuditLog`.
3.  **Aislamiento Multi-Tenant:** Toda tabla transaccional debe incluir `condominio_id`. Todas las consultas (`QuerySets`) en la API deben filtrar obligatoriamente por el condominio activo del usuario autenticado para impedir fugas de datos entre clientes.
4.  **Independencia de Moneda Base:** Ninguna columna de monto se llamará `_usd`. Se usará el sufijo `_base` para representar la moneda contable elegida por cada condominio (`USD` o `EUR`).
5.  **Lógica en la Capa de Servicios:** No colocar cálculos complejos de alícuotas, tasas cruzadas o aplicación de pagos dentro de las vistas (`views.py`). Crear módulos dedicados en `services.py` y cubrirlos con pruebas unitarias (`pytest`).

---

## 3. Estructura del Monorepo

```text
proyecto-condominios/
├── ARQUITECTURA.md
├── PLAN_IMPLEMENTACION.md
├── docker-compose.yml              # PostgreSQL, Redis, Backend, Celery
├── backend/                        # Proyecto Django + DRF
│   ├── config/                     # settings, urls, celery, wsgi
│   ├── apps/
│   │   ├── core/                   # Modelos base (TimeStamped, TenantMixin), AuditLog
│   │   ├── usuarios/               # Auth JWT, Usuarios, MiembrosCondominio, Roles
│   │   ├── condominios/            # Condominios, Inmuebles, Importador Excel
│   │   ├── finanzas/               # TasasCambio (BCV), Periodos, Gastos, AvisosCobro
│   │   ├── pagos/                  # Pagos, AplicacionPagos, Conciliación, Saldo a Favor
│   │   └── reportes/               # Generador PDF (WeasyPrint) y Excel (openpyxl)
│   └── manage.py
└── frontend/                       # Proyecto Next.js + TypeScript + Tailwind
    ├── src/
    │   ├── app/
    │   │   ├── (auth)/             # Login, Recuperar contraseña
    │   │   ├── (admin)/            # Panel Administrativo (Dashboard, Gastos, Conciliación, Inmuebles)
    │   │   └── (residente)/        # Portal del Vecino (Estado de cuenta, Reportar Pago, Solvencias)
    │   ├── components/             # Componentes shadcn/ui y propios
    │   ├── lib/                    # Cliente Axios/Fetch, formateadores de moneda
    │   └── types/                  # Interfaces TypeScript sincronizadas con la API
    └── package.json
```

---

## 4. Esquema de Base de Datos (PostgreSQL)

### 4.1. Núcleo Multi-Tenant y Usuarios
*   **`Condominios`**:
    *   `id` (UUID, PK), `nombre`, `rif` (Unique), `direccion`, `moneda_base` (`USD` | `EUR`), `metodo_calculo` (`alicuota` | `cuota_fija` | `mixto`), `porcentaje_fondo_reserva` (`NUMERIC(5,2)`), `dia_vencimiento` (Int), `activo` (Bool).
*   **`Usuarios`**:
    *   `id` (UUID, PK), `email` (Unique), `nombre_completo`, `telefono`, `password`, `is_active`, `is_staff`.
*   **`MiembrosCondominio`** *(Tabla puente para soportar múltiples edificios por usuario)*:
    *   `id` (UUID, PK), `usuario_id` (FK), `condominio_id` (FK), `rol` (`superadmin` | `administrador` | `junta` | `propietario` | `inquilino`), `activo` (Bool).

### 4.2. Estructura Física
*   **`Inmuebles`**:
    *   `id` (UUID, PK), `condominio_id` (FK), `torre_o_zona` (VarChar), `identificador` (VarChar, ej. "Apto 4-B"), `alicuota` (`NUMERIC(8,5)`), `propietario_id` (FK Usuario), `inquilino_id` (FK Usuario, Nullable), `saldo_a_favor_base` (`NUMERIC(12,2)`, default `0.00`).

### 4.3. El "Debe" (Gastos y Avisos de Cobro)
*   **`Periodos`**:
    *   `id` (UUID, PK), `condominio_id` (FK), `anio` (Int), `mes` (Int), `estado` (`borrador` | `emitido` | `cerrado`), `fecha_emision` (Date, Nullable).
*   **`Gastos`**:
    *   `id` (UUID, PK), `condominio_id` (FK), `periodo_id` (FK), `categoria` (VarChar), `descripcion` (Text), `proveedor` (VarChar), `monto_base` (`NUMERIC(12,2)`), `tipo_reparto` (`alicuota` | `cuota_fija` | `individual`), `inmueble_id` (FK Inmueble, Nullable - solo si es individual), `archivo_factura_url` (URL, Nullable), `anulado` (Bool, default `False`).
*   **`AvisosCobro`** *(Documento con fuerza ejecutiva)*:
    *   `id` (UUID, PK), `condominio_id` (FK), `inmueble_id` (FK), `periodo_id` (FK), `numero_recibo` (VarChar), `monto_total_base` (`NUMERIC(12,2)`), `monto_pagado_base` (`NUMERIC(12,2)`, default `0.00`), `estado` (`pendiente` | `parcial` | `pagado` | `anulado`), `fecha_vencimiento` (Date).
*   **`DetalleAvisoCobro`** *(Congela el desglose histórico para el PDF)*:
    *   `id` (UUID, PK), `aviso_cobro_id` (FK), `gasto_id` (FK, Nullable), `concepto` (VarChar), `monto_correspondiente_base` (`NUMERIC(12,2)`).

### 4.4. El "Haber" (Multimoneda USD / EUR / VES y Conciliación)
*   **`TasasCambio`**:
    *   `id` (UUID, PK), `fecha` (Date), `moneda` (`USD` | `EUR`), `tasa_ves` (`NUMERIC(10,4)`), `fuente` (VarChar, default `'BCV'`).
    *   *Constraint:* Unique(`fecha`, `moneda`, `fuente`).
*   **`Pagos`**:
    *   `id` (UUID, PK), `condominio_id` (FK), `inmueble_id` (FK), `usuario_reporta_id` (FK Usuario), `fecha_pago` (Date), `metodo` (`pago_movil` | `transferencia_ves` | `zelle` | `efectivo_usd` | `usdt` | `efectivo_eur` | `transferencia_eur`), `referencia` (VarChar), `moneda_original` (`VES` | `USD` | `EUR`), `monto_original` (`NUMERIC(14,2)`), `tasa_aplicada` (`NUMERIC(12,6)`), `monto_equivalente_base` (`NUMERIC(12,2)`), `comprobante_img_url` (URL, Nullable), `estado` (`por_validar` | `aprobado` | `rechazado`), `validado_por_id` (FK Usuario, Nullable), `motivo_rechazo` (Text, Nullable).
*   **`AplicacionPagos`** *(Soporte para abonos parciales y pagos de múltiples meses)*:
    *   `id` (UUID, PK), `pago_id` (FK), `aviso_cobro_id` (FK), `monto_aplicado_base` (`NUMERIC(12,2)`), `fecha_aplicacion` (DateTime).

### 4.5. Auditoría
*   **`AuditLog`**:
    *   `id` (UUID, PK), `condominio_id` (FK, Nullable), `usuario_id` (FK), `tabla_afectada` (VarChar), `registro_id` (UUID), `accion` (VarChar), `datos_anteriores` (JSONB, Nullable), `datos_nuevos` (JSONB, Nullable), `fecha_hora` (DateTime).