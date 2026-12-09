#!/usr/bin/env bash
# VanguardERP PostgreSQL backup.
# Usage: DATABASE_URL=postgres://user:pass@host:5432/db ./scripts/backup.sh
# Env: BACKUP_DIR (default ./backups), BACKUP_RETENTION_DAYS (default 14)
set -euo pipefail

: "${DATABASE_URL:?DATABASE_URL is required}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DB_NAME="$(basename "${DATABASE_URL%%\?*}" | sed 's#.*/##')"
BASE="${DB_NAME#vanguard_}"
OUT="${BACKUP_DIR}/vanguard_${BASE}_${STAMP}.dump"

mkdir -p "$BACKUP_DIR"
echo "[backup] dumping $DB_NAME -> $OUT"
pg_dump "$DATABASE_URL" --format=custom --compress=6 --file="$OUT"

# Verify the archive is readable before keeping it.
pg_restore --list "$OUT" > /dev/null
echo "[backup] verified archive ($(du -h "$OUT" | cut -f1))"

# Retention: delete dumps older than RETENTION_DAYS.
find "$BACKUP_DIR" -name 'vanguard_*.dump' -mtime "+${RETENTION_DAYS}" -delete
echo "[backup] done; retention ${RETENTION_DAYS}d"
