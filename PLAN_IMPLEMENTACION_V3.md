# Plan de Implementación V3 — Fases 11 a 13 (Roadmap y Estrategia de Pruebas)

> **Cómo usar este documento:** Ejecuta una fase (o sub-tarea) a la vez con Antigravity.
> **Regla de Diseño Obligatoria (Neumorphism / Soft UI):** Toda nueva pantalla, modal, banner, selector o componente de frontend en estas fases **DEBE** seguir estrictamente el sistema de diseño definido en `PLAN_NEUMORFISMO.md` y la skill `.agents/skills/neumorphism-ui/SKILL.md`:
> * Fondo unificado `--neu-bg` (modo claro `#e0e5ec` y modo noche `#292d32`), `border: none`, doble sombra y `border-radius >= 16px`.
> * Uso coherente de estados **elevado** (tarjetas, modales, botones en reposo), **hundido** (inputs, selects, botones en `:active`, ítems activos) y **plano** (filas de tabla o etiquetas sutiles).
> * Contraste de texto `>= 4.5:1` (`--neu-text-primary` / `--neu-text-secondary`), `min-w-0` en contenedores grid/flex y compatibilidad total con `ThemeProvider` (`.dark`), escritorio y móvil (`375px`) sin scroll horizontal.
>
> **Regla de Cierre de Fase (Obligatoria):** Al culminar cada fase se deben ejecutar todas las pruebas automatizadas (`pytest -v`, `python manage.py makemigrations --check --dry-run`, `npx tsc --noEmit`, `npm run lint`, `npm run build` y verificaciones visuales en modo claro/noche y móvil `375px`) sin errores ni regresiones antes de pasar a la siguiente.

---

## Análisis Técnico Previo (Alineación con el Código Actual)

Antes de implementar las Fases 11 a 13, se detectaron 4 puntos críticos respecto a la arquitectura existente que las pruebas deben cubrir explícitamente:

1. **`NoDeleteModel` y `on_delete=models.PROTECT` vs. Limpieza de Modo Demo (Fase 11):**
   * Los modelos financieros (`Periodo`, `Gasto`, `AvisoCobro`, `DetalleAvisoCobro`, `Pago`, `TasaCambio`) heredan de `NoDeleteModel` y las llaves foráneas usan `PROTECT`. Un `.delete()` directo sobre `Condominio` fallará por diseño.
   * **Solución segura:** Al activar un plan real desde Modo Demo, desactivar el condominio demo (`activo=False`) y desvincular la membresía del usuario (`Membresia.objects.filter(usuario=usuario, condominio=condo_demo).delete()`) dentro de `transaction.atomic()`, preservando la política `NoDeleteModel` sin abrir brechas de borrado físico sobre condominios reales (`es_demo=False`).
2. **Unicidad de `Condominio.rif` en entornos Demo múltiples (Fases 11 y 12):**
   * `Condominio.rif` tiene restricción `unique=True`. El seeder `crear_entorno_demo(usuario)` debe generar un RIF único determinístico o aleatorio por usuario (ej. `DEMO-<8chars>`) para permitir registros concurrentes o múltiples sin `IntegrityError`.
3. **Nombres reales de modelos y restricciones en el codebase:**
   * Membresías: el modelo existente es `Membresia` (`apps/usuarios/models.py`), no `MiembrosCondominio`.
   * Tasas: el modelo existente es `TasaCambio` (`apps/finanzas/models.py`) con `UniqueConstraint(fields=["fecha", "moneda", "fuente"])`. Si un mismo día cambia la fuente (primaria vs. fallback), debe definirse claramente cómo `get_tasa_vigente` selecciona la más reciente o normalizar `fuente="BCV"` guardando el proveedor en metadata/logs.
4. **Cero `FloatField` y aritmética `Decimal` estricta (Fase 13):**
   * Las respuestas JSON/HTML externas de tasas BCV deben convertirse siempre desde `str` a `Decimal` (nunca `float` intermedio) y validarse (`> 0`, rango razonable), manteniendo en verde `test_sin_floatfield`.

---

## Fase 11: Registro Web, Modo Demo Interactivo y Transición a Plan Real

**Objetivo:** Permitir que cualquier administrador se registre desde la web, explore todo el sistema con datos de prueba precargados (Modo Demo) y, al seleccionar un plan real, limpie/desvincule los datos demo para comenzar desde cero con sus propios datos.

1. **Backend — Registro y Seeder de Entorno Demo:**
   * Agregar campo booleano `es_demo` (default `False`) al modelo `Condominio` (+ migración).
   * Crear endpoint público `POST /api/auth/registro/` (con rate-limiting) que:
     * Registre al nuevo `Usuario` (usando `Argon2PasswordHasher`).
     * Devuelva los tokens JWT de sesión (`access`, `refresh` + perfil/membresías).
     * Dispare el servicio `crear_entorno_demo(usuario)` dentro de `transaction.atomic()`: genera un condominio con `es_demo=True` y RIF único, poblado con inmuebles, grupos (`GrupoInmueble`), gastos, periodo emitido, avisos de cobro, pagos pendientes y tasas de ejemplo para que el dashboard, estadísticas y reportes se vean completos desde el primer ingreso.
     * Asocie al usuario en `Membresia` con rol `admin` y cree su `SuscripcionCondominio` en estado `prueba`.
   * Crear servicio `activar_plan_y_limpiar_demo(usuario, plan_codigo)` y endpoint `POST /api/suscripcion/activar-plan/`:
     * Valida que el condominio actual tenga `es_demo=True` (nunca permite limpieza/desvinculación masiva sobre condominios con `es_demo=False`).
     * Desactiva y desvincula de forma atómica (`transaction.atomic()`) el condominio demo del usuario sin violar `NoDeleteModel`.
     * Registra la selección del `PlanSuscripcion` y responde con `requiere_onboarding: true` y el `plan_codigo` elegido.
2. **Frontend — Registro y Flujo Demo -> Plan (Neumorphism UI):**
   * Crear pantalla `/registro` replicando la estética neumórfica de `/login` (tarjeta central elevada, inputs hundidos con íconos, botón principal elevado con acento esmeralda, toggle de tema y enlace hacia `/login`).
   * Agregar en `(admin)/layout.tsx` un **banner neumórfico discreto** cuando `condominio.es_demo === true` (ej. *"Modo Demo activo — Elige un plan para comenzar con tus datos reales"*) con botón elevado directo a `/(admin)/plan`.
   * En `/(admin)/plan`, al seleccionar un plan desde Modo Demo, abrir un **modal neumórfico elevado** de confirmación advirtiendo que los datos de prueba se retirarán para dejar el sistema en blanco. Al confirmar, ejecutar el endpoint y redirigir automáticamente al flujo de creación del primer condominio real.

### Plan de Pruebas Pertinentes — Fase 11

#### A. Pruebas Automatizadas Backend (`pytest` en `backend/tests/test_fase11_demo_registro.py`)
1. **Registro exitoso y seguridad de credenciales (`test_registro_exitoso_crea_demo_y_jwt`):**
   * `POST /api/auth/registro/` con datos válidos devuelve `HTTP 201`, tokens JWT (`access`, `refresh`) válidos para autenticar en `GET /api/auth/me/`.
   * Verifica que `usuario.password` inicia con `$argon2` (Argon2 activo).
   * Verifica que se creó exactamente 1 `Condominio` con `es_demo=True`, 1 `Membresia` con rol `admin`, y datos poblados (`GrupoInmueble > 0`, `Inmueble > 0`, `Gasto > 0`, `AvisoCobro > 0`, `Pago > 0`).
   * Verifica que `GET /api/dashboard/` y `GET /api/estadisticas/widgets/` responden `HTTP 200` inmediatamente tras el registro con cifras no vacías.
2. **Validaciones y casos borde de registro (`test_registro_validaciones_y_duplicados`):**
   * Email duplicado (incluyendo variación mayúsculas/minúsculas) devuelve `HTTP 400` y no crea condominios huérfanos.
   * Contraseña débil o faltante devuelve `HTTP 400`.
   * Registro de **dos usuarios distintos** consecutivos genera dos condominios demo con RIF distintos y aislamiento total (Usuario A no ve datos del demo de Usuario B).
3. **Rate-limiting en registro (`test_registro_rate_limit`):**
   * Exceder el límite configurado en `POST /api/auth/registro/` devuelve `HTTP 429 Too Many Requests`.
4. **Transición Demo -> Plan Real (`test_activar_plan_limpia_demo_atomicamente`):**
   * `POST /api/suscripcion/activar-plan/` sobre un condominio con `es_demo=True` devuelve `HTTP 200` con `requiere_onboarding: true`.
   * Verifica que el condominio demo quedó `activo=False` y desvinculado de las membresías activas del usuario, sin violar `NoDeleteModel`.
   * Verifica rollback atómico: si ocurre una excepción simulada a mitad del servicio (ej. `plan_codigo` inexistente o fallo interno), el condominio demo y su membresía permanecen intactos.
5. **Protección estricta de condominios reales (`test_activar_plan_bloquea_condominio_real`):**
   * Llamar a `POST /api/suscripcion/activar-plan/` con `X-Condominio-ID` apuntando a un condominio real (`es_demo=False`) devuelve `HTTP 400` o `HTTP 403` y **no** desactiva ni altera ningún dato real.
   * Un usuario con rol `residente` recibe `HTTP 403`.

#### B. Pruebas de Integridad, Frontend y UI — Fase 11
* `python manage.py makemigrations --check --dry-run` y `test_sin_floatfield` en verde.
* `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.
* **Verificación visual / E2E:**
  * Flujo `/registro` -> ingreso automático a `/dashboard` con banner de Modo Demo visible -> clic en banner -> `/plan` -> modal de confirmación neumórfico -> confirmación exitosa.
  * Validación en Modo Claro (`#e0e5ec`), Modo Noche (`#292d32`) y móvil (`375px`): cero scroll horizontal, contraste `>= 4.5:1` y botones con target táctil `>= 44px`.

---

## Fase 12: Creación y Gestión de Múltiples Condominios / Propiedades

**Objetivo:** Permitir a los administradores crear y gestionar distintos tipos de propiedades (edificios, centros comerciales, urbanizaciones, torres, condominios) directamente desde la interfaz web.

1. **Backend — Endpoints de Creación y Edición:**
   * Asegurar en el modelo `Condominio` los campos: `tipo_propiedad` (`edificio`, `centro_comercial`, `urbanizacion`, `torre`, `condominio`, `mixto`), `rif`, `direccion`, `moneda_base` (`USD` / `EUR`) y `porcentaje_fondo_reserva` (+ migración).
   * Habilitar `GET/POST /api/condominios/` y `GET/PATCH /api/condominios/{id}/`:
     * Al crear un condominio, normaliza `rif`, asigna automáticamente al usuario autenticado como `admin` en `Membresia` y crea su `SuscripcionCondominio` asociada (usando el plan elegido en onboarding o el plan por defecto).
     * Validar permisos multi-tenant: solo un `admin` del condominio puede editarlo (`HTTP 403` para otros usuarios o roles como `residente`/`junta`).
     * Si el usuario aún está en Modo Demo (`es_demo=True`), bloquear la creación de condominios reales (`HTTP 400/403` con mensaje claro) o guiarlo a seleccionar un plan primero.
2. **Frontend — Selector y Modal de Nueva Propiedad (Neumorphism UI):**
   * Actualizar el **selector de condominio** hundido en la barra superior (`(admin)/layout.tsx`) agregando al final la opción destacada **"+ Crear nueva propiedad / condominio"**.
   * Crear modal (reutilizable también como pantalla de onboarding post-demo) con diseño **Neumorphism**:
     * Contenedor elevado (`border-radius >= 16px`, `border: none`).
     * Inputs y selects hundidos para: Nombre, Tipo de propiedad (Edificio, Centro Comercial, Urbanización, etc.), RIF, Dirección, Moneda Base y % de Fondo de Reserva.
     * Botón de confirmación elevado que pasa a hundido en `:active`.
   * Al crear exitosamente: actualizar la lista de condominios en contexto (`AuthContext`), seleccionar automáticamente el nuevo `X-Condominio-ID` y recargar el panel en blanco listo para operar.

### Plan de Pruebas Pertinentes — Fase 12

#### A. Pruebas Automatizadas Backend (`pytest` en `backend/tests/test_fase12_condominios.py`)
1. **Creación de múltiples propiedades por el mismo usuario (`test_crear_multiples_propiedades_y_suscripcion`):**
   * Un admin autenticado (sin bloqueo demo) crea una propiedad tipo `edificio` (`USD`) y otra tipo `centro_comercial` (`EUR`) vía `POST /api/condominios/`.
   * Verifica `HTTP 201`, creación automática de `Membresia(rol="admin")` y `SuscripcionCondominio(estado="activa")` para cada propiedad, y que `es_demo=False`.
   * Verifica que `GET /api/auth/me/` y `GET /api/condominios/` devuelven ambas propiedades.
2. **Aislamiento multi-tenant estricto al cambiar `X-Condominio-ID` (`test_aislamiento_entre_propiedades`):**
   * Se crean inmuebles y gastos en Propiedad A; al consultar `GET /api/inmuebles/` y `GET /api/dashboard/` con `X-Condominio-ID: <Propiedad B>`, los totales e inmuebles son `0` (cero fuga de datos entre tenants).
3. **Edición autorizada y control de permisos (`test_editar_propiedad_permisos_y_403`):**
   * `PATCH /api/condominios/{id}/` por su `admin` actualiza `nombre`, `tipo_propiedad`, `direccion` y `porcentaje_fondo_reserva` (`HTTP 200`).
   * `PATCH /api/condominios/{id}/` por un usuario sin membresía en ese condominio o con rol `residente`/`junta` devuelve `HTTP 403` (o `404` si está filtrado por tenant, sin modificar el registro).
   * Validar que no se pueda inyectar `es_demo=True` ni alterar campos protegidos vía `PATCH`.
4. **Validaciones de negocio y bloqueo en Modo Demo (`test_validaciones_rif_y_bloqueo_demo`):**
   * RIF duplicado devuelve `HTTP 400` claro (sin `500 IntegrityError`).
   * `tipo_propiedad` o `moneda_base` inválido o `porcentaje_fondo_reserva < 0` / `> 100` devuelve `HTTP 400`.
   * Usuario cuyo único condominio activo tiene `es_demo=True` recibe `HTTP 403` / `HTTP 400` al intentar `POST /api/condominios/` hasta activar un plan.

#### B. Pruebas de Integridad, Frontend y UI — Fase 12
* `python manage.py makemigrations --check --dry-run` y `test_sin_floatfield` en verde.
* `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.
* **Verificación visual / E2E:**
  * Seleccionar **"+ Crear nueva propiedad / condominio"** en el selector superior -> completar formulario -> confirmar cambio automático de `X-Condominio-ID` y dashboard en blanco.
  * Validar flujo de onboarding post-demo (cuando el usuario no tiene condominios activos tras salir del demo, se muestra automáticamente el modal/vista de creación).
  * Revisión en Modo Claro, Modo Noche y móvil (`375px`): modal sin desborde vertical ni scroll horizontal.

---

## Fase 13: Sincronización de Tasa BCV en Tiempo Real (USD y EUR)

**Objetivo:** Mantener la tasa oficial del Banco Central de Venezuela (BCV) actualizada de forma automática y confiable, permitiendo además su refresco inmediato desde la interfaz.

1. **Backend — Servicio Resiliente de Tasas BCV:**
   * Actualizar el servicio de tasas en `apps/finanzas/` para consultar **USD y EUR** mediante una estrategia en cascada (con caché en Redis):
     1. **Fuente primaria:** API externa JSON rápida y estable para tasas oficiales BCV (ej. `ve.dolarapi.com` o `pydolarve`).
     2. **Fuente secundaria (fallback):** Scraping directo a `bcv.org.ve` con manejo de timeout y verificación SSL controlada.
     3. **Resguardo:** Si ambas fuentes fallan, conservar la última tasa válida registrada en `TasaCambio` y emitir alerta en logs sin interrumpir la operación.
   * Parsear y almacenar siempre en `Decimal` (cuantizado a 4 decimales, sin `float` intermedio) validando que la tasa sea `> 0`.
   * Configurar Celery Beat para sincronizar periódicamente (cada 30–60 minutos en horario hábil + cierre diario) y guardar/actualizar en `TasaCambio`.
   * Crear endpoint `POST /api/tasas/sincronizar/` protegido con autenticación (admin) y cooldown en Redis/caché (ej. 5 minutos) para forzar una consulta inmediata y devolver `{ usd, eur, fuente, ultima_actualizacion }`.
2. **Frontend — Tarjeta KPI BCV Interactiva (Neumorphism UI):**
   * Actualizar el widget `kpi_tasas_bcv` en el Dashboard y Estadísticas manteniendo la estética **Neumorphism**:
     * Tarjeta elevada con lectura clara de tasa **USD** y **EUR** en `Decimal` formateado (`tabular-nums`).
     * Etiqueta discreta con la fecha/hora exacta de última actualización (`--neu-text-secondary`).
     * **Botón neumórfico circular/compacto de refresco** (elevado -> hundido al presionar, con animación sutil de carga `animate-spin`) que llama a `POST /api/tasas/sincronizar/` y muestra feedback claro si está en cooldown.

### Plan de Pruebas Pertinentes — Fase 13

#### A. Pruebas Automatizadas Backend (`pytest` en `backend/tests/test_fase13_tasas_bcv.py`)
1. **Sincronización exitosa desde fuente primaria (`test_sincronizar_bcv_fuente_primaria_mock`):**
   * Mock HTTP de la API primaria devolviendo USD y EUR válidos.
   * Verifica que se crean/actualizan ambos registros en `TasaCambio` con tipo exacto `Decimal` (4 decimales) y sin duplicados al re-ejecutar el mismo día (`update_or_create` respetando `uniq_tasa_fecha_moneda_fuente`).
2. **Activación automática de fallback ante caída de fuente primaria (`test_sincronizar_bcv_fallback_scraping`):**
   * Mock de fuente primaria lanzando `Timeout` / `ConnectionError` / `HTTP 503` y mock de `bcv.org.ve` devolviendo HTML válido con coma decimal venezolana (ej. `"56,8245"`).
   * Verifica parseo exacto a `Decimal("56.8245")`, persistencia en BD y retorno de `fuente` indicando el fallback.
3. **Resguardo ante fallo total de fuentes y datos corruptos (`test_sincronizar_bcv_fallo_total_conserva_ultima_tasa`):**
   * Con una tasa previa válida en BD, ambas fuentes fallan (o devuelven `"0"`, `"-5"`, `"NaN"` o HTML malformado).
   * Verifica que el servicio **no** lanza excepción no controlada, **no** sobrescribe la última tasa válida con basura, registra log de advertencia (`caplog`) y mantiene operativos los cálculos de equivalentes.
4. **Endpoint `POST /api/tasas/sincronizar/`, permisos y cooldown (`test_endpoint_sincronizar_cooldown_y_permisos`):**
   * Un usuario no autenticado recibe `HTTP 401`; un `residente` recibe `HTTP 403`.
   * Primera llamada de un `admin` devuelve `HTTP 200` con `{ usd, eur, fuente, ultima_actualizacion }`.
   * Segunda llamada inmediata dentro de la ventana de cooldown (5 min) devuelve `HTTP 429` con `retry_after` (o respuesta controlada indicando cooldown) **sin** realizar llamadas HTTP externas adicionales (verificado con `mock.assert_called_once()`).
5. **Registro de tarea periódica Celery Beat (`test_celery_beat_schedule_tasas_bcv`):**
   * Verifica que `CELERY_BEAT_SCHEDULE` incluye la tarea programada de sincronización BCV y que la tarea invocada directamente ejecuta el servicio correctamente.

#### B. Pruebas de Integridad, Frontend y UI — Fase 13
* `pytest -v` (suite completa Fases 1 a 13) con 100% de pruebas en verde, incluyendo `test_sin_floatfield`.
* `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.
* **Verificación visual / E2E:**
  * Clic en el botón de refresco del widget BCV en `/dashboard` y `/estadisticas`: muestra spinner de carga, actualiza valores USD/EUR y hora sin recargar la página, y al volver a pulsar muestra aviso claro de cooldown.
  * Revisión en Modo Claro, Modo Noche y móvil (`375px`): botón de refresco accesible (`>= 44px` o área táctil cómoda), sin desbordes ni solapamiento con el título de la tarjeta.

---

## Matriz Resumen de Cobertura de Pruebas (V3)

| Fase | Archivo de Pruebas Backend | Cobertura Clave | Verificación Frontend / CI |
|---|---|---|---|
| **Fase 11** | `backend/tests/test_fase11_demo_registro.py` | Registro + Argon2 + JWT, seeder demo aislado con RIF único, rate-limit `429`, limpieza atómica sin violar `NoDeleteModel`, bloqueo `es_demo=False` | `/registro`, banner demo, modal confirmación en `/plan`, `tsc`/`lint`/`build`, móvil `375px` |
| **Fase 12** | `backend/tests/test_fase12_condominios.py` | Creación multipropiedad + membresía + suscripción, aislamiento `X-Condominio-ID`, `PATCH` con `403` multi-tenant, validación RIF/campos, bloqueo en demo | Selector "+ Crear propiedad", modal/onboarding neumórfico, cambio automático de contexto |
| **Fase 13** | `backend/tests/test_fase13_tasas_bcv.py` | Mocks cascada primaria -> fallback HTML coma decimal -> resguardo, `Decimal` estricto, cooldown `429`, permisos admin, Celery Beat | Widget `kpi_tasas_bcv` interactivo en Dashboard y Estadísticas, spinner + mensaje cooldown |
