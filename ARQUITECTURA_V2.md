# Arquitectura V2 — Evolución Comercial y Escalamiento de CondoGest SaaS

> **Instrucción para el Agente:** Este documento extiende [ARQUITECTURA.md](./ARQUITECTURA.md) para las **Fases 6 a 10**. Se mantienen intactos los 5 mandamientos originales (`DecimalField`, inmutabilidad contable sin `DELETE` físico, aislamiento multi-tenant por `condominio_id`, moneda `_base` y lógica en `services.py`).

---

## 1. Mapa de Nuevas Capacidades (V2)

| # | Requerimiento | Módulo Backend | Módulo Frontend |
|---|---|---|---|
| 1 | Estadísticas Modulares | `apps/finanzas` (`estadisticas.py`) | `/(admin)/dashboard` + `/(admin)/estadisticas` |
| 2 | Categorías de Inmuebles (edificios, pisos, tipos) | `apps/condominios` (`GrupoInmueble`, `tipo_unidad`) | `/(admin)/inmuebles`, `/(admin)/gastos` |
| 3 y 4 | Notificación a Morosos + Factura PDF adjunta | `apps/core` (`notificaciones.py`, `HistorialNotificacion`) | `/(admin)/morosidad` / `/(admin)/reportes` |
| 5 | Infraestructura Servidor Propio (VPS + S3/R2) | `config/settings.py`, `scripts/setup_server.sh`, `nginx/` | — |
| 6 | Timer Anti-Duplicados e Idempotencia de Pagos | `apps/pagos` (`idempotency_key`, `UniqueConstraint`, cooldown) | `/(residente)/portal` |
| 7 | Encriptado Integral (Tránsito, Reposo, Backups, Argon2) | `apps/core/crypto.py`, `settings.py`, `scripts/backup_db.sh` | HTTPS + Cookies seguras |
| 8 | Plantillas Corporativas Excel (Importar / Exportar) | `apps/condominios/plantilla.py`, `apps/reportes/excel.py` | `/(admin)/inmuebles`, `/(admin)/reportes` |
| 9 | Modo Noche (Dark Mode) | — | `ThemeProvider`, `globals.css`, todos los layouts y gráficos |
| 10 | Planes SaaS por Cantidad de Unidades/Negocios | `apps/suscripciones` (`Plan`, `SuscripcionCondominio`) | `/(admin)/plan`, Landing/Precios, Guards de cuota |

---

## 2. Diseño Técnico por Módulo

### 2.1. Categorías Jerárquicas de Inmuebles (Req. #2)
Se extiende `apps/condominios/models.py` preservando `torre_o_zona` para compatibilidad con datos existentes:

* **`GrupoInmueble`** *(árbol multi-tenant para Edificio -> Torre -> Piso / Sector)*:
  * `id` (UUID, PK), `condominio_id` (FK), `nombre` (VarChar 80, ej. `"Edificio Norte"`, `"Piso 4"`, `"Zona Comercial"`), `tipo` (`edificio` | `torre` | `piso` | `zona` | `manzana` | `otro`), `padre_id` (FK self, Nullable), `orden` (Int, default `0`).
  * *Constraint:* Unique(`condominio`, `padre`, `nombre`).
* **Extensiones en `Inmueble`**:
  * `tipo_unidad` (`apartamento` | `casa` | `local_comercial` | `oficina` | `townhouse` | `estacionamiento` | `deposito`, default `apartamento`).
  * `grupo_id` (FK `GrupoInmueble`, Nullable).
  * `piso_o_nivel` (VarChar 30, blank=True).
* **Uso en Gastos:** opcionalmente un `Gasto` puede tener `grupo_objetivo_id` (FK `GrupoInmueble`, Nullable) para repartir gastos exclusivos de un edificio/torre/piso únicamente entre los inmuebles de ese grupo (recalculando alícuota proporcional interna del grupo).

---

### 2.2. Sistema Modular de Estadísticas (Req. #1)
* **Backend (`GET /api/estadisticas/widgets/` y `GET/PUT /api/estadisticas/preferencias/`):**
  * Modelo `PreferenciaDashboard` (`usuario_id`, `condominio_id`, `layout_json` con lista ordenada de widgets activos y tamaño `sm | md | lg`).
  * Catálogo de **Widgets Modulares Independientes** (cada widget tiene su propio agregador en `apps/finanzas/estadisticas.py` usando solo `Decimal`):
    1. `kpi_tasas_bcv`: Tasa USD/EUR del día + variación respecto a tasa previa.
    2. `kpi_recaudacion_mes`: Recaudado vs Meta Facturada del mes.
    3. `kpi_morosidad`: % de morosidad global y monto pendiente.
    4. `chart_facturado_vs_recaudado`: Serie histórica mensual (6–12 meses).
    5. `chart_morosidad_por_categoria`: Deuda y % morosidad agrupado por `GrupoInmueble` (edificio/piso) o `tipo_unidad` (casas vs locales).
    6. `chart_metodos_pago`: Distribución de ingresos por método (`Pago Móvil`, `Zelle`, `USDT`, `EUR`, etc.).
    7. `table_antiguedad_saldos` *(Aging Report)*: Deuda clasificada en 0–30, 31–60, 61–90 y +90 días.
    8. `kpi_fondo_reserva`: Acumulado del fondo de reserva por periodo.
* **Frontend:**
  * Panel de personalización **"Configurar Widgets"** (activar/desactivar, mover arriba/abajo, cambiar ancho y restablecer por defecto) persistido en PostgreSQL por usuario y condominio.

---

### 2.3. Servicio de Notificación a Morosos con Factura PDF Adjunta (Req. #3 y #4)
* **Configuración por Condominio (`PoliticaCobranza`):**
  * `condominio_id` (OneToOne), `activo` (Bool), `dias_previos_recordatorio` (Int, ej. 3 días antes del vencimiento), `dias_gracia_morosidad` (Int, ej. 5 días después), `frecuencia_recordatorio_dias` (Int, ej. cada 7 días), `adjuntar_pdf_aviso` (Bool, default `True`), `mensaje_personalizado` (Text, blank=True).
* **Auditoría Anti-Spam (`HistorialNotificacion`):**
  * `id` (UUID), `condominio_id`, `inmueble_id`, `aviso_cobro_id` (Nullable), `tipo` (`aviso_emitido` | `recordatorio_previo` | `morosidad` | `pago_aprobado` | `pago_rechazado`), `destinatario_email`, `adjunto_pdf` (Bool), `estado` (`enviado` | `fallido`), `detalle_error` (Text, blank=True), `creado_en`.
  * Impide enviar más de un correo del mismo tipo al mismo inmueble dentro de la ventana `frecuencia_recordatorio_dias`.
* **Adjunto PDF en `enviar_correo(...)`:**
  * Se extiende `apps/core/notificaciones.py` con parámetro `adjuntos: list[tuple[str, bytes, str]] | None = None`:
    * **SMTP:** `msg.attach(filename, content_bytes, mimetype)`.
    * **Resend API:** `"attachments": [{"filename": name, "content": base64_str}]`.
    * **SendGrid API:** `"attachments": [{"content": base64_str, "type": mimetype, "filename": name}]`.
  * Al emitir avisos (`notificar_avisos_periodo_task`) y al notificar morosidad (`notificar_morosos_diario` en Celery Beat a las 09:00 AM o disparo manual desde el panel admin), se genera el PDF oficial con `pdf.aviso_pdf(aviso)` y se adjunta automáticamente al correo del propietario/inquilino.

---

### 2.4. Timer Anti-Duplicados e Idempotencia de Pagos (Req. #6)
Protección coordinada en **3 capas** para eliminar pagos duplicados por doble clic, mala conexión móvil o reenvíos accidentales:

1. **Capa Base de Datos (PostgreSQL):**
   * Nuevos campos en `Pago`: `idempotency_key` (`UUIDField`, Nullable, Unique por condominio).
   * `UniqueConstraint` parcial en `Pago`:
     * `uniq_pago_referencia_activa`: único `(condominio, metodo, referencia)` con `condition=Q(referencia__gt="") & ~Q(estado="rechazado")`. Si un pago fue rechazado, el vecino sí puede volver a reportar corrigiendo datos; si está `por_validar` o `aprobado`, PostgreSQL impide el duplicado a nivel ACID.
2. **Capa Backend (Cooldown + Idempotencia):**
   * Header opcional `Idempotency-Key` (UUID) en `POST /api/pagos/`: si ya existe un pago con esa clave para el mismo condominio/usuario, devuelve el pago existente (HTTP 200) sin crear otro.
   * Cooldown en caché (`Redis` / `LocMem`) por `(condominio_id, inmueble_id, usuario_id)` configurable (`PAGO_COOLDOWN_SECONDS`, default `60` segundos): si intenta enviar otro pago antes de que venza el timer, responde `HTTP 429` con `{"detail": "...", "retry_after": <segundos>}`.
3. **Capa Frontend (`/(residente)/portal`):**
   * Genera un `crypto.randomUUID()` como `Idempotency-Key` al abrir el formulario "Reportar Pago".
   * Deshabilita el botón mientras se envía y, tras enviar con éxito (o recibir `429`), muestra un **contador regresivo visual** (`"Podrás reportar otro pago en 00:59"`) persistido en `localStorage` para resistir recargas accidentales de la página.

---

### 2.5. Encriptado Integral del Software (Req. #7)
Seguridad por capas alineada a estándares OWASP (sin romper búsquedas ni integridad referencial):

1. **En Tránsito (TLS 1.3):**
   * HTTPS obligatorio en frontend/API (HSTS preload), PostgreSQL con `sslmode=require`, Redis con soporte `rediss://`.
2. **Contraseñas y Sesiones JWT:**
   * Hasher primario **Argon2** (`django.contrib.auth.hashers.Argon2PasswordHasher` via `argon2-cffi`), manteniendo PBKDF2 como fallback transparente para contraseñas ya existentes.
   * Rotación de refresh tokens JWT (`ROTATE_REFRESH_TOKENS=True`, `BLACKLIST_AFTER_ROTATION=True` con `rest_framework_simplejwt.token_blacklist`).
3. **Datos Sensibles en Reposo (Field-Level Encryption — AES-256 / Fernet):**
   * Módulo `apps/core/crypto.py` basado en `cryptography.fernet.MultiFernet` (soporta rotación de claves vía `FIELD_ENCRYPTION_KEYS` separadas por coma sin downtime).
   * Campos personalizados `EncryptedCharField` y `EncryptedTextField` aplicados a PII y datos financieros sensibles:
     * `Usuario.telefono` (cifrado en reposo).
     * Datos bancarios receptores del condominio (`CuentaBancariaCondominio`: número de cuenta, teléfono pago móvil, correo Zelle, RIF/cédula del titular).
   * Regla estricta: las claves de cifrado **nunca** viven en el código ni en Git; se inyectan exclusivamente por variables de entorno / secrets manager.
4. **Respaldos de Base de Datos Cifrados:**
   * Actualización de `scripts/backup_db.sh` y `scripts/restore_db.sh` para cifrar opcionalmente los respaldos con **AES-256-CBC + PBKDF2** (`openssl enc -aes-256-cbc -pbkdf2 -salt`) cuando `BACKUP_ENCRYPTION_KEY` está definido, generando `.sql.gz.enc`.

---

### 2.6. Plantilla Profesional Excel (Importación y Exportación) (Req. #8)
* **Importación (`GET /api/inmuebles/plantilla.xlsx`):**
  * Genera un libro `.xlsx` con 2 pestañas:
    1. `Instrucciones`: reglas de llenado, explicación de alícuotas (deben sumar 100%), categorías y ejemplos.
    2. `Inmuebles`: encabezados estilizados en azul corporativo, fila de ejemplo comentada, ancho de columnas autoajustado, formato numérico real (`0.00000` para alícuota, `#,##0.00` para saldo) y **listas desplegables de validación (`DataValidation`)** para `tipo_unidad` y grupos existentes del condominio.
  * El importador (`apps/condominios/importador.py`) se amplía para leer `tipo_unidad`, `grupo` y `piso_o_nivel` manteniendo compatibilidad hacia atrás con la plantilla v1 y rollback atómico total.
* **Exportación (`apps/reportes/excel.py`):**
  * Helper común de estilo corporativo: encabezado con Nombre del Condominio, RIF, Moneda Base y fecha de emisión; congelamiento de fila de títulos (`freeze_panes`), autofiltro (`auto_filter`), formato numérico real y fórmulas `=SUM(...)` vivas.
  * Nuevo reporte: `GET /api/reportes/inmuebles.xlsx` (Directorio completo de inmuebles por categoría con deudas y saldos a favor).

---

### 2.7. Modo Noche / Dark Mode (Req. #9)
* **Arquitectura de Tema (`frontend/src/lib/theme-context.tsx`):**
  * Soporte para `light`, `dark` y `system` (respetando `prefers-color-scheme`), guardado en `localStorage`.
  * Script inline minimalista en `src/app/layout.tsx` para aplicar la clase `dark` en `<html>` antes del primer paint (evita el parpadeo blanco / FOUC).
  * Tailwind v4 configurado con `@custom-variant dark (&:where(.dark, .dark *));` en `globals.css`.
  * Botón toggle accesible (íconos Lucide `Sun` / `Moon`) en la barra superior del Panel Administrativo, Portal del Residente y Login.
  * Paleta Dark Mode ejecutiva: fondo `#020617` (`slate-950`), tarjetas `#0F172A` (`slate-900`), bordes `#1E293B` (`slate-800`), texto primario `#F8FAFC`, texto secundario `#94A3B8`, acentos esmeralda `#10B981`, y ejes/tooltips de Recharts adaptados dinámicamente al tema activo.

---

### 2.8. Apartado Técnico de Servidor Propio (Backend VPS + Storage S3/R2) (Req. #5)
* **Almacenamiento Persistente de Archivos (S3 / Cloudflare R2):**
  * Integración de `django-storages[s3]` + `boto3` en `settings.py` activado cuando `STORAGE_BACKEND=s3` (`AWS_STORAGE_BUCKET_NAME`, `AWS_S3_ENDPOINT_URL`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`) con URLs firmadas o dominio público R2. En local/dev sigue usando `FileSystemStorage`.
* **Provisionamiento de Servidor Linux (`scripts/setup_server.sh`):**
  * Script idempotente para Ubuntu 24.04 LTS: instala Docker + Compose, crea usuario `deploy`, habilita firewall `ufw` (solo puertos 22, 80, 443), configura `fail2ban` para SSH, configura swap (2 GB) y límites de logs de Docker (`max-size: 10m`, `max-file: 3`).
* **Configuración Nginx alternativa a Traefik (`deploy/nginx/condogest.conf`):**
  * Proxy reverso con HTTP/2, TLS 1.2/1.3, headers de seguridad, `client_max_body_size 15M`, rate limiting en edge (`limit_req_zone`) y compresión gzip para quienes prefieran Nginx + Certbot en lugar de Traefik.
* **Respaldos Off-Site:**
  * Extensión de `scripts/backup_db.sh` para subir automáticamente el `.sql.gz.enc` a un bucket S3/R2 externo si `BACKUP_S3_URI` está configurado.

---

### 2.9. Planes SaaS según Cantidad de Casas/Inmuebles o Negocios (Req. #10)

#### Estructura de Costos Reales de Infraestructura (Base Mensual)
| Recurso | Escala Inicial (1–15 condominios) | Escala Crecimiento (15–60 condominios) |
|---|---|---|
| VPS Dedicado (Hetzner / DigitalOcean 4 vCPU, 8 GB RAM) | \$12 – \$24 / mes | \$40 – \$60 / mes |
| Backups Off-site + Comprobantes (Cloudflare R2) | \$0 (10 GB gratis) | \$2 – \$5 / mes |
| Correos Transaccionales (Resend / SendGrid) | \$0 (3.000/mes gratis) | \$20 / mes (50.000/mes) |
| Dominio + DNS + SSL (Cloudflare) | ~\$1 / mes | ~\$1 / mes |
| **Costo Operativo Total Estimado** | **~\$15 – \$25 / mes** | **~\$65 – \$85 / mes** |

> **Punto de equilibrio:** Con **1 a 2 condominios** en Plan Residencial ya cubres el 100% del servidor; a partir del 3.º todo es margen operativo.

#### Catálogo de Planes Sugerido (Configurable desde BD / Admin)
| Plan | Código | Límite Unidades (Casas/Aptos/Locales) | Precio Sugerido (USD/mes) | Funcionalidades Incluidas |
|---|---|---|---|---|
| **Emprendedor / Pequeño** | `starter` | Hasta **25** unidades | **\$15 / mes** | Facturación multimoneda BCV, Portal Residente, Conciliación, PDFs y Excel básicos |
| **Residencial** | `residencial` | Hasta **80** unidades | **\$35 / mes** | Todo lo anterior + Categorías (edificios/pisos), Recordatorios automáticos a morosos con PDF adjunto |
| **Torre / Comercial** | `comercial` | Hasta **200** unidades | **\$70 / mes** | Todo lo anterior + Estadísticas modulares avanzadas, Gastos por torre/sector, Storage ampliado |
| **Administradora / Enterprise** | `enterprise` | **Ilimitadas** (o >200) | **Desde \$120 / mes** *(o \$0.45/unidad)* | Multi-condominio ilimitado, soporte prioritario, dominio personalizado y backups dedicados |

#### Modelos de Suscripción (`apps/suscripciones/models.py`)
* **`PlanSuscripcion`**: `codigo` (Unique), `nombre`, `descripcion`, `max_inmuebles` (Int, `0` = ilimitado), `precio_mensual_usd` (`DecimalField(10,2)`), `permite_notificacion_morosos` (Bool), `permite_estadisticas_avanzadas` (Bool), `permite_categorias_jerarquicas` (Bool), `activo` (Bool).
* **`SuscripcionCondominio`**: `condominio` (OneToOne), `plan` (FK `PlanSuscripcion`), `estado` (`prueba` | `activa` | `vencida` | `suspendida`), `fecha_inicio` (Date), `fecha_fin` (Date, Nullable), `max_inmuebles_override` (Int, Nullable — para acuerdos especiales).
* **Enforcement en Servicios (`apps/suscripciones/services.py`):**
  * `verificar_cupo_inmuebles(condominio, nuevos=1)`: valida antes de crear un inmueble o importar un Excel que `actuales + nuevos <= limite_plan`. Si excede, lanza `ServicioError` con mensaje claro indicando el límite y el plan sugerido.
  * `verificar_feature(condominio, feature_name)`: protege módulos premium (notificaciones automáticas de morosidad, widgets avanzados).
  * Endpoint `GET /api/suscripcion/actual/`: devuelve el plan vigente, uso actual (`inmuebles_usados / max_inmuebles`), % de ocupación y catálogo de planes disponibles para mostrar en el panel `/(admin)/plan`.
