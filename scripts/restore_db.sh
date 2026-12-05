#!/bin/sh
set -eu

if [ "$#" -lt 1 ]; then
  echo "Uso: $0 <archivo_respaldo.sql.gz> [base_destino]" >&2
  exit 1
fi

FILE="$1"
PGHOST="${PGHOST:-db}"
PGPORT="${PGPORT:-5432}"
PGUSER="${PGUSER:-${POSTGRES_USER:-condominios}}"
TARGET_DB="${2:-${PGDATABASE:-${POSTGRES_DB:-condominios}}}"

export PGPASSWORD="${PGPASSWORD:-${POSTGRES_PASSWORD:-}}"

if [ ! -f "$FILE" ]; then
  echo "[restore] Archivo no encontrado: $FILE" >&2
  exit 1
fi

echo "[restore] Verificando integridad de ${FILE}..."
gzip -t "$FILE"

echo "[restore] Restaurando en ${TARGET_DB} (${PGHOST}:${PGPORT})..."
gunzip -c "$FILE" | psql -v ON_ERROR_STOP=1 -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$TARGET_DB" >/dev/null

echo "[restore] Restauración completada con éxito en ${TARGET_DB}."

