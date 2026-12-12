# CondoGest SaaS — Auditoría Profunda y Plan de Implementación V5 (Fases 19 a 25)

Este documento consolida los resultados de la **inspección técnica y de UX** realizada sobre el código actual (backend Django/DRF + frontend Next.js/React Neumorphism UI) y define el **Plan de Implementación V5** para:
1. Corregir todos los hallazgos críticos y medios detectados en la inspección (**Fase 19**).
2. Incorporar el conjunto completo de funciones avanzadas de **administración, finanzas, tesorería y operación comunitaria** (**Fases 20 a 25**).

---

## Parte 1 — Reporte de Inspección Profunda (Hallazgos Verificados)

### A. Hallazgos de Backend (Django / DRF)

| # | Severidad | Hallazgo verificado | Ubicación |
|---|---|---|---|
| B1 | **Alta** | **Account Takeover Cross-Tenant en Alta Directa:** `CrearResidenteDirectoView` puede sobrescribir `password`, `nombre_completo`, `telefono` y `email_verificado` de un `Usuario` ya existente de otro condominio si un admin envía su correo. | `backend/apps/condominios/urls.py` |
| B2 | **Alta** | **Reclamación sin OTP en `/unirse` + código corto sin throttle en GET:** `UnirseCondominioView` asigna contraseña y emite JWT a cuentas precargadas sin confirmar propiedad del correo; `GET` no tiene `AnonRateThrottle` y el sufijo aleatorio es de solo 4 caracteres. | `backend/apps/usuarios/urls.py`, `backend/apps/condominios/models.py` |
| B3 | **Alta** | **Contaminación global de `TasaCambio` (BCV) y correos demo en registro:** `crear_entorno_demo` inserta tasas hardcodeadas (`52.48`/`56.82`) con `fuente="BCV"` para el día actual y encola correos hacia `@condogest.local`. | `backend/apps/usuarios/demo.py` |
| B4 | **Alta** | **Inconsistencia de `deuda_inicial_base` y `moroso_manual` en Solvencia/Dashboard/Portal/Excel:** `SolvenciaPdfView`, `DashboardAdminView`, `ResidenteResumenView`, estadísticas y Excel ignoran deuda inicial/moroso manual, permitiendo emitir solvencia a morosos; `aprobar_pago` no amortiza `deuda_inicial_base`. | `backend/apps/reportes/pdf.py`, `backend/apps/finanzas/urls.py`, `backend/apps/pagos/services.py` |
| B5 | **Alta** | **Sin `AUTH_PASSWORD_VALIDATORS` ni guarda de `SECRET_KEY` en producción:** `validate_password()` no valida complejidad real y `DEBUG=False` no exige `SECRET_KEY` ni `FIELD_ENCRYPTION_KEYS` reales. | `backend/config/settings.py` |
| B6 | **Alta** | **Subida de archivos sin lista blanca de extensión ni validación MIME/magic bytes:** riesgo de Stored XSS si se suben `.html`/`.svg`. | `backend/apps/finanzas/urls.py`, `backend/apps/pagos/urls.py` |
| B7 | **Alta** | **SSRF/timeout en SMTP propio y exposición de excepciones crudas:** `smtp_host` sin bloqueo de IPs privadas/loopback ni `timeout` en `get_connection`; `ProbarCorreoView` devuelve `str(exc)` crudo. | `backend/apps/core/notificaciones.py`, `backend/apps/finanzas/urls.py` |
| B8 | **Media** | **Fuga de conexiones PostgreSQL en hilos daemon (Render Free) y reenvíos duplicados:** `_despachar` no llama `close_old_connections()` en `finally`; `notificar_avisos_periodo_task` puede reenviar duplicados tras retry. | `backend/apps/core/notificaciones.py`, `backend/apps/core/tasks.py` |
| B9 | **Media** | **TLS desactivado por defecto en fallback BCV** (`BCV_VERIFY_SSL` default `False`). | `backend/apps/finanzas/bcv.py` |
| B10 | **Media** | **Race condition en `Idempotency-Key` de pagos:** dos requests simultáneos devuelven `409` engañoso en vez de `200 OK` idempotente. | `backend/apps/pagos/urls.py` |
| B11 | **Media** | **`importar_inmuebles` no crea `MiembroCondominio`:** inconsistencia con la creación manual y la plantilla Excel. | `backend/apps/condominios/importador.py` |
| B12 | **Media** | **Fuga de correos entre vecinos en reuniones:** `enviar_convocatoria_reunion` coloca todos los destinatarios en `to` y no usa `enviar_correo_condominio`. | `backend/apps/comunidad/urls.py` |
| B13 | **Media** | **Consultas N+1 y agregaciones en Python:** `InmuebleSerializer` (2N queries), `GrupoInmuebleSerializer` (N+1), `PeriodoSerializer` (3N), `DashboardAdminView` y `estadisticas.py`. | `backend/apps/condominios/urls.py`, `backend/apps/finanzas/urls.py`, `estadisticas.py` |
| B14 | **Baja** | **Excel Formula Injection** (`=`, `+`, `-`, `@`), `date.today()` en vez de `timezone.localdate()` en PDFs, `SendGrid` sin `parseaddr`, `InmuebleViewSet.partial_update` sin capturar `IntegrityError` ni validar tope de alícuotas, y CI solo en SQLite sin `postgres:16` ni `check --deploy`. | `reportes/excel.py`, `reportes/pdf.py`, `.github/workflows/ci.yml` |

### B. Hallazgos de Frontend (Next.js / React / Neumorphism UI)

| # | Severidad | Hallazgo verificado | Ubicación |
|---|---|---|---|
| F1 | **Alta** | **Residente no ve a qué cuentas bancarias pagar:** el portal y el modal "Reportar Pago" no muestran las cuentas receptoras (Pago Móvil, Zelle, transferencias) configuradas por el condominio. | `frontend/src/app/(residente)/portal/page.tsx` |
| F2 | **Alta** | **Skeleton infinito en `plan/page.tsx` si falla la carga inicial:** `if (loading || !data)` oculta el mensaje de error indefinidamente. | `frontend/src/app/(admin)/plan/page.tsx` |
| F3 | **Alta** | **Descargas PDF sin `try/catch` ni estado `downloading`:** fallos silenciosos en Conciliación y Nómina. | `conciliacion/page.tsx`, `nomina/page.tsx` |
| F4 | **Alta** | **Acciones irreversibles/masivas en 1 clic sin confirmación:** emitir periodo, anular gastos/pagos nómina, notificar a todos los morosos, regenerar código de invitación y desactivar cuentas bancarias. | `gastos`, `nomina`, `morosidad`, `inmuebles`, `plan` |
| F5 | **Alta** | **Race conditions multi-tenant al cambiar de condominio:** falta `AbortController`/cleanup y reset de filtros al cambiar `condoId`. | `estadisticas`, `conciliacion`, `gastos`, `morosidad`, `nomina`, `plan`, `inmuebles`, `portal` |
| F6 | **Alta** | **Falta "Olvidé mi contraseña" y "Mi Perfil / Cambiar Contraseña"** (crítico para cuentas creadas con clave temporal). | `login/page.tsx`, `(admin)/layout.tsx`, `(residente)/layout.tsx` |
| F7 | **Media** | **Desvíos menores de Neumorphism UI y accesibilidad:** usos puntuales de `rounded-xl` (<16px), `bg-[var(--neu-bg)]/60`, botones icon-only `<44px`, `Dialog` sin `useId()` ni bloqueo de scroll del `body`, y pestañas sin `role="tablist"`. | `inmuebles`, `unirse`, `dialog.tsx`, `button.tsx`, `tasas-bcv-card.tsx` |
| F8 | **Media** | **Truncamiento silencioso y falta de búsqueda/paginación:** `avisos.slice(0, 15)`, `pagos.slice(0, 8)` en Reportes; sin buscador en Conciliación, Morosidad y Nómina; sin `loading` en Reportes. | `reportes/page.tsx`, `conciliacion`, `morosidad`, `nomina` |
| F9 | **Media** | **Detalles responsive en `375px`:** `grid-cols-2` con inputs `date` en Portal, filas horizontales apretadas en móvil y celda de acciones en Inmuebles. | `portal/page.tsx`, `inmuebles/page.tsx`, `morosidad/page.tsx` |
| F10 | **Baja** | **Errores de modales ocultos detrás del backdrop** y **refresh JWT rotado no persistido** en `src/lib/api.ts` (el backend rota `refresh` tokens pero `api.ts` solo guarda `access`). | `src/lib/api.ts`, varios modales admin |

---

## Parte 2 — Parámetros y Estándares Obligatorios (V5)

Todas las fases de este plan deben cumplir sin excepción:

1. **Arquitectura y Seguridad Backend:**
   - Precisión contable estricta con `Decimal` (`max_digits=12, decimal_places=2`, prohibido `FloatField` y sufijo `_usd`).
   - Inmutabilidad financiera (`NoDeleteModel` en todo movimiento de dinero; solo anulaciones con motivo y registro en `AuditLog`).
   - Aislamiento estricto multi-tenant (`condominio_id`) en todos los querysets, serializers y endpoints.
   - Datos sensibles PII/bancarios cifrados en reposo con AES-256 (`EncryptedCharField` / `EncryptedTextField`).
2. **Estándar Visual Neumorphism UI (`.agents/skills/neumorphism-ui/SKILL.md`):**
   - Fondo unificado `var(--neu-bg)` (`#e0e5ec` claro / `#292d32` noche), prohibido `border: 1px solid` en tarjetas/botones/inputs.
   - Doble sombra exterior (`.neu-surface`, `.neu-button`) e interior (`.neu-pressed`, `.neu-input`).
   - Esquinas redondeadas `>= 16px` (`rounded-2xl` / `rounded-[22px]`), contraste WCAG AA `>= 4.5:1`.
   - Responsive sin scroll horizontal en `375px`, `min-w-0` en grids y tap targets `>= 44x44px` (`h-11 w-11`).
   - Cero errores de formulario detrás de modales (`modalError` interno) y `ConfirmDialog` en toda acción destructiva o masiva.
3. **Verificación y Pruebas Obligatorias por Fase:**
   - Suite de pruebas unitarias e integración en `backend/tests/test_faseXX_*.py` (cubriendo flujo feliz, casos borde, permisos `403`, aislamiento multi-tenant `404/403` y reglas contables).
   - Validación automática en GitHub Actions CI: `makemigrations --check --dry-run`, `manage.py check --deploy`, `pytest -v` (sobre SQLite y PostgreSQL 16), `npx tsc --noEmit`, `npm run lint` y `npm run build`.

---

## Parte 3 — Plan de Implementación por Fases (Fases 19 a 25)

---

### Fase 19: Blindaje de Seguridad, Integridad Contable y Pulido UX (Resolución de Auditoría)

**Objetivo:** Resolver el 100% de los hallazgos críticos y medios detectados en la inspección antes de añadir nuevos módulos.

1. **Backend — Seguridad y Datos:**
   - **B1 (`CrearResidenteDirectoView`):** si el `Usuario` ya existe con contraseña usable, nunca sobrescribir su contraseña, nombre ni teléfono; solo vincularlo al inmueble/condominio sin devolver `password_temporal`.
   - **B2 (`UnirseCondominioView`):** ampliar el sufijo de `codigo_invitacion` a 8 caracteres aleatorios, agregar `AnonRateThrottle` al `GET` y exigir verificación OTP por correo al reclamar una cuenta precargada antes de activar contraseña/JWT.
   - **B3 (`crear_entorno_demo`):** reutilizar tasas BCV reales existentes (o aislar con `fuente="DEMO"` sin pisar `BCV`) y pasar `notificar=False` en `generar_avisos_periodo`/`aprobar_pago` para no disparar correos a `@condogest.local`.
   - **B4 (Deuda unificada):** centralizar `calcular_deuda_inmueble(inmueble)` (incluyendo `deuda_inicial_base` y `moroso_manual`) y usarla en `SolvenciaPdfView`, `DashboardAdminView`, `ResidenteResumenView`, `estadisticas.py` y `reportes/excel.py`; amortizar `deuda_inicial_base` en `aprobar_pago` antes de enviar excedente a `saldo_a_favor_base`.
   - **B5, B6, B7:** activar `AUTH_PASSWORD_VALIDATORS`, guarda de `SECRET_KEY`/`FIELD_ENCRYPTION_KEYS` en producción, allowlist estricta + validación de magic bytes para uploads (`.jpg`, `.jpeg`, `.png`, `.webp`, `.pdf`), y validación anti-SSRF + `timeout=15` en `smtp_host` con mensajes de error sanitizados.
   - **B8–B14:** `close_old_connections()` en hilos daemon de `_despachar`, idempotencia por aviso en `notificar_avisos_periodo_task`, `MiembroCondominio` en `importar_inmuebles`, envío individual/BCC en convocatorias de reuniones, eliminación de N+1 en `Inmueble`/`Grupo`/`Periodo`/`Dashboard`/`Estadisticas`, sanitización contra Excel Formula Injection, `timezone.localdate()` en PDFs, `parseaddr` en SendGrid y arreglo de colisión concurrente de `Idempotency-Key`.
   - **Cuentas bancarias para residentes:** incluir las cuentas bancarias activas del condominio en `GET /api/residente/resumen/` (solo datos públicos de pago, nunca `nota_interna`).
2. **Frontend — UX, Estabilidad y Neumorphism UI:**
   - **F1:** mostrar tarjeta **"Cuentas para Pagar"** con botón de copiar (Pago Móvil, Zelle, transferencias) en `/portal` y dentro del modal **"Reportar Pago"**.
   - **F2, F3, F10:** separar estado de error de carga en `plan/page.tsx`, envolver descargas PDF en `try/catch` con estado `downloading`, persistir `res.data.refresh` rotado en `src/lib/api.ts` y mover errores de formularios dentro de cada modal.
   - **F4:** crear componente reutilizable `ConfirmDialog` (con motivo opcional) y aplicarlo en: emitir periodo, anular gastos, anular pagos de nómina, notificar a todos los morosos, regenerar código de invitación y desactivar cuentas bancarias.
   - **F5:** añadir `AbortController` y reseteo de estado al cambiar `condoId` en todas las vistas admin y portal.
   - **F7, F8, F9:** normalizar `rounded-2xl` (>=16px), tap targets `>=44px`, `useId()` + scroll lock en `Dialog`, buscador y paginación/"Ver más" en Reportes, Conciliación, Morosidad y Nómina, y ajustes `grid-cols-1 sm:grid-cols-2` en `375px`.
3. **CI y Pruebas (`backend/tests/test_fase19_auditoria_seguridad.py`):**
   - Añadir servicio `postgres:16` y `python manage.py check --deploy` en `.github/workflows/ci.yml`.
   - Tests de regresión para B1 (no takeover cross-tenant), B2 (OTP en `/unirse` + throttle), B3 (demo no contamina BCV), B4 (Solvencia bloqueada con `deuda_inicial_base`/`moroso_manual` y amortización en `aprobar_pago`), B6 (rechazo de `.html`/`.svg`), B7 (bloqueo de IP privada en SMTP), B10 (idempotencia concurrente) y B11 (importación Excel crea `MiembroCondominio`).

---

### Fase 20: Recuperación de Contraseña, Perfil de Usuario, Cobranza por WhatsApp y Visor de Auditoría

**Objetivo:** Completar las utilidades de comodidad y control diario más usadas por administradores, juntas y vecinos.

1. **Backend (`apps/usuarios` y `apps/core`):**
   - `POST /api/auth/password-reset/solicitar/` y `POST /api/auth/password-reset/confirmar/` (OTP de 6 dígitos en caché SHA-256, 15 min TTL, máx. 5 intentos, rate-limited, respuesta neutra para no revelar si un correo existe).
   - `PATCH /api/auth/perfil/` (editar nombre y teléfono) y `POST /api/auth/cambiar-password/` (valida contraseña actual + `validate_password`).
   - `GET /api/auditoria/` (solo `administrador`, `superadmin`, `junta`; filtrado por `condominio`, con filtros por `accion`, `usuario`, rango de fechas y paginación).
2. **Frontend (Neumorphism UI):**
   - Nueva pantalla pública `/recuperar-password` enlazada desde `/login` ("¿Olvidaste tu contraseña?").
   - Modal **"Mi Perfil y Seguridad"** accesible desde el sidebar/drawer de Admin y Portal Residente.
   - Botón **"WhatsApp"** (`wa.me`) junto a cada moroso en `/(admin)/morosidad` e `/(admin)/inmuebles` que abre WhatsApp con el mensaje prellenado (unidad, deuda en moneda base + Bs. BCV y enlace al portal).
   - Nueva vista `/(admin)/auditoria` (o pestaña en Plan y Seguridad) con tabla responsiva de solo lectura del historial de acciones.
3. **Pruebas (`backend/tests/test_fase20_seguridad_ux.py`):**
   - Flujo completo de recuperación de contraseña con OTP (código válido, inválido, expirado, bloqueo tras 5 intentos y login con la nueva clave).
   - Cambio de contraseña y actualización de perfil (teléfono cifrado AES-256).
   - Aislamiento multi-tenant y `403` a residentes en `GET /api/auditoria/`.

---

### Fase 21: Libro de Bancos, Caja Chica y Control del Fondo de Reserva

**Objetivo:** Dar visibilidad real del dinero disponible en cada cuenta del condominio (Bs., USD, Zelle, Efectivo, EUR) y del saldo acumulado del Fondo de Reserva.

1. **Backend (`apps/finanzas` / nueva app `apps/tesoreria`):**
   - Modelo `MovimientoCuenta(NoDeleteModel, TenantModel)`:
     - `cuenta` (FK a `CuentaBancariaCondominio`), `tipo` (`ingreso` / `egreso` / `transferencia_entrada` / `transferencia_salida` / `ajuste`), `moneda_original`, `monto_original`, `tasa_aplicada`, `monto_equivalente_base`, `fecha`, `concepto`, `referencia`, `estado` (`activo` / `anulado`), vínculos opcionales (`pago`, `gasto`, `pago_nomina`), `registrado_por`.
   - Modelo `MovimientoFondoReserva(NoDeleteModel, TenantModel)`:
     - `tipo` (`aporte` / `retiro`), `monto_base`, `fecha`, `concepto`, `comprobante_url`, `estado` (`activo` / `anulado`), `registrado_por`.
   - Integración automática: al aprobar un pago o registrar un pago de nómina/gasto con cuenta seleccionada, se genera el `MovimientoCuenta` correspondiente de forma atómica.
   - Endpoints: `GET /api/tesoreria/resumen/` (saldo por cuenta + total consolidado + saldo del Fondo de Reserva), `GET/POST /api/tesoreria/movimientos/`, `POST /api/tesoreria/movimientos/{id}/anular/`, `GET/POST /api/tesoreria/fondo-reserva/`, y exportación Excel del Libro de Bancos.
2. **Frontend (Neumorphism UI):**
   - Nueva sección `/(admin)/tesoreria` ("Tesorería y Bancos") en el sidebar:
     - Tarjetas KPI con el saldo real de cada cuenta bancaria + tarjeta destacada del **Fondo de Reserva**.
     - Tabla de movimientos con filtros por cuenta/tipo/fecha, registro de ingresos/egresos/transferencias entre cuentas y retiros justificados del Fondo de Reserva.
3. **Pruebas (`backend/tests/test_fase21_tesoreria_fondo.py`):**
   - Cuadre exacto de saldos en `Decimal` tras ingresos, egresos, transferencias y anulaciones.
   - Protección `NoDeleteModel` (`ProtectedDeleteError`), bloqueo de retiro mayor al saldo disponible del Fondo de Reserva, y aislamiento multi-tenant (`403`/`404`).

---

### Fase 22: Directorio de Proveedores, Cuentas por Pagar y Facturas Adjuntas

**Objetivo:** Centralizar a los proveedores del condominio (vigilancia, ascensores, electricidad, plomería) y controlar facturas pendientes/pagadas con respaldo documental.

1. **Backend (`apps/finanzas`):**
   - Modelo `Proveedor(TenantModel)`: `nombre`, `rif_o_documento` (cifrado AES-256), `categoria`, `telefono` (cifrado), `email`, `datos_pago` (cifrado), `activo`.
   - Modelo `FacturaProveedor(NoDeleteModel, TenantModel)`: `proveedor` (FK), `numero_factura`, `fecha_emision`, `fecha_vencimiento`, `concepto`, `moneda_original`, `monto_original`, `tasa_aplicada`, `monto_equivalente_base`, `estado` (`pendiente` / `pagada` / `anulada`), `archivo_factura_url` (validado con allowlist PDF/imagen), vínculos opcionales a `Gasto` y `MovimientoCuenta`.
   - Endpoints: CRUD `/api/proveedores/`, `GET/POST /api/facturas-proveedores/`, `POST /api/facturas-proveedores/{id}/pagar/` (marca pagada, crea opcionalmente el `Gasto` del periodo y el egreso en `MovimientoCuenta`), y `POST /api/facturas-proveedores/{id}/anular/`.
2. **Frontend (Neumorphism UI):**
   - Pestaña **Proveedores y Cuentas por Pagar** dentro de `/(admin)/gastos` (o vista dedicada `/(admin)/proveedores`): directorio de proveedores, alerta de facturas próximas a vencer, subida de factura PDF/imagen y botón **"Registrar Pago"** con `ConfirmDialog`.
3. **Pruebas (`backend/tests/test_fase22_proveedores.py`):**
   - Cifrado AES-256 de RIF y datos de pago del proveedor.
   - Pago de factura genera `Gasto` + `MovimientoCuenta` atómicamente, impide doble pago (`400`) y valida archivos adjuntos.

---

### Fase 23: Cuotas Extraordinarias, Intereses de Mora y Descuentos por Pronto Pago

**Objetivo:** Permitir emitir cuotas especiales (ej. pintura de fachada o reparación de ascensor) y automatizar recargos por mora o descuentos por pronto pago configurables por condominio.

1. **Backend (`apps/finanzas`):**
   - Extender `Periodo` / `AvisoCobro` con `tipo_cuota` (`ordinaria` / `extraordinaria`), `monto_recargo_mora_base`, `monto_descuento_pronto_pago_base`.
   - Configuración en `Condominio` (o `PoliticaCobranza`): `tasa_mora_mensual_pct` (default `0.00`), `descuento_pronto_pago_pct` (default `0.00`), `dias_pronto_pago` (default `0`).
   - Servicio idempotente para aplicar recargo de mora vencida (registrado como detalle auditable en el aviso, sin duplicarse) y cálculo automático de descuento por pronto pago al aprobar pagos dentro del plazo.
   - Actualizar PDF de `AvisoCobro` y Excel de Morosidad para reflejar subtotal, descuento/recargo y total neto.
2. **Frontend (Neumorphism UI):**
   - En `/(admin)/gastos`: selector **"Cuota Ordinaria"** vs. **"Cuota Extraordinaria"** al crear un periodo.
   - En `/(admin)/morosidad`: configuración de `% interés de mora` y `% descuento por pronto pago` + vista previa clara en `/portal` para el residente (ej. *"Paga antes del día 5 y ahorra 5%"*).
3. **Pruebas (`backend/tests/test_fase23_cuotas_mora.py`):**
   - Emisión independiente de cuotas extraordinarias sin bloquear el periodo ordinario del mismo mes.
   - Cálculo exacto `Decimal` de intereses de mora (idempotente) y descuento por pronto pago, reflejado en conciliación y PDF.

---

### Fase 24: Tickets de Averías / Mantenimiento y Cartelera de Documentos Oficiales

**Objetivo:** Profesionalizar la atención de fallas del edificio (con foto y trazabilidad) y ofrecer un repositorio oficial de Actas, Reglamentos y Comunicados para los vecinos.

1. **Backend (`apps/comunidad`):**
   - Modelo `TicketMantenimiento(TenantModel)`: `inmueble` (FK opcional), `reportado_por` (FK `Usuario`), `titulo`, `descripcion`, `ubicacion`, `prioridad` (`baja`/`media`/`alta`/`urgente`), `estado` (`abierto`/`en_proceso`/`resuelto`/`cerrado`), `foto_url` (validada con allowlist), `costo_estimado_base`, `proveedor` (FK opcional), `respuesta_admin`, `resuelto_en`.
   - Modelo `DocumentoCondominio(TenantModel)`: `titulo`, `categoria` (`acta_asamblea`/`reglamento`/`presupuesto`/`comunicado`/`otro`), `descripcion`, `archivo_url` (PDF/imagen validada), `publicado_por`, `notificar_residentes`.
   - Endpoints: `GET/POST /api/tickets/`, `PATCH /api/tickets/{id}/`, `GET/POST/DELETE /api/documentos/`.
2. **Frontend (Neumorphism UI):**
   - Nuevas pestañas **Mantenimiento** y **Documentos Oficiales** en `/(admin)/comunidad`.
   - En `/(residente)/portal`: sección para **Reportar Avería (con foto)** + seguimiento de estado en vivo, y **Cartelera de Documentos** para descargar Actas y Reglamentos.
3. **Pruebas (`backend/tests/test_fase24_mantenimiento_documentos.py`):**
   - Residente crea ticket con foto válida (y rechazo `400` de extensiones peligrosas), admin actualiza estado/costo, residentes ven documentos de su condominio y aislamiento multi-tenant (`403`/`404`).

---

### Fase 25: Reserva de Áreas Comunes y Votaciones / Encuestas en Línea

**Objetivo:** Digitalizar la reserva de espacios compartidos (salón de fiestas, piscina, parrillera) y permitir decisiones transparentes de la comunidad mediante votaciones en línea.

1. **Backend (`apps/comunidad`):**
   - Modelos `AreaComun(TenantModel)` (`nombre`, `capacidad`, `requiere_solvencia`, `costo_reserva_base`, `horario_inicio`, `horario_fin`, `activa`) y `ReservaAreaComun(TenantModel)` (`area`, `inmueble`, `usuario`, `fecha`, `hora_inicio`, `hora_fin`, `estado`: `pendiente`/`aprobada`/`rechazada`/`cancelada`, validación anti-solapamiento con `select_for_update` y chequeo de solvencia unificada si `requiere_solvencia=True`).
   - Modelos `VotacionCondominio(TenantModel)` (`titulo`, `descripcion`, `reunion` FK opcional, `modo_conteo`: `por_unidad` | `por_alicuota`, `opciones` JSON, `fecha_cierre`, `estado`: `abierta`/`cerrada`) y `VotoResidente(TenantModel)` (unique `(votacion, inmueble)`, inmutable, almacena `alicuota_snapshot` al momento de votar).
   - Endpoints: `/api/areas-comunes/`, `/api/reservas/`, `/api/reservas/{id}/resolver/`, `/api/votaciones/`, `POST /api/votaciones/{id}/votar/`, `GET /api/votaciones/{id}/resultados/`.
2. **Frontend (Neumorphism UI):**
   - En `/(admin)/comunidad`: gestión de Áreas Comunes, aprobación de reservas y creación/cierre de Votaciones con barras de resultados neumórficas en vivo.
   - En `/(residente)/portal`: calendario/solicitud de **Reservas** (con aviso claro si el área exige solvencia) y tarjetas de **Votaciones Abiertas**.
   - **Cierre V5 — QA Visual E2E:** recorrido completo en navegador real (escritorio + móvil `375px`, modo claro y modo noche) validando todos los flujos nuevos.
3. **Pruebas (`backend/tests/test_fase25_areas_votaciones.py`):**
   - Prevención de doble reserva solapada y bloqueo de reserva a inmueble moroso cuando `requiere_solvencia=True`.
   - Unicidad de voto por inmueble (no doble voto), ponderación exacta por `alicuota_snapshot` vs. conteo por unidad, bloqueo tras `fecha_cierre` y aislamiento multi-tenant.

---

## Resumen de Orden Recomendado

| Fase | Enfoque principal | Impacto |
|---|---|---|
| **Fase 19** | Seguridad, integridad contable, cuentas en portal, confirmaciones y estabilidad CI | **Crítico (hacer primero)** |
| **Fase 20** | Recuperar clave, Perfil, Cobranza WhatsApp y Visor de Auditoría | Alto (comodidad diaria) |
| **Fase 21** | Libro de Bancos, Caja Chica y Fondo de Reserva | Alto (control financiero) |
| **Fase 22** | Proveedores y Cuentas por Pagar con facturas adjuntas | Alto (gestión contable) |
| **Fase 23** | Cuotas Extraordinarias, Intereses de Mora y Pronto Pago | Medio-Alto |
| **Fase 24** | Tickets de Mantenimiento (con foto) y Documentos Oficiales | Medio-Alto |
| **Fase 25** | Reservas de Áreas Comunes y Votaciones en Línea + QA E2E | Medio |
