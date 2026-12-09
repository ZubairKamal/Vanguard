# Module template — company-scoped master data

The repeatable pattern for CRUD modules (Accounts, Customers, Vendors, and
future masters like Departments, Items, Employees). Follow it exactly; deviate
only with a documented reason.

## Layers

| Layer | Location | Responsibility |
|---|---|---|
| Table | `packages/db/migrations/0002_legacy_schema.ts` (already ported) | snake_case table, `company_id NOT NULL`, `version`, `created_at`/`updated_at` |
| Types | `packages/db/src/types.ts` | `XTable` + `XRow` + `Database` entry. `numeric` → `string` (node-pg), money never float |
| Permission objects | new migration in `packages/db/migrations/` | `modules` row (if new), `objects` row(s), `user_privileges` grants for seeded admin |
| Repository | `apps/api/src/<name>/<name>.repository.ts` | Kysely only. `listByCompany` (paginated + `q` search), `findById`, `create`, optimistic-locked `update` (`version` in WHERE, `version + 1`, `returningAll`) |
| Service | `apps/api/src/<name>/<name>.service.ts` | validation, company scoping (cross-company → 404), transaction wrapping write + `AuditService.record`, soft discard |
| Controller | `apps/api/src/<name>/<name>.controller.ts` | `@RequirePermissions(module, action)`, `@AuditMeta(objectId, operationId)`, `parsePagination` on list |
| Module | `apps/api/src/<name>/<name>.module.ts` | registers controller + providers; add to `app.module.ts` |
| Tests | `<name>.service.spec.ts` + shared specs | mocked repo/audit (see companies spec); cover CRUD, cross-company deny, audit before/after, version conflict, pagination pass-through |
| Web list | `apps/web/app/(app)/<name>/page.tsx` | `MasterList` + `ColumnDef`s |
| Web form | `apps/web/app/(app)/<name>/[id]/page.tsx` | `id === 'new'` → create, else edit; `MasterForm` + `MasterField[]` |
| Types | `apps/web/src/lib/types.ts` | row + patch interfaces mirroring API snake_case |

Shared pieces: `apps/api/src/common/pagination.ts` (`?page=&pageSize=&q=` →
`Paginated<T>` envelope, max pageSize 200), `apps/web/src/components/master/`
(`MasterList`, `MasterForm`, `statusBadge`, `formatAmount`).

## Endpoint contract

```
GET    /<name>?page=1&pageSize=20&q=   -> Paginated<Row>   (view)
GET    /<name>/:id                     -> Row              (view)
POST   /<name>                         -> Row              (add)
PATCH  /<name>/:id                     -> Row              (edit, optimistic lock)
DELETE /<name>/:id                     -> Row              (delete -> soft discard)
```

- List always company-scoped, ordered by `id`, `q` = case-insensitive
  `ilike` across the entity's searchable text columns.
- `balance` and other system-maintained columns are **never** writable via the
  API — they move only through voucher/journal postings.
- `DELETE` sets `status_id = 40` (Discarded) and is idempotent; restore via
  `PATCH { status_id: 10 }`. Master rows are referenced by transactional
  tables, so hard deletes are forbidden.

## Permissions & audit

- `@RequirePermissions(moduleName, 'view'|'add'|'edit'|'delete')` — module
  granularity: any `objects` row in the module carrying the operation code
  grants it (see `PermissionService`). Fail closed.
- Object ids live in `objects` (audit FK + privilege join). Register them in a
  migration with `on conflict do nothing`, and grant the seeded admin
  (`user_id 10, company_id 1`) every `operation_codes` row — copy the
  `user_privileges` insert from `0006_auth.ts` / `0007_module_masters.ts`.
- `operations.id`: 1 View, 2 Add, 3 Edit, 4 Delete, 5 Discard. Entity audit
  uses the *semantic* op (DELETE route → `@AuditMeta(obj, 5)` Discard);
  `AuditInterceptor` adds the envelope row automatically.
- Every write runs in `db.transaction()`: read-before → write →
  `audit.record({before, after}, trx)` — audit and entity commit together.

## Validation rules

- `name` required, trimmed, ≤ 200 chars → 400 otherwise.
- Optional text fields: string max length or `null` to clear.
- Integer fields (`term_days`, `parent_type`): range-checked.
- Money/rate fields: **decimal strings** (`"1250.00"`, ≤ 4dp) — never JSON
  numbers, never float math.
- Duplicate natural keys (e.g. account `id` code) → 409.

## Web conventions

- `MasterList` owns search debounce, `?page/&pageSize/&q=`, table, and
  Prev/Next footer — pages only supply `columns`.
- `MasterForm` owns RHF+Zod (all-string form values), per-type submit
  conversion, POST/PATCH, toast + invalidate + redirect. Pages only supply
  `MasterField[]` — `createOnly`/`editOnly`/`omitEmpty`/`nullable`/`numeric`.
- `[id]` page treats `'new'` as create mode — no separate `/new` route.
- Sidebar entries get `href` in `apps/web/src/lib/ofhms.ts` `SIDEBAR_MENUS`.

## Checklist for a new module

1. Migration: objects (+ module if new) + admin grants; `down()` removes them.
2. `types.ts` entries; rebuild `@vanguard/db`.
3. Four API files + spec; register in `app.module.ts`.
4. Service spec covering: pagination pass-through, cross-company 404 on
   read/write/discard, validation 400s, create audit (op 2), update audit
   before/after + version conflict 409, discard audit (op 5).
5. Web `types.ts`, list page, `[id]` form page, sidebar `href`.
6. `pnpm -r lint`, `pnpm -r typecheck`, `pnpm --filter @vanguard/api test`,
   `pnpm --filter @vanguard/web test`.
