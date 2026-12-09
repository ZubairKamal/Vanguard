import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import { AccountsRepository } from './accounts/accounts.repository';
import { LedgerRepository } from './ledger/ledger.repository';
import { LedgerService } from './ledger/ledger.service';
import { VouchersRepository } from './vouchers/vouchers.repository';
import { VouchersService } from './vouchers/vouchers.service';
import { JournalEntriesRepository } from './journal-entries/journal-entries.repository';
import { JournalEntriesService } from './journal-entries/journal-entries.service';
import { SpecialJournalsRepository } from './special-journals/special-journals.repository';
import { SpecialJournalsService } from './special-journals/special-journals.service';
import type { AuthPrincipal } from './common/decorators';
import { BadRequestException, ConflictException } from '@nestjs/common';

// Load DATABASE_URL from the repo-root .env when not already in the environment.
try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = {
  id: 10,
  username: 'admin',
  name: 'Admin',
  companyId: 1,
  userTypeId: 1,
};

/**
 * Integration tests against the real PostgreSQL functions/triggers.
 * Covers the accounting done-when cases: unbalanced entry, closed period,
 * double submit, concurrent edit and reversal — plus the journal and
 * special-journal happy paths.
 */
(RUN ? describe : describe.skip)('accounting core (integration)', () => {
  let db: Kysely<Database>;
  let vouchers: VouchersService;
  let journals: JournalEntriesService;
  let specialJournals: SpecialJournalsService;
  let ledger: LedgerService;

  let acctA = 0;
  let acctB = 0;
  let voucherTypeId = 0;

  const baseVoucher = (over: Record<string, unknown> = {}) => ({
    company_id: 1,
    voucher_type_id: voucherTypeId,
    voucher_date: '2026-06-15',
    account_id: acctA,
    amount: '250.0000',
    title: 'integration test voucher',
    ...over,
  });

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    vouchers = new VouchersService(new VouchersRepository(db), audit, idem, db);
    journals = new JournalEntriesService(new JournalEntriesRepository(db), audit, idem, db);
    specialJournals = new SpecialJournalsService(
      new SpecialJournalsRepository(db),
      audit,
      idem,
      db,
    );
    ledger = new LedgerService(new LedgerRepository(db), new AccountsRepository(db), audit, db);

    // Non-control accounts so voucher legs don't net to zero on the
    // cash/bank accounts that voucher_post resolves by name.
    const accts = await db
      .selectFrom('accounts')
      .select('id')
      .where('company_id', '=', 1)
      .where('status_id', '=', 10)
      .where('name', 'not ilike', '%cash%')
      .where('name', 'not ilike', '%bank%')
      .where('name', 'not ilike', '%receivable%')
      .where('name', 'not ilike', '%payable%')
      .orderBy('id')
      .limit(2)
      .execute();
    acctA = accts[0]!.id;
    acctB = accts[1]!.id;
    const vt = await db
      .selectFrom('voucher_types')
      .select('id')
      .where('company_id', '=', 1)
      .orderBy('id')
      .executeTakeFirstOrThrow();
    voucherTypeId = vt.id;
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('rejects an unbalanced journal entry (service + database)', async () => {
    const input = {
      company_id: 1,
      entry_date: '2026-06-15',
      legs: [
        { account_id: acctA, amount: '100.00', direction: 'debit' as const },
        { account_id: acctB, amount: '40.00', direction: 'credit' as const },
      ],
    };
    await expect(journals.createForUser(admin, input)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    // DB-level proof: bypass the service and call the function directly.
    await expect(
      sql`select * from journal_document_create(
        1, '2026-06-15'::timestamptz, 'unbalanced', 'test', null,
        ${JSON.stringify(input.legs)}::jsonb, 10, null, null
      )`.execute(db),
    ).rejects.toThrow(/unbalanced_journal/);
  });

  it('rejects writes into a closed accounting period', async () => {
    await ledger.closePeriod(admin, 2099, 1);
    try {
      await expect(
        vouchers.createForUser(admin, baseVoucher({ voucher_date: '2099-01-15' })),
      ).rejects.toBeInstanceOf(ConflictException);
      await expect(
        journals.createForUser(admin, {
          company_id: 1,
          entry_date: '2099-01-15',
          legs: [
            { account_id: acctA, amount: '10', direction: 'debit' },
            { account_id: acctB, amount: '10', direction: 'credit' },
          ],
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    } finally {
      await sql`delete from accounting_periods where company_id = 1 and year = 2099 and month = 1`.execute(db);
    }
  });

  it('returns the same entity on double submit (idempotency key)', async () => {
    const key = `test-voucher-${Date.now()}`;
    const first = await vouchers.createForUser(admin, baseVoucher(), key);
    const second = await vouchers.createForUser(admin, baseVoucher(), key);
    expect(second.id).toBe(first.id);

    // Concurrent double submit: unique (company_id, key) picks one winner.
    const key2 = `test-voucher-par-${Date.now()}`;
    const [a, b] = await Promise.all([
      vouchers.createForUser(admin, baseVoucher({ title: 'parallel A' }), key2),
      vouchers.createForUser(admin, baseVoucher({ title: 'parallel B' }), key2),
    ]);
    expect(a.id).toBe(b.id);

    const keys = await db
      .selectFrom('idempotency_keys')
      .select('key')
      .where('company_id', '=', 1)
      .where('key', 'in', [key, key2])
      .execute();
    expect(keys).toHaveLength(2);
  });

  it('rejects a concurrent edit via optimistic locking', async () => {
    const v = await vouchers.createForUser(admin, baseVoucher({ title: 'concurrent edit' }));

    // Stale version at the repository level always loses.
    const repo = new VouchersRepository(db);
    expect(await repo.updateDraft(v.id, { title: 'stale' }, v.version - 1)).toBeUndefined();

    // Two simultaneous edits: exactly one may win.
    const results = await Promise.allSettled([
      vouchers.updateForUser(admin, v.id, { title: 'editor A' }),
      vouchers.updateForUser(admin, v.id, { title: 'editor B' }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toBeInstanceOf(ConflictException);
  });

  it('runs the full voucher lifecycle and reversal nets to zero', async () => {
    const before = await ledger.accountLedger(1, acctA, null, null);
    const priorBalance = Number(before.at(-1)?.running_balance ?? 0);

    const v = await vouchers.createForUser(admin, baseVoucher({ amount: '300.00' }));
    expect(v.status_id).toBe(10);
    await vouchers.approve(admin, v.id);
    const posted = await vouchers.post(admin, v.id);
    expect(posted.status_id).toBe(90);

    const mid = await ledger.accountLedger(1, acctA, null, null);
    expect(Number(mid.at(-1)?.running_balance)).not.toBe(priorBalance);

    // voucher_reverse returns the new mirror voucher (posted); the
    // original transitions to Reversed.
    const mirror = await vouchers.reverse(admin, v.id);
    expect(mirror.status_id).toBe(90);
    expect(mirror.number).toBe(`REV-${v.number}`);
    const orig = await vouchers.getForUser(1, v.id);
    expect(orig.status_id).toBe(70);

    // Reversal nets the ledger back to the prior balance.
    const after = await ledger.accountLedger(1, acctA, null, null);
    expect(Number(after.at(-1)?.running_balance)).toBeCloseTo(priorBalance, 4);

    // Invalid transitions are rejected.
    await expect(vouchers.approve(admin, v.id)).rejects.toBeInstanceOf(ConflictException);
    await expect(vouchers.post(admin, v.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('creates, approves, posts and reverses a balanced journal document', async () => {
    const legs = await journals.createForUser(admin, {
      company_id: 1,
      entry_date: '2026-06-15',
      title: 'integration journal',
      legs: [
        { account_id: acctA, amount: '75.50', direction: 'debit' },
        { account_id: acctB, amount: '75.50', direction: 'credit' },
      ],
    });
    expect(legs).toHaveLength(2);
    expect(legs[0]!.status_id).toBe(10);

    const approved = await journals.approve(admin, legs[0]!.id);
    expect(approved.every((l) => l.status_id === 20)).toBe(true);

    const posted = await journals.post(admin, legs[0]!.id);
    expect(posted.every((l) => l.status_id === 90)).toBe(true);

    const reversed = await journals.reverse(admin, legs[0]!.id);
    // Original pair -> Reversed; the function returns the new reversal legs.
    const orig = await journals.getForUser(1, legs[0]!.id);
    expect(orig.every((l) => l.status_id === 70)).toBe(true);
    expect(reversed.length).toBeGreaterThan(0);
  });

  it('runs the special journal payable lifecycle', async () => {
    const sj = await specialJournals.createForUser(admin, {
      company_id: 1,
      voucher_type_id: 11,
      amount: '500.00',
      entry_date: '2026-06-15',
      account_id: acctA,
      description: 'integration payable',
    });
    expect(sj.status_id).toBe(10);
    await specialJournals.approve(admin, sj.id);
    const posted = await specialJournals.post(admin, sj.id);
    expect(posted.status_id).toBe(90);
    const reversed = await specialJournals.reverse(admin, sj.id);
    expect(reversed.status_id).toBe(70);
  });

  it('produces a balanced trial balance', async () => {
    const tb = await ledger.trialBalance(1, '2026-06-01', '2026-07-01');
    const totalDr = tb.reduce((s, r) => s + Number(r.debit), 0);
    const totalCr = tb.reduce((s, r) => s + Number(r.credit), 0);
    expect(totalDr).toBeCloseTo(totalCr, 2);
  });
});
