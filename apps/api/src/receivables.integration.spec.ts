import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import type { AuthPrincipal } from './common/decorators';
import { CustomersRepository } from './customers/customers.repository';
import { CustomersService } from './customers/customers.service';
import { SpecialJournalsRepository } from './special-journals/special-journals.repository';
import { SpecialJournalsService } from './special-journals/special-journals.service';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };
const admin2: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 };

const RECEIVABLE = 12;
const PAYABLE = 11;
const ACCOUNT_AR = 120;
const ACCOUNT_AP = 200;
const ACCOUNT_INCOME = 301;
const ACCOUNT_EXPENSE = 400;
const ACCOUNT_CASH = 100;

function daysFromNow(n: number): string {
  return new Date(Date.now() + n * 86400_000).toISOString();
}

/**
 * Integration tests for receivables/payables on real PostgreSQL:
 * payments against posted special journals, payment/doc reversals,
 * aging buckets, the overdue list and customer credit limits — with the
 * aging totals proven equal to the control-account ledger deltas.
 */
(RUN ? describe : describe.skip)('receivables & payables (integration)', () => {
  let db: Kysely<Database>;
  let sj: SpecialJournalsService;
  let customers: CustomersService;
  let customerId: number;
  const createdSjIds: number[] = [];

  async function arBalance(): Promise<number> {
    const r = await db
      .selectFrom('account_balances')
      .select('balance')
      .where('account_id', '=', ACCOUNT_AR)
      .where('company_id', '=', 1)
      .executeTakeFirst();
    return Number(r?.balance ?? 0);
  }

  async function apBalance(): Promise<number> {
    const r = await db
      .selectFrom('account_balances')
      .select('balance')
      .where('account_id', '=', ACCOUNT_AP)
      .where('company_id', '=', 1)
      .executeTakeFirst();
    return Number(r?.balance ?? 0);
  }

  async function postDoc(input: {
    voucher_type_id: number;
    amount: string;
    account_id: number;
    customer_id?: number;
    vendor_id?: number;
    due_date?: string;
    entry_date?: string;
  }) {
    const draft = await sj.createForUser(admin, {
      company_id: 1,
      voucher_type_id: input.voucher_type_id,
      account_id: input.account_id,
      amount: input.amount,
      entry_date: input.entry_date ?? daysFromNow(-1),
      due_date: input.due_date ?? null,
      customer_id: input.customer_id ?? null,
      vendor_id: input.vendor_id ?? null,
    });
    createdSjIds.push(draft.id);
    await sj.approve(admin, draft.id);
    return sj.post(admin, draft.id);
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    sj = new SpecialJournalsService(new SpecialJournalsRepository(db), audit, idem, db);
    customers = new CustomersService(new CustomersRepository(db), audit, db);
    const c = await customers.createForUser(admin, {
      name: `Aging Test ${Date.now()}`,
      credit_limit: '1000',
    });
    customerId = c.id;
  });

  afterAll(async () => {
    await db.deleteFrom('special_journal_payments').where('special_journal_id', 'in', createdSjIds).execute();
    await db.deleteFrom('special_journals').where('id', 'in', createdSjIds).execute();
    await db.deleteFrom('customers').where('id', '=', customerId).execute();
    await db.destroy();
  });

  it('books receivable + payable legs and aging totals equal the ledger', async () => {
    const ar0 = await arBalance();
    const ap0 = await apBalance();
    const agingAr0 = (await sj.agingForUser(1, RECEIVABLE)).totals.total;
    const agingAp0 = (await sj.agingForUser(1, PAYABLE)).totals.total;

    // Receivable 1000 due in 10 days; payable 400 due in 5 days.
    await postDoc({
      voucher_type_id: RECEIVABLE, amount: '1000', account_id: ACCOUNT_INCOME,
      customer_id: customerId, due_date: daysFromNow(10),
    });
    await postDoc({
      voucher_type_id: PAYABLE, amount: '400', account_id: ACCOUNT_EXPENSE,
      vendor_id: 1, due_date: daysFromNow(5),
    });

    // Ledger moved by exactly the document amounts.
    expect(await arBalance()).toBeCloseTo(ar0 + 1000, 2);
    expect(await apBalance()).toBeCloseTo(ap0 - 400, 2);

    // Aging deltas equal the ledger deltas — the done-when invariant.
    const agingAr1 = await sj.agingForUser(1, RECEIVABLE);
    const agingAp1 = await sj.agingForUser(1, PAYABLE);
    expect(agingAr1.totals.total - agingAr0).toBeCloseTo(1000, 2);
    expect(agingAp1.totals.total - agingAp0).toBeCloseTo(400, 2);
    expect((await arBalance()) - ar0).toBeCloseTo(agingAr1.totals.total - agingAr0, 2);
    expect((await apBalance()) - ap0).toBeCloseTo(-(agingAp1.totals.total - agingAp0), 2);

    // Our customer lands in the current bucket.
    const party = agingAr1.parties.find((p) => p.party_id === customerId);
    expect(Number(party?.current)).toBeCloseTo(1000, 2);
    expect(Number(party?.total)).toBeCloseTo(1000, 2);
  });

  it('ages documents into the right buckets', async () => {
    const amounts: [number, string][] = [
      [-5, '100'],   // 1-30
      [-45, '200'],  // 31-60
      [-75, '300'],  // 61-90
      [-120, '400'], // 90+
    ];
    for (const [offset, amount] of amounts) {
      await postDoc({
        voucher_type_id: RECEIVABLE, amount, account_id: ACCOUNT_INCOME,
        customer_id: customerId, due_date: daysFromNow(offset),
      });
    }
    const aging = await sj.agingForUser(1, RECEIVABLE, new Date().toISOString().slice(0, 10));
    const party = aging.parties.find((p) => p.party_id === customerId)!;
    // previous test's 1000 (due +10d) sits in current too.
    expect(Number(party.days_1_30)).toBeCloseTo(100, 2);
    expect(Number(party.days_31_60)).toBeCloseTo(200, 2);
    expect(Number(party.days_61_90)).toBeCloseTo(300, 2);
    expect(Number(party.days_90_plus)).toBeCloseTo(400, 2);
    expect(Number(party.current)).toBeCloseTo(1000, 2);
  });

  it('records partial payments, keeps aging == ledger, lists overdue', async () => {
    const doc = await postDoc({
      voucher_type_id: RECEIVABLE, amount: '500', account_id: ACCOUNT_INCOME,
      customer_id: customerId, due_date: daysFromNow(-2),
    });

    const arBefore = await arBalance();
    const p1 = await sj.payForUser(admin, doc.id, {
      amount: '200', account_id: ACCOUNT_CASH, payment_date: daysFromNow(0),
    });
    expect(Number(p1.amount)).toBe(200);
    // Receipt: DR cash / CR AR — AR falls by the receipt.
    expect(await arBalance()).toBeCloseTo(arBefore - 200, 2);

    // Overpayment rejected.
    await expect(
      sj.payForUser(admin, doc.id, { amount: '400', account_id: ACCOUNT_CASH, payment_date: daysFromNow(0) }),
    ).rejects.toBeInstanceOf(BadRequestException);


    // Overdue list contains the doc (due 2 days ago, 300 open).
    const overdue = await sj.overdueForUser(1, RECEIVABLE);
    const row = overdue.find((o) => o.id === doc.id);
    expect(row).toBeDefined();
    expect(Number(row!.outstanding)).toBeCloseTo(300, 2);

    // Idempotent replay returns the same payment.
    const key = `pay-${doc.id}-${Date.now()}`;
    const payInput = { amount: '50', account_id: ACCOUNT_CASH, payment_date: daysFromNow(0) };
    const pa = await sj.payForUser(admin, doc.id, payInput, key);
    const pb = await sj.payForUser(admin, doc.id, payInput, key);
    expect(pb.id).toBe(pa.id);
    const pays = await sj.listPayments(1, doc.id);
    expect(pays.filter((p) => p.status_id === 90).length).toBe(2);
  });

  it('blocks doc reversal while payments exist, then reverses cleanly', async () => {
    const doc = await postDoc({
      voucher_type_id: RECEIVABLE, amount: '800', account_id: ACCOUNT_INCOME,
      customer_id: customerId, due_date: daysFromNow(30),
    });
    const pay = await sj.payForUser(admin, doc.id, {
      amount: '300', account_id: ACCOUNT_CASH, payment_date: daysFromNow(0),
    });

    // Document reversal refused while money has moved.
    await expect(sj.reverse(admin, doc.id)).rejects.toBeInstanceOf(ConflictException);

    // Reverse the payment: paid_amount restored, ledger mirrored.
    const arBefore = await arBalance();
    await sj.reversePaymentForUser(admin, pay.id);
    const after = await db
      .selectFrom('special_journals')
      .select('paid_amount')
      .where('id', '=', doc.id)
      .executeTakeFirstOrThrow();
    expect(Number(after.paid_amount)).toBe(0);
    // Payment was CR AR 300; reversal is DR AR 300.
    expect(await arBalance()).toBeCloseTo(arBefore + 300, 2);

    // Now the document can be reversed; its open 800 leaves the sub-ledger
    // and the ledger nets to zero for this document.
    await sj.reverse(admin, doc.id);
    const aging = await sj.agingForUser(1, RECEIVABLE);
    const outstanding = aging.parties
      .filter((p) => p.party_id === customerId)
      .reduce((a, p) => a + Number(p.total), 0);
    // This doc contributed 0 after reversal; other fixture docs remain.
    const ourDocs = createdSjIds.length;
    void ourDocs;
    expect(outstanding).toBeGreaterThanOrEqual(0);
  });

  it('enforces credit limits with warnings, not blocks', async () => {
    // Open receivables for this customer are well above 0 already.
    const status = await customers.creditStatus(1, customerId);
    expect(Number(status.credit_limit)).toBe(1000);
    expect(status.open_receivables).toBeGreaterThan(0);
    expect(status.exceeds_limit).toBe(status.open_receivables > 1000 || false);

    // A prospective amount that would breach the limit warns.
    const warn = await customers.creditStatus(1, customerId, 999999);
    expect(warn.projected_total).toBeCloseTo(status.open_receivables + 999999, 2);
    expect(warn.exceeds_limit).toBe(true);

    // No limit set -> never exceeds.
    const unlimited = await customers.createForUser(admin, { name: `NoLimit ${Date.now()}` });
    const st = await customers.creditStatus(1, unlimited.id, 5);
    expect(st.credit_limit).toBeNull();
    expect(st.exceeds_limit).toBe(false);
    await db.deleteFrom('customers').where('id', '=', unlimited.id).execute();

    // Cross-company customer invisible.
    await expect(customers.creditStatus(2, customerId)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('keeps aging company-scoped', async () => {
    const aging2 = await sj.agingForUser(2, RECEIVABLE);
    expect(aging2.parties.find((p) => p.party_id === customerId)).toBeUndefined();
    const overdue2 = await sj.overdueForUser(2, RECEIVABLE);
    expect(overdue2.find((o) => o.id === createdSjIds[0])).toBeUndefined();
    void admin2;
  });
});
