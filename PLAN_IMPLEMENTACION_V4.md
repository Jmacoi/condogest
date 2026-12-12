# Plan de Implementación V4 — Fases 14 a 18 (Comunidad, Nómina, Correo y Residentes)

> **Reglas Obligatorias:**
> * **Aislamiento Multi-Tenant:** Todo modelo operacional hereda de `TenantModel` y filtra estrictamente por `condominio_id`.
> * **Precisión Contable y Auditoría:** Cero `FloatField` (aritmética `Decimal` exacta en nómina y tasas BCV), `NoDeleteModel` en pagos de nómina (solo anulación auditada) y cifrado AES-256 (`EncryptedCharField`) para PII/datos bancarios de empleados.
> * **Diseño Neumorphism (Soft UI):** Fondo unificado `--neu-bg` (claro `#e0e5ec` / noche `#292d32`), sin bordes sólidos (`border: none`), doble sombra, `border-radius >= 16px`, contraste WCAG AA `>= 4.5:1` y responsive móvil `375px` sin scroll horizontal.
> * **Cierre de Fase:** `pytest -v`, `makemigrations --check --dry-run`, `npx tsc --noEmit`, `npm run lint` y `npm run build` en verde antes de avanzar.

---

## Fase 14: Buzón de Sugerencias, Quejas y Solicitudes

**Objetivo:** Habilitar un canal formal y auditable para que los residentes envíen sugerencias, quejas o reportes de mantenimiento y la administración responda y haga seguimiento.

1. **Backend (`apps/comunidad`):**
   * Crear app `apps/comunidad` con modelo `Sugerencia(TenantModel)`:
     * `autor` (`Usuario`), `inmueble` (FK opcional), `categoria` (`sugerencia`, `queja`, `mantenimiento`, `solicitud`), `asunto`, `descripcion`, `estado` (`abierta`, `en_revision`, `respondida`, `cerrada`), `respuesta_admin`, `respondido_por`, `respondido_en`.
   * Endpoints:
     * `GET/POST /api/sugerencias/`: residentes ven solo sus propias sugerencias y pueden crear nuevas; `administrador` / `junta` ven todas las del condominio (con filtro por `estado` y `categoria`).
     * `PATCH /api/sugerencias/{id}/responder/`: solo `administrador` / `junta` cambia estado, registra respuesta y dispara notificación por correo al autor (`transaction.on_commit`).
2. **Frontend (Neumorphism UI):**
   * **Portal Residente (`/portal`):** Nueva pestaña o sección **"Buzón de Sugerencias"** con formulario neumórfico para enviar reportes y listado con el estado y respuesta de la administración.
   * **Panel Admin (`/comunidad`):** Nuevo ítem **"Comunidad"** en el menú lateral con la bandeja de sugerencias, filtros por estado y modal para responder.

* **Pruebas Fase 14 (`backend/tests/test_fase14_buzon.py`):**
  * Creación de sugerencia por residente, aislamiento entre residentes (Residente B no ve sugerencias de Residente A) y entre condominios (`X-Condominio-ID`).
  * Respuesta y cambio de estado por admin (`200`), rechazo `403` si un residente intenta responder, y envío de correo de notificación al responder.

---

## Fase 15: Convocatorias y Notificaciones para Reuniones de Condominio

**Objetivo:** Permitir convocar asambleas ordinarias/extraordinarias o reuniones de junta, notificar por correo electrónico a los vecinos y recopilar confirmaciones de asistencia.

1. **Backend (`apps/comunidad`):**
   * Modelos `ReunionCondominio(TenantModel)` (`titulo`, `tipo`: `ordinaria`/`extraordinaria`/`junta`, `fecha_hora`, `lugar_o_enlace`, `orden_del_dia`, `estado`: `programada`/`realizada`/`cancelada`, `creado_por`, `notificada_en`) y `ConfirmacionAsistencia` (`reunion`, `usuario`, `estado`: `asistira`/`no_asistira`/`pendiente`, `UniqueConstraint(reunion, usuario)`).
   * Servicio `enviar_convocatoria_reunion(reunion, usuario)`: envía correo HTML profesional con fecha, hora, lugar/enlace y orden del día a todos los miembros activos del condominio vía `apps/core/notificaciones.py`.
   * Endpoints:
     * `GET/POST /api/reuniones/` y `PATCH /api/reuniones/{id}/` (creación/edición solo admin/junta; lectura todos los miembros del condominio).
     * `POST /api/reuniones/{id}/notificar/` (envía convocatoria por correo y devuelve `{ enviados, errores }`).
     * `POST /api/reuniones/{id}/confirmar/` (cualquier miembro del condominio confirma `asistira` / `no_asistira`).
2. **Frontend (Neumorphism UI):**
   * **Panel Admin (`/comunidad`):** Pestaña **"Reuniones y Asambleas"** para crear convocatorias, disparar notificación por correo con un clic, cambiar estado y consultar el conteo de asistentes confirmados.
   * **Portal Residente (`/portal`):** Bloque **"Próximas Reuniones"** con fecha, lugar/enlace, orden del día y botones rápidos **Asistiré / No podré asistir**.

* **Pruebas Fase 15 (`backend/tests/test_fase15_reuniones.py`):**
  * Creación de reunión por admin (`201`), bloqueo `403` a residentes para crear/notificar.
  * Envío de convocatoria por correo a todos los miembros activos del condominio (y cero correos a miembros de otro condominio).
  * Confirmación de asistencia idempotente (`asistira` -> `no_asistira`) y conteo exacto.

---

## Fase 16: Menú de Nómina para Pago de Personal y Empleados

**Objetivo:** Gestionar el personal del condominio (conserjes, vigilancia, mantenimiento, administración) y registrar sus pagos de nómina con multimoneda BCV, cifrado de datos sensibles, recibo PDF e integración opcional con los Gastos del periodo.

1. **Backend (`apps/nomina`):**
   * Modelo `Empleado(TenantModel)`:
     * `nombre_completo`, `documento_identidad` (`EncryptedCharField`), `cargo` (`conserje`, `vigilancia`, `mantenimiento`, `jardineria`, `administracion`, `otro`), `telefono` (`EncryptedCharField`), `datos_pago` (`EncryptedTextField`), `salario_mensual_base` (`Decimal`), `frecuencia_pago` (`mensual`, `quincenal`, `semanal`), `fecha_ingreso`, `activo`.
   * Modelo `PagoNomina(NoDeleteModel, TenantModel)`:
     * `empleado`, `fecha_pago`, `concepto`, `metodo`, `moneda_original`, `monto_original` (`Decimal`), `tasa_aplicada` (`Decimal`), `monto_equivalente_base` (`Decimal`), `referencia`, `estado` (`pagado`, `anulado`), `motivo_anulacion`, `registrado_por`, `gasto_asociado` (FK opcional a `finanzas.Gasto`).
   * Servicios atómicos:
     * `registrar_pago_nomina(...)`: convierte a moneda base con tasa BCV de `fecha_pago` en `Decimal`; si se indica `periodo_id` (en borrador), crea automáticamente el `Gasto` correspondiente en el periodo para que la nómina se incluya en el cobro mensual del condominio.
     * `anular_pago_nomina(...)`: anula sin borrar físicamente (`NoDeleteModel`), anula el gasto asociado si el periodo sigue en borrador y registra auditoría.
   * Endpoints:
     * `GET/POST /api/nomina/empleados/` y `PATCH /api/nomina/empleados/{id}/`.
     * `GET/POST /api/nomina/pagos/`, `POST /api/nomina/pagos/{id}/anular/`, `GET /api/nomina/pagos/{id}/recibo/` (PDF).
2. **Frontend (Neumorphism UI):**
   * Nuevo ítem **"Nómina y Personal"** en el menú lateral de `(admin)/layout.tsx` -> ruta `/(admin)/nomina`.
   * Vista con 2 pestañas neumórficas:
     * **Personal / Empleados:** tarjetas/tabla con cargo, salario base, datos de pago y modales para crear/editar/desactivar.
     * **Pagos de Nómina:** historial de pagos, botón **Registrar Pago** (con cálculo BCV en tiempo real y checkbox *"Cargar también como gasto del periodo"*), anulación y descarga de recibo PDF.

* **Pruebas Fase 16 (`backend/tests/test_fase16_nomina.py`):**
  * Cifrado en reposo AES-256 de `documento_identidad`, `telefono` y `datos_pago` en PostgreSQL/SQLite.
  * Registro de pago en VES/USD/EUR con conversión BCV exacta en `Decimal` y creación automática de `Gasto` en periodo borrador.
  * Bloqueo de `DELETE` físico (`NoDeleteModel`), anulación auditada y permisos multi-tenant (`403` para residentes y otros condominios).
  * `test_sin_floatfield` en verde.

---

## Fase 17: Configuración de Correo para Envío de Avisos y Recibos

**Objetivo:** Dar al administrador control visual sobre cómo y cuándo se envían por correo los avisos de cobro (PDF), recibos de pago aprobados y notificaciones, con soporte de credenciales propias cifradas o el correo del sistema, más botón de prueba en vivo.

1. **Backend (`apps/core`):**
   * Modelo `ConfiguracionCorreo(TenantModel)`:
     * `proveedor`: `sistema` (usa la config global del servidor, ej. Resend) | `resend` | `smtp`.
     * `nombre_remitente` (ej. `"Administración Res. El Parque"`), `correo_respuesta` (`Reply-To`), `remitente_personalizado`.
     * Credenciales propias opcionales cifradas en reposo con AES-256 (`EncryptedCharField`): `api_key_cifrada`, `smtp_host`, `smtp_port`, `smtp_user`, `smtp_password_cifrada`, `smtp_use_tls`.
     * Preferencias automáticas: `enviar_aviso_al_emitir` (`True`), `enviar_recibo_al_aprobar` (`True`), `notificar_pago_rechazado` (`True`), `adjuntar_pdf` (`True`).
   * Actualizar `apps/core/notificaciones.py` para respetar `ConfiguracionCorreo` de cada condominio al enviar avisos, recibos y recordatorios.
   * Endpoints:
     * `GET/PUT /api/correo/configuracion/` (solo `administrador` / `superadmin`; nunca expone `api_key` ni `smtp_password` en texto plano, solo booleanos `tiene_api_key` / `tiene_smtp_password`).
     * `POST /api/correo/probar/`: envía un correo de prueba real al destinatario indicado y devuelve confirmación o diagnóstico exacto del error.
     * `POST /api/reportes/avisos/{id}/enviar-correo/` y `POST /api/reportes/pagos/{id}/enviar-recibo/`: reenvío manual puntual del aviso o recibo PDF por correo desde Reportes/Conciliación.
2. **Frontend (Neumorphism UI):**
   * Nueva sección de **Configuración de Correo** en `/(admin)/plan` (o pestaña en Configuración) con switches neumórficos, selección de proveedor, campos cifrados y botón **"Enviar Correo de Prueba"**.
   * Botón rápido **"Enviar por correo"** junto a las descargas PDF en `/(admin)/reportes`.

* **Pruebas Fase 17 (`backend/tests/test_fase17_correo.py`):**
  * Cifrado AES-256 en BD de `api_key_cifrada` y `smtp_password_cifrada` + no exposición en respuestas `GET`.
  * Respeto de switches (`enviar_aviso_al_emitir=False` no dispara correo al emitir).
  * `POST /api/correo/probar/` y reenvío puntual de aviso/recibo PDF (`application/pdf` adjunto) con mocks, más rechazo `403` para residentes.

---

## Fase 18: Gestión y Registro de Cuentas de Residente en Condominios

**Objetivo:** Permitir incorporar masivamente a los vecinos de un condominio compartiendo un **único enlace de registro en el grupo de WhatsApp**, más alta asistida directa por el administrador.

1. **Backend (`apps/usuarios` y `apps/condominios`):**
   * Agregar en `Condominio`: `codigo_invitacion` (código corto único regenerable, ej. `PARQ-8492`) y `registro_residentes_activo` (`BooleanField`, default `True`) (+ migración).
   * Nuevo modelo `SolicitudAccesoResidente(TenantModel)`:
     * `usuario` (FK), `inmueble` (FK), `rol_solicitado` (`propietario` / `inquilino`), `estado` (`pendiente` / `aprobada` / `rechazada`), `revisado_por`, `motivo_rechazo`.
   * Endpoints:
     * `GET /api/auth/unirse/{codigo}/` (público): valida el código del condominio y devuelve `{ condominio_nombre, tipo_propiedad, inmuebles: [{ id, label }] }` para que el vecino elija su apartamento de la lista real (sin errores de tipeo).
     * `POST /api/auth/unirse/{codigo}/` (público, con rate-limiting): crea la cuenta del vecino (Argon2) o usa su cuenta existente:
       * **Auto-aprobación inteligente:** si el correo coincide con el `propietario` ya precargado en ese inmueble, se vincula y activa inmediatamente en `MiembroCondominio` devolviendo JWT para entrar directo a `/portal`.
       * **Aprobación en 1 clic:** si el inmueble estaba *"Sin inquilino"* o el correo no coincide, crea una `SolicitudAccesoResidente` en estado `pendiente` para evitar accesos indebidos.
     * `POST /api/condominios/{id}/regenerar-codigo/`: permite al admin rotar/pausar el enlace de WhatsApp cuando quiera.
     * `GET /api/residentes/solicitudes/` y `POST /api/residentes/solicitudes/{id}/resolver/` (`aprobar` / `rechazar`): bandeja rápida para el admin que al aprobar vincula el inmueble, actualiza `estado_ocupacion` y notifica por correo al vecino.
     * `POST /api/residentes/crear-directo/`: alta asistida directa (el admin crea la cuenta y vincula el inmueble con clave temporal).
2. **Frontend (Neumorphism UI):**
   * En `/(admin)/inmuebles`: tarjeta superior **"Enlace de Registro para Vecinos (WhatsApp)"** con botón **"Copiar enlace"**, botón **"Regenerar código"**, badge con solicitudes pendientes por aprobar en 1 clic, y botón **"Alta Directa de Residente"**.
   * Nueva pantalla pública `/unirse` (estética neumórfica igual a `/login` y `/registro`) donde cualquier vecino del grupo de WhatsApp selecciona su apartamento/casa de la lista, crea su clave y queda listo.

* **Pruebas Fase 18 (`backend/tests/test_fase18_residentes.py`):**
  * Flujo multi-vecino con el mismo `codigo_invitacion`: Vecino 1 (correo precargado) entra auto-aprobado con JWT operativo; Vecino 2 (inmueble nuevo/sin inquilino) crea solicitud pendiente y tras aprobación del admin recibe acceso y correo.
  * Regeneración de código invalida el enlace anterior (`404/400`).
  * Bloqueo `403` multi-tenant y a residentes para aprobar solicitudes o crear cuentas directas.
  * Alta asistida directa funcional con Argon2 y acceso inmediato a `/api/residente/resumen/`.

