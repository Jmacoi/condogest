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
- Rate-limiting activo en `/api/auth/login/` (`5/min` por defecto) y `/api/auth/refresh/` (`20/min`).
- Celery Worker + Beat activos ejecutando diariamente `actualizar_tasas_bcv` (08:00 AM `America/Caracas`) y envío asíncrono de notificaciones tras `transaction.on_commit`.

