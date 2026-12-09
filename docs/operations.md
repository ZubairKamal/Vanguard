# Operations runbook — backups, restore, monitoring

## Backups

`scripts/backup.sh` — `pg_dump` custom-format dump, verified, with retention.

```bash
# one-off
DATABASE_URL=postgres://user:pass@host:5432/vanguard_erp ./scripts/backup.sh

# nightly cron (example, 02:15 daily, keep 14 days)
15 2 * * * DATABASE_URL=postgres://... BACKUP_DIR=/var/backups/vanguard BACKUP_RETENTION_DAYS=14 /opt/vanguard/scripts/backup.sh >> /var/log/vanguard-backup.log 2>&1
```

- Output: `$BACKUP_DIR/vanguard_<db>_<UTC-timestamp>.dump` (default `./backups/`, gitignored).
- The script runs `pg_restore --list` on every dump — a corrupt archive fails the job.
- **Ship dumps off-box** (S3/NAS/object storage). A backup on the same disk as the DB is not a backup.
- Demo performed 2026-12-09: dump of `vanguard_erp` (568 KB) restored into a scratch database; row counts matched on all checked tables (`companies`, `users`, `accounts`, `journal_entries`, `customers`, `sales_orders`, `job_cards`, `items`, `notifications`, `whatsapp_messages`, `stock_movements`, `kysely_migration`).

## Restore

`scripts/restore.sh <dump-file>` with `RESTORE_URL` pointing at the target DB.

```bash
# 1. create an empty target
createdb -h db-host -U vanguard vanguard_erp_restore

# 2. restore (exits on first error; ownership/privileges stripped for portability)
RESTORE_URL=postgres://vanguard:***@db-host:5432/vanguard_erp_restore \
  ./scripts/restore.sh /var/backups/vanguard/vanguard_erp_20261209T092218Z.dump

# 3. verify — spot-check counts, then repoint the app
psql "$RESTORE_URL" -c "select count(*) from journal_entries"
```

Restore drill checklist (do quarterly):
1. Restore latest dump into a scratch DB.
2. Compare `count(*)` on `journal_entries`, `accounts`, `customers`, `kysely_migration` against production.
3. Boot the API against the restored DB and hit `/api/health` + one report.
4. Record date + dump file name in this file's log below.

| Date | Dump file | Result |
|------|-----------|--------|
| 2026-12-09 | `vanguard_erp_20261209T092218Z.dump` | OK — counts matched on 12 tables |

## Monitoring

- **Health**: `GET /api/health` (Terminus) — checks PostgreSQL connectivity; returns 503 when down. Docker `HEALTHCHECK` uses it. Point your uptime monitor (UptimeRobot/Prometheus blackbox/cron curl) at it every 30–60 s.
- **Logs**: `nestjs-pino` JSON on stdout — ship `docker logs` / stdout to your log stack. Alert on `level >= 50` (errors) and on repeated `database` health failures.
- **BullMQ schedulers**: API logs `alert scheduler started` / `whatsapp scheduler started` at boot; absence of these lines (with `REDIS_URL` set) means alerts/reminders are silently off — alert on it.
- **Disk**: alert when the DB volume or `BACKUP_DIR` exceeds ~80%; a full disk stops Postgres and backups.
- **Backups**: alert if no new `vanguard_*.dump` appears within 25 h (freshness check: `find $BACKUP_DIR -name 'vanguard_*.dump' -mtime -1 | grep .`).
- **Suggested alerts** (minimum viable): API health down >2 min; Postgres connections >80% of `max_connections`; Redis `PING` failing (alerts queue stalls); backup older than 25 h.
