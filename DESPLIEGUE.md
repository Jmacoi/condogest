# Guía de Despliegue a Producción (Go-Live) — CondoGest SaaS

## 1. Requisitos Previos
- Servidor VPS (Ubuntu 24.04, mínimo 2 vCPU / 4 GB RAM) con Docker y Docker Compose v2, **o** cuenta en Render usando `render.yaml`.
- Dominio propio apuntando los registros DNS `A`:
  - `tudominio.com` -> IP del VPS (Frontend Next.js)
  - `api.tudominio.com` -> IP del VPS (API Django + Gunicorn)
- Cuenta de correo transaccional en **Resend** (`RESEND_API_KEY`) o **SendGrid** (`SENDGRID_API_KEY`) con dominio verificado.

---

## 2. Despliegue en VPS con Docker + Traefik (SSL Automático)

1. Copiar la plantilla de entorno de producción y completar credenciales reales:
   ```bash
   cp .env.prod.example .env.prod
   ```
   Asegúrate de establecer:
   - `DEBUG=False`
   - `SECRET_KEY` aleatoria (>64 caracteres)
   - `POSTGRES_PASSWORD` segura
   - `DOMAIN` y `ACME_EMAIL`
   - `EMAIL_PROVIDER=resend` (o `sendgrid`) y su API key.

2. Construir y levantar el stack completo con SSL Let's Encrypt:
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```

3. Verificar estado saludable y salud de API:
   ```bash
   docker compose -f docker-compose.prod.yml ps
   curl -I https://api.tudominio.com/api/health/
   ```

4. Crear el primer superusuario administrativo:
   ```bash
   docker compose -f docker-compose.prod.yml exec backend python manage.py createsuperuser
   ```

---

## 3. Despliegue en Render (`render.yaml`)

1. Subir el repositorio a GitHub.
2. En Render: **New + -> Blueprint** y seleccionar el archivo `proyecto-condominios/render.yaml`.
3. Completar en el dashboard de Render las variables marcadas `sync: false`:
   - `RESEND_API_KEY`, `DEFAULT_FROM_EMAIL`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS` y `NEXT_PUBLIC_API_URL`.

---

## 3B. Despliegue Gratuito en Koyeb + Supabase + Upstash + Vercel

Arquitectura recomendada sin costo mensual ni expiración de base de datos:
- **Backend API (Django):** Koyeb (Free Tier, 512 MB RAM, despliegue desde `backend/Dockerfile`).
- **PostgreSQL:** Supabase existente (conectar vía **Session Pooler IPv4**, puerto `5432`).
- **Redis (caché / Celery opcional):** Upstash Redis (plan gratuito `rediss://...`).
- **Frontend (Next.js):** Vercel (`https://condogest-two.vercel.app`).

1. **Crear servicio en Koyeb (`Create Web Service` -> `GitHub`):**
   - **Repository:** `Jmacoi/condogest`
   - **Branch:** `main`
   - **Builder:** `Dockerfile`
   - **Dockerfile location:** `backend/Dockerfile`
   - **Docker build context:** `backend`
   - **Port:** `8000` (HTTP)
   - **Health check:** HTTP `/api/health/` en el puerto `8000`

2. **Variables de entorno en Koyeb:**

   | Variable | Valor recomendado |
   | --- | --- |
   | `DEBUG` | `False` |
   | `SECRET_KEY` | Cadena aleatoria segura (>50 caracteres) |
   | `ALLOWED_HOSTS` | `.koyeb.app` (además `settings.py` registra `KOYEB_PUBLIC_DOMAIN` automáticamente) |
   | `DATABASE_URL` | URI **Session Pooler (IPv4)** de Supabase (`postgresql://postgres.<ref>:<pass>@aws-0-us-east-1.pooler.supabase.com:5432/postgres`; si usas Transaction Pooler puerto `6543`, añade `DB_CONN_MAX_AGE=0`) |
   | `POSTGRES_SSLMODE` | `require` |
   | `FRONTEND_URL` | `https://condogest-two.vercel.app` |
   | `CORS_ALLOWED_ORIGINS` | `https://condogest-two.vercel.app` |
   | `CSRF_TRUSTED_ORIGINS` | `https://condogest-two.vercel.app` |
   | `REDIS_URL` | *(Opcional)* URI TLS de Upstash (`rediss://default:<pass>@<host>.upstash.io:6379`). Si se omite, usa `LocMemCache` sin romper `/api/health/`. |
   | `EMAIL_PROVIDER` | `resend` (o `console` mientras pruebas) |
   | `RESEND_API_KEY` | *(Si usas Resend)* Tu API key |

3. **Conectar el Frontend en Vercel:**
   - En Vercel -> **Project Settings -> Environment Variables**, actualizar `NEXT_PUBLIC_API_URL` a `https://<tu-app>.koyeb.app/api`.
   - Crear un redespliegue de producción en Vercel para aplicar la nueva URL y verificar `https://<tu-app>.koyeb.app/api/health/`.

---

## 4. Respaldos Automáticos y Restauración de PostgreSQL

- El servicio `db-backup` en `docker-compose.prod.yml` ejecuta `scripts/backup_db.sh` todos los días a las **02:00 AM** guardando archivos `.sql.gz` verificados con `gzip -t` y retención de 14 días (`BACKUP_RETENTION_DAYS`).
- **Ejecutar un respaldo manual inmediato:**
  ```bash
  docker compose -f docker-compose.prod.yml exec db-backup /bin/sh /scripts/backup_db.sh
  ```
- **Listar respaldos disponibles:**
  ```bash
  docker compose -f docker-compose.prod.yml exec db-backup ls -lh /backups
  ```
- **Restaurar un respaldo en una base de datos:**
  ```bash
  docker compose -f docker-compose.prod.yml exec db-backup /bin/sh /scripts/restore_db.sh /backups/condominios_YYYYMMDD_HHMMSS.sql.gz condominios
  ```

---

## 5. Checklist de Auditoría de Seguridad Pre-Go-Live
- `DEBUG=False` en producción (desactiva Browsable API, exige staff en `/api/schema/` y `/api/docs/`).
- `SECURE_SSL_REDIRECT=True`, `SECURE_HSTS_SECONDS=31536000`, `SESSION_COOKIE_SECURE=True`, `CSRF_COOKIE_SECURE=True`.
- Rate-limiting activo en `/api/auth/login/` (`5/min`), `/api/auth/registro/` (`5/min`) y `/api/auth/refresh/` (`20/min`).
- Celery Worker + Beat activos ejecutando `actualizar_tasas_bcv` (cada hora 8–18h `America/Caracas`), `notificar_morosos_diario` (09:00 AM) y envío asíncrono de notificaciones tras `transaction.on_commit`.

---

## 6. Almacenamiento Persistente en S3 / Cloudflare R2 (Fase 10)

Para evitar que comprobantes de pago y facturas de gastos se pierdan al reiniciar contenedores (como en Render Free), activa `STORAGE_BACKEND=s3`:

```env
STORAGE_BACKEND=s3
AWS_ACCESS_KEY_ID=tu_access_key
AWS_SECRET_ACCESS_KEY=tu_secret_key
AWS_STORAGE_BUCKET_NAME=condogest-media
AWS_S3_REGION_NAME=auto
AWS_S3_ENDPOINT_URL=https://<ACCOUNT_ID>.r2.cloudflarestorage.com
AWS_QUERYSTRING_AUTH=True
```

- Con **Cloudflare R2** dispones de 10 GB gratuitos al mes sin costos de transferencia.
- Para respaldos automáticos off-site de PostgreSQL, define también `BACKUP_S3_BUCKET=condogest-backups` y `BACKUP_ENCRYPTION_KEY=<clave_fuerte>` en el contenedor `db-backup`.

---

## 7. Migración desde Render/Vercel hacia Servidor Propio (VPS Ubuntu 24.04)

1. **Aprovisionar VPS virgen** (firewall UFW, Fail2Ban, Swap 2 GB, Docker + Compose y rotación de logs):
   ```bash
   sudo sh scripts/setup_server.sh
   ```
2. **Clonar el repositorio y configurar variables de producción:**
   ```bash
   cd /opt/condogest
   git clone https://github.com/Jmacoi/condogest.git .
   cp .env.prod.example .env.prod
   nano .env.prod
   ```
3. **Exportar base de datos desde Supabase** (si vienes de Render + Supabase) y restaurarla en el PostgreSQL del VPS:
   ```bash
   pg_dump "$SUPABASE_DATABASE_URL" --no-owner --no-acl | gzip -9 > migracion.sql.gz
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d db
   gunzip -c migracion.sql.gz | docker compose -f docker-compose.prod.yml exec -T db psql -U condominios -d condominios
   ```
4. **Levantar stack completo** (con Traefik SSL automático):
   ```bash
   docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
   ```
5. **Alternativa con Nginx + Certbot SSL (en lugar de Traefik):**
   - Copia `deploy/nginx/condogest.conf` a `/etc/nginx/sites-available/condogest.conf`, reemplaza `tudominio.com` / `api.tudominio.com`, enlázalo en `sites-enabled`, valida con `sudo nginx -t` y emite certificados con `sudo certbot --nginx`.
6. **Cambiar DNS:** apunta los registros `A` de `tudominio.com` y `api.tudominio.com` a la IP pública del VPS y verifica `https://api.tudominio.com/api/health/`.

