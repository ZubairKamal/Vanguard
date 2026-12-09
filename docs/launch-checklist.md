# Launch & rollback checklist — VanguardERP

## Pre-launch

- [ ] `.env.production` filled from `.env.production.example`; `JWT_SECRET` is a fresh `openssl rand -hex 32`; `COOKIE_SECURE=true`; `WEB_ORIGIN`/`NEXT_PUBLIC_API_URL` point at the public domains.
- [ ] `POSTGRES_PASSWORD` strong; DB port bound to localhost or private network only.
- [ ] `TRUST_PROXY=1` set when behind a reverse proxy/LB.
- [ ] `WHATSAPP_PROVIDER` decided (`sandbox` for launch is fine).
- [ ] `docs/security-review.md` open findings O1–O3 acknowledged (dormant puppeteer download path — do not run browser installs in prod).
- [ ] DNS + TLS terminated at the proxy (HTTPS required for `Secure` cookies and `SameSite=lax` same-site rule — see security review O8).
- [ ] `pnpm -r lint && pnpm -r typecheck && pnpm --filter @vanguard/api test` green on the release commit; CI green.
- [ ] Latest `scripts/backup.sh` dump exists and a restore drill was done within the last quarter (`docs/operations.md`).

## Deploy

1. **Backup first**: `DATABASE_URL=... ./scripts/backup.sh` — do not skip.
2. Build images: `docker compose -f docker-compose.prod.yml --env-file .env.production build`
3. Migrate: `docker compose -f docker-compose.prod.yml --env-file .env.production up migrate` (exits when done; safe to re-run — migrations are versioned).
4. Roll out: `docker compose -f docker-compose.prod.yml --env-file .env.production up -d api web`
5. Verify: `curl https://api.example.com/api/health` → `{"status":"ok",...}`; load the web app; log in; open one report PDF; check `docker compose ps` healthchecks green.
6. Smoke the critical paths: login → dashboard → one voucher/journal view → one report export.

## Rollback

**App-only rollback (schema unchanged or backward-compatible):**
1. `git checkout <previous-tag>` on the deploy host; rebuild images (`docker compose ... build api web`); `up -d`.
2. Verify health + smoke test.

**Rollback with DB restore (data-corrupting release):**
1. Stop writers: `docker compose -f docker-compose.prod.yml stop api web`
2. Restore the pre-deploy dump per `docs/operations.md` → Restore (into the live DB or a fresh volume + repoint).
3. Check out the previous app version and start it.
4. Never run `down` migrations automatically — the migrator has no automatic down path; restore from backup instead.

**Quick decision guide:**
- Bad UI/CSS/labels → app rollback only.
- Bad calculation/report → app rollback only (posted data untouched).
- Corrupt/missing rows, failed migration midway → DB restore + previous app version.

## Post-launch

- [ ] First backup cron verified (new dump file appears next day).
- [ ] Uptime monitor on `/api/health` confirmed alerting (test by stopping api once).
- [ ] Log shipping confirmed; error alert fired at least once in a drill.
- [ ] On-call owner + escalation noted in team docs.
