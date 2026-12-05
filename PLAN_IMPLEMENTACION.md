# Plan de Implementación Paso a Paso (Roadmap para Antigravity)

> **Cómo usar este documento:** Ejecuta una fase (o sub-tarea) a la vez con Antigravity.
> **Regla de Cierre de Fase (Obligatoria):** Al culminar cada fase, el agente **DEBE** ejecutar todas las pruebas necesarias (unitarias, de integración, linters, compilación y pruebas de endpoints/UI según corresponda) para corroborar que el programa no tenga errores, advertencias críticas ni regresiones. **No se puede avanzar a la siguiente fase hasta que el 100% de las pruebas de la fase actual pasen con éxito.**

---

## Fase 1: Infraestructura y Base de Datos (Backend Core)

**Objetivo:** Tener el entorno Docker levantado, Django + DRF configurados y el esquema de base de datos validado.

1. **Setup Inicial:**
   * Crear `docker-compose.yml` con servicios para `db` (PostgreSQL 16), `redis` (Redis 7), `backend` (Django) y `celery`.
   * Configurar proyecto Django en `backend/` con soporte para variables de entorno (`.env`), CORS (`django-cors-headers`) y documentación automática de API (`drf-spectacular` / Swagger).
2. **Modelos y Migraciones:**
   * Implementar todos los modelos definidos en `ARQUITECTURA.md` respetando `DecimalField` y las claves foráneas `condominio_id`.
   * Crear clase base abstracta `TenantModel` y `AuditLog`.
   * Ejecutar migraciones iniciales y verificar el esquema en PostgreSQL.
3. **Autenticación y Permisos Multi-Tenant:**
   * Configurar Login/Refresh con JWT (`SimpleJWT`).
   * Crear middleware o permiso personalizado `IsCondominioMember` que lea el header `X-Condominio-ID` y valide el rol del usuario en `MiembrosCondominio`.

* **Criterio de Cierre y Pruebas de la Fase 1:**
  * Ejecutar `python manage.py check` y `python manage.py makemigrations --check --dry-run` sin errores ni migraciones pendientes.
  * Verificar que todos los contenedores de Docker (`db`, `redis`, `backend`, `celery`) levanten en estado *healthy*.
  * Ejecutar pruebas automatizadas (`pytest`) que validen: creación de usuarios, obtención y refresco de tokens JWT, y bloqueo estricto de acceso (HTTP 403) cuando un usuario intenta consultar datos de un `condominio_id` al que no pertenece.

---

## Fase 2: Motor Financiero y Multimoneda (El Cerebro)

**Objetivo:** Programar toda la lógica matemática y probarla con tests unitarios antes de tocar el frontend.

1. **Servicio de Tasas de Cambio (BCV):**
   * Crear tarea programada en Celery que consulte diariamente la tasa oficial del BCV para **USD** y **EUR** y la guarde en `TasasCambio`.
   * Crear servicio `convertir_moneda(monto, moneda_origen, moneda_destino, fecha)`:
     * Si `VES -> USD` o `VES -> EUR`: divide entre la tasa BCV correspondiente.
     * Si `EUR -> USD` (o viceversa): calcula automáticamente la tasa cruzada usando las tasas BCV del día (`tasa_eur_bcv / tasa_usd_bcv`).
2. **Generación de Avisos de Cobro (Facturación Mensual):**
   * Crear servicio `generar_avisos_periodo(periodo_id)`:
     * Toma todos los `Gastos` activos del periodo.
     * Calcula el aporte de cada inmueble según `tipo_reparto` (`alicuota`, `cuota_fija` o `individual`) + porcentaje de Fondo de Reserva.
     * Genera `AvisosCobro` y `DetalleAvisoCobro` de forma atómica (`transaction.atomic()`).
     * Descuenta automáticamente si el inmueble tiene `saldo_a_favor_base > 0`.
3. **Conciliación y Aplicación de Pagos:**
   * Crear servicio `aprobar_pago(pago_id, usuario_validador)`:
     * Aplica el `monto_equivalente_base` a los `AvisosCobro` más antiguos del inmueble (FIFO) creando registros en `AplicacionPagos`.
     * Actualiza estados de los avisos (`parcial` o `pagado`).
     * Si sobra dinero tras saldar todas las deudas, suma el excedente a `Inmueble.saldo_a_favor_base`.

* **Criterio de Cierre y Pruebas de la Fase 2:**
  * Ejecutar suite completa de `pytest` (incluyendo las pruebas de la Fase 1 para evitar regresiones).
  * Validar con tests unitarios de precisión `Decimal`: cuadre exacto de alícuotas sin errores de redondeo, conversión VES a USD/EUR a tasa BCV, conversión cruzada EUR/USD, pagos parciales, pago de múltiples meses en una sola transacción y generación/aplicación de `saldo_a_favor_base`.
  * Verificar que ningún registro financiero permita `DELETE` físico y que cada aprobación/anulación genere su entrada correspondiente en `AuditLog`.

---

## Fase 3: Reportes Profesionales (PDF y Excel)

**Objetivo:** Entregar los documentos clave que los clientes y contadores necesitan.

1. **Generador de PDFs (`WeasyPrint`):**
   * Plantilla HTML/CSS ejecutiva para **Aviso de Cobro**: encabezado con logo y RIF del condominio, desglose de gastos, alícuota aplicada, total en moneda base y recuadro informativo con el equivalente al día en **Bolívares (BCV)** y en la otra divisa (**EUR/USD**).
   * Plantilla para **Recibo de Pago Conciliado** y **Carta de Solvencia** (solo descargable si la deuda total es `0.00`).
2. **Exportador e Importador Excel (`openpyxl`):**
   * **Exportar:** Cuadro de Morosidad, Relación Mensual de Gastos, Libro de Pagos Conciliados (con fórmulas `=SUM(...)` vivas y formato numérico real).
   * **Importar:** Endpoint que recibe una plantilla `.xlsx` para carga masiva de inmuebles, propietarios, alícuotas y saldos iniciales.

* **Criterio de Cierre y Pruebas de la Fase 3:**
  * Ejecutar pruebas automatizadas sobre los endpoints de descarga para comprobar que devuelven HTTP 200, el `Content-Type` correcto (`application/pdf` y `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) y archivos no vacíos ni corruptos.
  * Probar que la **Carta de Solvencia** rechace la descarga (HTTP 400/403) si el inmueble tiene deuda mayor a `0.00`.
  * Probar el importador de Excel con un archivo válido (verificando creación correcta en BD) y con archivos con errores (alícuotas inválidas, columnas faltantes, duplicados) asegurando rollback atómico y mensajes de error claros.

---

## Fase 4: Frontend Ejecutivo (Next.js + Tailwind + shadcn/ui)

**Objetivo:** Construir una interfaz limpia, moderna y sumamente intuitiva dividida por roles.

1. **Base del Frontend:**
   * Inicializar Next.js (App Router, TypeScript) + Tailwind CSS + `shadcn/ui`.
   * Configurar cliente HTTP con interceptores para enviar automáticamente el token JWT y el header `X-Condominio-ID`.
   * Crear selector de condominio en la barra superior (para administradores que gestionan múltiples edificios).
2. **Panel del Administrador (`/(admin)`):**
   * **Dashboard Ejecutivo:** KPIs principales (Tasa BCV USD/EUR del día, Recaudación del mes, % de Morosidad, Pagos por validar) y gráficos limpios.
   * **Módulo de Inmuebles:** Tabla con buscador, creación individual y botón de "Importar desde Excel".
   * **Módulo de Gastos y Periodos:** Carga de gastos con adjunto de factura y botón de "Emitir Avisos de Cobro".
   * **Bandeja de Conciliación:** Vista dividida para revisar comprobantes de pago (imagen/referencia) y aprobar o rechazar en un clic.
   * **Centro de Reportes:** Botones de descarga directa en PDF y Excel.
3. **Portal del Residente (`/(residente)`):**
   * Diseño *mobile-first* (pensado para abrirse desde enlaces de WhatsApp).
   * **Resumen de Cuenta:** Deuda actual en moneda base + equivalentes del día en Bs y EUR/USD.
   * **Formulario "Reportar Pago":** Selección de método (Pago Móvil, Zelle, Efectivo USD/EUR, etc.), cálculo automático del equivalente en tiempo real y subida de captura.
   * **Historial:** Descarga de Avisos de Cobro, Recibos y Carta de Solvencia.

* **Criterio de Cierre y Pruebas de la Fase 4:**
  * Ejecutar verificación estricta de tipos (`npx tsc --noEmit`), linter (`npm run lint`) y compilación de producción (`npm run build`) con cero errores.
  * Ejecutar pruebas de flujo completo (End-to-End) validando sin errores en consola del navegador: Login, cambio de condominio, carga de gasto, emisión de aviso, reporte de pago desde el portal residente, aprobación desde el panel admin y descarga de PDF/Excel.
  * Verificar diseño responsive en vista escritorio y vista móvil (375px).

---

## Fase 5: Pulido, Seguridad y Despliegue (MVP Listo para Comercializar)

**Objetivo:** Preparar el sistema para recibir los primeros condominios reales.

1. **Notificaciones Automáticas:** Configurar envío de correos (Resend / SendGrid) al emitir avisos de cobro y al aprobar/rechazar un pago.
2. **Seguridad:** Revisar permisos de todos los endpoints, configurar rate-limiting en login y respaldos automáticos diarios de PostgreSQL.
3. **Despliegue:** Configurar despliegue continuo (Railway / Render o VPS con Docker + Traefik/Nginx con SSL) y dominio propio.

* **Criterio de Cierre y Pruebas de la Fase 5 (Go-Live):**
  * Ejecutar la suite completa de pruebas del Backend (`pytest`) y Frontend (`npm run build` + tests) en el entorno final.
  * Verificar que las tareas programadas de Celery (consulta BCV y correos) se ejecuten correctamente sin fallos en logs.
  * Realizar auditoría básica de seguridad: comprobar `DEBUG=False` en producción, headers HTTPS/SSL activos, rate-limiting funcionando en `/login` y prueba de restauración de un respaldo de PostgreSQL.