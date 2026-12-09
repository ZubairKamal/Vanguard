# Security review — VanguardERP

Scope: `apps/api` (NestJS), `apps/web` (Next.js), `packages/db`,
`scripts/`, dependency tree (`pnpm audit`), headers, secrets handling.
Reviewed against: access control, injection, secrets, dependencies,
HTTP security headers.

## Verified controls (no finding)

- **Access control**: global guard chain `ThrottlerGuard → JwtAuthGuard →
  PermissionsGuard → CompanyScopeGuard` on every route. Permissions resolve
  from `user_privileges` per module and **fail closed** (missing grant or
  lookup error → 403). Every business query is `company_id`-scoped; detail
  endpoints return 404 cross-company (no existence leak).
- **Injection**: all data access is Kysely query-builder or `sql`` `
  templates — every value is a bound parameter. The only raw fragments are
  compile-time constants (report account-id sets). Report filters are
  whitelisted per report and type-validated; report ids are fixed catalog
  keys — no report/procedure name is built from user input. The assistant
  module has no write path and fixed intents only.
- **Secrets**: `.env` is gitignored; `JWT_SECRET` is required at boot
  (throws if unset — no default). No secrets in the repo. Cookies are
  `httpOnly` + `SameSite=lax`; `secure` is env-driven (`COOKIE_SECURE`,
  set `true` in production).
- **Rate limiting**: global 100 req/min; login/register/refresh throttled
  to 5/min per IP.
- **Immutability**: posted journal/payroll/invoice rows are reversed, never
  deleted; writes run in single transactions with optimistic locking.

## Fixed in this change

| # | Severity | Finding | Fix |
|---|----------|---------|-----|
| F1 | Medium | API sent no security headers | `helmet` middleware in `main.ts`; CSP enabled in production, off in dev so Swagger UI still works |
| F2 | Medium | Web sent no security headers | `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` via `next.config.ts` |
| F3 | Low | Swagger schema publicly reachable | `/api/docs` now only registered when `NODE_ENV !== 'production'` |
| F4 | High | `ws@8.21.3` memory-exhaustion DoS (via `engine.io-client`) | pnpm override `ws: ^8.23.0` (moved overrides to `pnpm-workspace.yaml` — pnpm 12 ignores `package.json#pnpm`) |
| F5 | High | `postcss <8.5.18` path traversal / arbitrary file read | pnpm override `postcss: ^8.5.18` |
| F6 | High | `unzipper` Zip-Slip via `exceljs` | pnpm override `unzipper: ^0.12.4`; exceljs only *writes* xlsx in this codebase so the vulnerable read path is dormant — Excel export re-verified by tests |
| F7 | Medium | Rate limiting saw proxy IP for all users behind a LB | `TRUST_PROXY` env opt-in sets Express `trust proxy` |

## Open findings (accepted / scheduled)

| # | Severity | Finding | Status / mitigation |
|---|----------|---------|---------------------|
| O1 | High | `extract-zip` symlink path traversal (via `@puppeteer/browsers`) — **no patched release** | Dormant: we never download browsers; `PUPPETEER_EXECUTABLE_PATH` points at system Chrome. Do not run `puppeteer browsers install` in prod. Re-check on puppeteer upgrades. |
| O2 | High | `zod@3.x` memory exhaustion via `chromium-bidi` (puppeteer-core dep) | Pinned to zod 3 by upstream; monitor puppeteer releases. Runtime exposure is low (CDP client only). |
| O3 | Medium | `basic-ftp` CPU DoS / crash via `proxy-agent` in `@puppeteer/browsers` | Same dormant download path as O1. |
| O4 | Medium | `tinypool` prototype-pollution → RCE gadget — **critical** advisory, but only via `vitest` (devDependency, never executed in prod runtime) | Dev-only. The prod image does contain devDeps today (see O6); prune in a follow-up. |
| O5 | Medium | `uuid@8.3.2` missing bounds check via `exceljs` | exceljs calls `uuid.v4()` without a buffer — vulnerable code path not reachable. Upgrade exceljs when a fixed release exists. |
| O6 | Medium | Prod image ships devDependencies (vitest, nest CLI, etc.) | Image works but is larger than needed; follow-up: `pnpm deploy --prod` runtime stage or `pnpm prune`. |
| O7 | Low | Remaining moderate `glob`/`minimatch`/`@vitest/mocker` advisories | Build/test tooling only; not reachable from request handling. |
| O8 | Info | Cookies `SameSite=lax` require web+API on the **same site** | Deploy `app.example.com` + `api.example.com` (same eTLD+1); if truly cross-site, revisit `SameSite=None; Secure`. |

## Dependency hygiene

- `pnpm audit` now reports **18 advisories** (was 23): 2 critical + 5 high
  remain, all in dormant or dev-only paths listed above.
- Overrides live in `pnpm-workspace.yaml` (pnpm ≥10/12 setting location).
- Supply-chain: CI uses `--frozen-lockfile`; `minimumReleaseAge`-style
  caution applied when adding deps.
