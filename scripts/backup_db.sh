#!/bin/sh
set -eu

PGHOST="${PGHOST:-db}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-${POSTGRES_USER:-condominios}}"
PGDATABASE="${PGDATABASE:-${POSTGRES_DB:-condominios}}"
BACKUP_DIR="${BACKUP_DIR:-/backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"

export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date -u +%Y%m%d_%H%M%S)"
DEST="${BACKUP_DIR}/${PGDATABASE}_${STAMP}.sql.gz"
TMP="${DEST}.tmp"

echo "[backup] Iniciando respaldo de ${PGDATABASE} en ${PGHOST}:${PGPORT}..."
pg_dump -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" --no-owner --no-acl | gzip -9 > "$TMP"

gzip -t "$TMP"
mv "$TMP" "$DEST"

find "$BACKUP_DIR" -type f -name "${PGDATABASE}_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete || true

SIZE="$(du -h "$DEST" | cut -f1)"
echo "[backup] Respaldo completado y verificado: ${DEST} (${SIZE})"

