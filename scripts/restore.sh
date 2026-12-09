#!/usr/bin/env bash
# VanguardERP PostgreSQL restore.
# Usage: RESTORE_URL=postgres://user:pass@host:5432/target_db ./scripts/restore.sh backups/vanguard_x.dump
# The target database must exist and should be empty (or use --clean).
set -euo pipefail

DUMP="${1:?usage: restore.sh <dump-file>}"
: "${RESTORE_URL:?RESTORE_URL is required}"

[ -f "$DUMP" ] || { echo "dump not found: $DUMP" >&2; exit 1; }
pg_restore --list "$DUMP" > /dev/null   # fail fast on corrupt archive

echo "[restore] $DUMP -> ${RESTORE_URL%%\?*}"
# --exit-on-error stops on the first failure; --no-owner/--no-privileges keep
# ownership portable across environments.
pg_restore --dbname="$RESTORE_URL" --exit-on-error --no-owner --no-privileges "$DUMP"
echo "[restore] complete"
