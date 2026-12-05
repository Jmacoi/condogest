# Plan de Implementación V2 — Fases 6 a 10 (Roadmap para Antigravity)

> **Cómo usar este documento:** Ejecuta una fase a la vez tomando como referencia técnica [ARQUITECTURA_V2.md](./ARQUITECTURA_V2.md).
> **Regla de Cierre de Fase (Obligatoria):** Al culminar cada fase se deben ejecutar todas las pruebas automatizadas (`pytest`, `tsc --noEmit`, `npm run lint`, `npm run build` y verificaciones específicas de la fase) sin errores ni regresiones antes de pasar a la siguiente.

---

## Fase 6: Modo Noche (Dark Mode) y Plantillas Profesionales de Excel (Req. #8 y #9)

**Objetivo:** Mejorar la experiencia visual ejecutiva día/noche y estandarizar la carga/descarga masiva en Excel.

1. **Modo Noche en Todo el Frontend (Req. #9):**
   * Crear `frontend/src/lib/theme-context.tsx` con soporte `light` / `dark` / `system`, persistencia en `localStorage` y script anti-FOUC en `src/app/layout.tsx`.
   * Configurar `@custom-variant dark` en `src/app/globals.css` y adaptar componentes UI (`button`, `card`, `badge`, `input`, `dialog`), Login, Panel Administrativo (incluyendo gráficos Recharts) y Portal del Residente.
   * Agregar botón toggle Sol/Luna en las barras superiores.
2. **Plantilla Oficial Excel para Importar y Exportar (Req. #8):**
   * Crear endpoint `GET /api/inmuebles/plantilla.xlsx` que genere el archivo `.xlsx` con pestañas `Instrucciones` e `Inmuebles`, estilos corporativos, formato numérico real y listas desplegables (`DataValidation`).
   * Agregar botón **"Descargar Plantilla Excel"** dentro del modal de importación en `/(admin)/inmuebles`.
   * Unificar estilos corporativos (membrete del condominio, `freeze_panes`, `auto_filter`, fórmulas `=SUM(...)`) en `apps/reportes/excel.py` y añadir `GET /api/reportes/inmuebles.xlsx` en el Centro de Reportes.

* **Criterio de Cierre y Pruebas de la Fase 6:**
  * `pytest` valida que `GET /api/inmuebles/plantilla.xlsx` y `GET /api/reportes/inmuebles.xlsx` devuelven HTTP 200, `Content-Type` Excel válido, validaciones de datos presentes y archivo legible con `openpyxl` que además puede re-importarse sin errores.
  * `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.
  * Verificación visual de contraste en Modo Claro y Modo Noche en escritorio y móvil (375px).

---

## Fase 7: Categorías de Inmuebles y Estadísticas Modulares (Req. #1 y #2)

**Objetivo:** Permitir organizar condominios complejos (edificios, torres, pisos, locales, casas) y analizar sus finanzas mediante un panel de estadísticas personalizable.

1. **Categorías Jerárquicas de Inmuebles (Req. #2):**
   * Crear modelo `GrupoInmueble` (con `padre` opcional y `tipo`: edificio, torre, piso, zona, manzana) y agregar `tipo_unidad`, `grupo` y `piso_o_nivel` a `Inmueble` (+ migraciones y soporte en importador/plantilla Excel).
   * Crear endpoints `GET/POST/PATCH /api/grupos-inmuebles/` y filtros por grupo/tipo en `GET /api/inmuebles/`.
   * Permitir asignar gastos a un `grupo_objetivo` (reparto proporcional solo entre las unidades de ese edificio/torre/piso).
   * Actualizar `/(admin)/inmuebles` y `/(admin)/gastos` con gestión de categorías y filtros rápidos.
2. **Sistema Modular de Estadísticas (Req. #1):**
   * Crear `apps/finanzas/estadisticas.py` con widgets desacoplados (`kpi_tasas_bcv`, `kpi_recaudacion_mes`, `kpi_morosidad`, `chart_facturado_vs_recaudado`, `chart_morosidad_por_categoria`, `chart_metodos_pago`, `table_antiguedad_saldos`, `kpi_fondo_reserva`).
   * Crear modelo `PreferenciaDashboard` y endpoints `GET /api/estadisticas/widgets/` y `GET/PUT /api/estadisticas/preferencias/`.
   * Construir la vista modular en `/(admin)/dashboard` (o `/(admin)/estadisticas`) con panel **"Personalizar Widgets"** (activar/desactivar, reordenar y cambiar tamaño) adaptado a Modo Claro y Modo Noche.

* **Criterio de Cierre y Pruebas de la Fase 7:**
  * `pytest` valida creación jerárquica Edificio -> Piso, reparto de gasto exclusivo por grupo con cuadre exacto en `Decimal`, cálculo correcto de cada widget (incluyendo Aging Report 0–30/31–60/61–90/+90 días) y persistencia de preferencias por usuario/condominio.
  * `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.

---

## Fase 8: Cobranza Automática a Morosos con Factura PDF + Timer Anti-Duplicados (Req. #3, #4 y #6)

**Objetivo:** Automatizar el cobro por correo con el aviso PDF adjunto y blindar el registro de pagos contra duplicados.

1. **Notificación a Morosos con Factura PDF Adjunta (Req. #3 y #4):**
   * Extender `apps/core/notificaciones.py` para soportar **adjuntos PDF** en SMTP, Resend y SendGrid.
   * Crear modelos `PoliticaCobranza` e `HistorialNotificacion` (anti-spam + auditoría).
   * Adjuntar automáticamente el PDF del Aviso de Cobro (`pdf.aviso_pdf`) al emitir avisos y al enviar recordatorios de morosidad.
   * Crear tarea Celery Beat diaria (`notificar_morosos_diario`, 09:00 AM) y endpoint `POST /api/morosidad/notificar/` para envío manual desde el panel administrativo (individual o masivo), más pantalla de configuración y registro de envíos.
2. **Timer Anti-Duplicados e Idempotencia de Pagos (Req. #6):**
   * Agregar `idempotency_key` y `UniqueConstraint` parcial `(condominio, metodo, referencia)` para pagos no rechazados en `Pago`.
   * Implementar validación de `Idempotency-Key` y cooldown por inmueble/usuario en caché (`PAGO_COOLDOWN_SECONDS=60`, devolviendo `HTTP 429` con `retry_after`).
   * En `/(residente)/portal`, implementar generación automática de `Idempotency-Key`, bloqueo de doble clic y **timer visual regresivo** persistido en `localStorage`.

* **Criterio de Cierre y Pruebas de la Fase 8:**
  * `pytest` valida: envío de correo con adjunto PDF no vacío (`application/pdf`), bloqueo anti-spam vía `HistorialNotificacion`, idempotencia por `Idempotency-Key`, rechazo `409/400` de referencia duplicada en PostgreSQL y cooldown `429` con `retry_after`.
  * `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.

---

## Fase 9: Encriptado Integral y Planes SaaS por Cantidad de Unidades (Req. #7 y #10)

**Objetivo:** Elevar el estándar de protección de datos en reposo/tránsito y habilitar la monetización por cupo de casas/apartamentos/negocios.

1. **Encriptado Integral del Software (Req. #7):**
   * Implementar `apps/core/crypto.py` (`MultiFernet` AES-256 con rotación de claves) y campos `EncryptedCharField` / `EncryptedTextField`.
   * Cifrar en reposo PII y datos bancarios receptores (`Usuario.telefono`, nuevo modelo `CuentaBancariaCondominio`).
   * Activar `Argon2PasswordHasher` como hasher principal y rotación + blacklist de refresh tokens JWT.
   * Actualizar `scripts/backup_db.sh` y `scripts/restore_db.sh` para cifrar/descifrar respaldos con OpenSSL AES-256-CBC + PBKDF2 (`BACKUP_ENCRYPTION_KEY`).
2. **Planes SaaS por Cantidad de Inmuebles/Negocios (Req. #10):**
   * Crear app `apps/suscripciones` con `PlanSuscripcion` (`starter` 25, `residencial` 80, `comercial` 200, `enterprise` ilimitado) y `SuscripcionCondominio`.
   * Integrar `verificar_cupo_inmuebles` en creación individual e importación masiva Excel, y `verificar_feature` en módulos avanzados.
   * Crear endpoint `GET /api/suscripcion/actual/` y pantalla `/(admin)/plan` mostrando uso actual (barra de progreso `X / Y inmuebles`), tabla comparativa de planes y solicitud de upgrade.

* **Criterio de Cierre y Pruebas de la Fase 9:**
  * `pytest` valida: valor cifrado en BD distinto al texto plano, lectura transparente desde ORM, rotación de clave `MultiFernet`, hash Argon2 en nuevos usuarios, bloqueo por límite de plan al superar `max_inmuebles` (tanto en `POST /api/inmuebles/` como en importación Excel con rollback) y gating de features.
  * Prueba real de respaldo cifrado (`.sql.gz.enc`) y restauración verificada.
  * `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.

---

## Fase 10: Servidor Propio (VPS), Storage S3/R2 y Go-Live V2 (Req. #5)

**Objetivo:** Dejar toda la ingeniería lista para montar y operar el backend en un servidor propio dedicado con almacenamiento persistente y respaldos externos.

1. **Almacenamiento S3 / Cloudflare R2:**
   * Integrar `django-storages[s3]` + `boto3` en `config/settings.py` controlado por `STORAGE_BACKEND=s3` para comprobantes de pago y facturas de gastos.
2. **Automatización de Servidor Propio (VPS Ubuntu 24.04):**
   * Crear `scripts/setup_server.sh` (UFW, Fail2Ban, Docker, swap, rotación de logs).
   * Crear `deploy/nginx/condogest.conf` (alternativa Nginx + Certbot SSL con rate-limiting y límites de carga) y soporte de respaldo off-site hacia S3/R2 en `scripts/backup_db.sh`.
   * Actualizar `DESPLIEGUE.md` con guía paso a paso de migración desde Render/Vercel hacia servidor propio VPS.

* **Criterio de Cierre y Pruebas de la Fase 10 (Go-Live V2):**
  * Suite completa `pytest -v` (Fases 1 a 10) pasando al 100% + `python manage.py check --deploy` con 0 alertas de seguridad.
  * Frontend `npx tsc --noEmit`, `npm run lint` y `npm run build` con 0 errores.
  * Validación de `docker-compose.prod.yml`, sintaxis de `scripts/setup_server.sh` (`sh -n`) y `deploy/nginx/condogest.conf`, y prueba de subida/descarga con backend de storage simulado.
