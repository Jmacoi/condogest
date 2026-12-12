#!/bin/sh
# ==============================================================================
# CondoGest SaaS — Respaldo diario de PostgreSQL con cifrado AES-256 opcional
# y copia off-site a S3 / Cloudflare R2 (si BACKUP_S3_BUCKET está definido).
# ==============================================================================
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
PGHOST="${POSTGRES_HOST:-db}"
PGPORT="${POSTGRES_PORT:-5432}"
PGUSER="${POSTGRES_USER:-condominios}"
PGDATABASE="${POSTGRES_DB:-condominios}"
export PGPASSWORD="${POSTGRES_PASSWORD:-}"

TIMESTAMP="$(date +%Y%m%d_%H%M%S)"
mkdir -p "${BACKUP_DIR}"

RAW_FILE="${BACKUP_DIR}/${PGDATABASE}_${TIMESTAMP}.sql.gz"
FINAL_FILE="${RAW_FILE}"

echo "[$(date -Iseconds)] Iniciando respaldo de ${PGDATABASE}..."
pg_dump -h "${PGHOST}" -p "${PGPORT}" -U "${PGUSER}" -d "${PGDATABASE}" --no-owner --no-acl | gzip -9 > "${RAW_FILE}"
gzip -t "${RAW_FILE}"

if [ -n "${BACKUP_ENCRYPTION_KEY:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -salt -in "${RAW_FILE}" -out "${ENC_FILE}" -pass env:BACKUP_ENCRYPTION_KEY
  rm -f "${RAW_FILE}"
  FINAL_FILE="${ENC_FILE}"
  echo "[$(date -Iseconds)] Respaldo cifrado con AES-256-CBC: ${FINAL_FILE}"
else
  echo "[$(date -Iseconds)] Respaldo generado: ${FINAL_FILE}"
fi

# Copia off-site opcional hacia S3 / Cloudflare R2
if [ -n "${BACKUP_S3_BUCKET:-}" ] && command -v aws >/dev/null 2>&1; then
  S3_ARGS=""
  if [ -n "${AWS_S3_ENDPOINT_URL:-}" ]; then
    S3_ARGS="--endpoint-url ${AWS_S3_ENDPOINT_URL}"
  fi
  S3_DEST="s3://${BACKUP_S3_BUCKET}/backups/$(basename "${FINAL_FILE}")"
  # shellcheck disable=SC2086
  aws s3 cp "${FINAL_FILE}" "${S3_DEST}" ${S3_ARGS}
  echo "[$(date -Iseconds)] Respaldo subido a ${S3_DEST}"
fi

# Limpieza de respaldos antiguos
find "${BACKUP_DIR}" -type f \( -name "*.sql.gz" -o -name "*.sql.gz.enc" \) -mtime +"${RETENTION_DAYS}" -delete
echo "[$(date -Iseconds)] Respaldo completado con éxito."
