# Accounting core — API & workflow

Documents follow **Draft(10) → Approved(20) → Posted(90) → Reversed(70)**;
Discard(40) is available for drafts only. All writes run inside one DB
transaction and are audited (`user_logs`) with before/after state.

## Endpoints

| Resource | Routes |
|---|---|
| Vouchers (`/vouchers`) | `GET` list (`?page&pageSize&q&status_id`), `GET /:id`, `POST` (Idempotency-Key), `PATCH /:id` (draft only), `POST /:id/approve|post|reverse|discard` |
| Journal entries (`/journal-entries`) | same shape; `GET /:id` returns all legs of the pair; `POST` body `{entry_date,title,description,month,legs:[{account_id,amount,direction,department_id?,vendor_id?,employee_type_id?}]}` |
| Special journals (`/special-journals`) | same shape; `voucher_type_id` 11=payable, 12=receivable |
| Ledger (`/ledger`) | `GET /trial-balance?from&to`, `GET /accounts/:accountId?from&to`, `GET /balances`, `GET /periods`, `POST /periods/close {year,month}` |

Permissions: module `Accounts` — view/add/edit/discard/approve/reverse.
`post` reuses the `approve` grant (posting is the final approval step).

## Guarantees (enforced in PostgreSQL, migration 0010)

- **debit = credit**: `journal_document_create` validates legs and a deferred
  constraint trigger re-checks every `pair_number` at commit.
- **Period closing**: `assert_period_open` rejects any write dated inside a
  closed `accounting_periods` row (VGR04 → HTTP 409).
- **Idempotency**: `Idempotency-Key` header or `idempotency_key` body field;
  `idempotency_keys (company_id, key)` unique — replays return the original
  entity, concurrent duplicates resolve to the winner.
- **Optimistic locking**: `version` column; draft edits are
  `WHERE version = expected` — stale writes return 409.
- **Immutability**: posted documents are never edited/deleted — only reversed
  (mirror document + swapped legs, original → status 70).

## PL/pgSQL functions

See `docs/db/procedures.md` — `voucher_*`, `journal_*`, `special_journal_*`,
`journal_document_create`, `apply_leg_to_balance`, `assert_period_open`,
`accounting_period_close`, `trial_balance`, `account_ledger`.
