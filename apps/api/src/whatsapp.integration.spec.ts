import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import type { ConfigService } from '@nestjs/config';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import type { AuthPrincipal } from './common/decorators';
import { CustomersRepository } from './customers/customers.repository';
import { CustomersService } from './customers/customers.service';
import { SpecialJournalsRepository } from './special-journals/special-journals.repository';
import { SpecialJournalsService } from './special-journals/special-journals.service';
import { WhatsAppService, renderTemplate } from './whatsapp/whatsapp.service';
import type { WhatsAppOutbound, WhatsAppProvider, WhatsAppSendResult } from './whatsapp/whatsapp.provider';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };

const RECEIVABLE = 12;
const ACCOUNT_INCOME = 301;

function daysFromNow(n: number): string {
  return new Date(Date.now() + n * 86400_000).toISOString();
}

/** Counting provider whose failure count is scriptable. */
class FakeProvider implements WhatsAppProvider {
  readonly name = 'fake';
  sent: WhatsAppOutbound[] = [];
  failNext = 0;
  async send(message: WhatsAppOutbound): Promise<WhatsAppSendResult> {
    if (this.failNext > 0) {
      this.failNext -= 1;
      throw new Error('provider boom');
    }
    this.sent.push(message);
    return { providerMessageId: `fake-${this.sent.length}` };
  }
}

const config = { get: () => undefined } as unknown as ConfigService;

/**
 * WhatsApp reminders on real PostgreSQL: opt-in enforcement, dedupe
 * (never sent twice), retry, template rendering and company isolation.
 */
(RUN ? describe : describe.skip)('whatsapp reminders (integration)', () => {
  let db: Kysely<Database>;
  let wa: WhatsAppService;
  let customers: CustomersService;
  let sj: SpecialJournalsService;
  const provider = new FakeProvider();

  let optedInCustomerId: number;
  let optedOutCustomerId: number;
  const sjIds: number[] = [];
  let quotationId: number;
  let orderId: number;

  async function postReceivable(customerId: number, amount: string, dueInDays: number) {
    const draft = await sj.createForUser(admin, {
      company_id: 1,
      voucher_type_id: RECEIVABLE,
      account_id: ACCOUNT_INCOME,
      amount,
      entry_date: daysFromNow(-1),
      due_date: daysFromNow(dueInDays),
      customer_id: customerId,
    });
    sjIds.push(draft.id);
    await sj.approve(admin, draft.id);
    return sj.post(admin, draft.id);
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    sj = new SpecialJournalsService(new SpecialJournalsRepository(db), audit, idem, db);
    customers = new CustomersService(new CustomersRepository(db), audit, db);
    wa = new WhatsAppService(config, db, provider);

    const optedIn = await customers.createForUser(admin, { name: `WA OptIn ${Date.now()}` });
    optedInCustomerId = optedIn.id;
    await wa.setOptIn(1, optedInCustomerId, { opt_in: true, phone: '+15550001111' });
    const optedOut = await customers.createForUser(admin, { name: `WA OptOut ${Date.now()}` });
    optedOutCustomerId = optedOut.id;

    // Posted receivable due within the reminder window for the opted-in customer.
    await postReceivable(optedInCustomerId, '750.00', 1);
    // Same for the opted-out customer — must never produce a message.
    await postReceivable(optedOutCustomerId, '300.00', 1);

    // Sales order delivering within the window.
    quotationId = Number(
      (
        await db
          .insertInto('quotations')
          .values({ customer_id: optedInCustomerId, company_id: 1, status_id: 10 })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id,
    );
    orderId = Number(
      (
        await db
          .insertInto('sales_orders')
          .values({
            customer_id: optedInCustomerId,
            quotation_id: quotationId,
            company_id: 1,
            number: `WA-SO-${Date.now()}`,
            delivery_date: new Date(Date.now() + 86400_000),
            status_id: 10,
          })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id,
    );
  }, 60_000);

  afterAll(async () => {
    await db.deleteFrom('whatsapp_messages').where('customer_id', 'in', [optedInCustomerId, optedOutCustomerId]).execute();
    await db.deleteFrom('sales_orders').where('id', '=', orderId).execute();
    await db.deleteFrom('quotations').where('id', '=', quotationId).execute();
    await db.deleteFrom('special_journal_payments').where('special_journal_id', 'in', sjIds).execute();
    await db.deleteFrom('special_journals').where('id', 'in', sjIds).execute();
    await db.deleteFrom('customers').where('id', 'in', [optedInCustomerId, optedOutCustomerId]).execute();
    await db.destroy();
  });

  it('renders templates with whitelisted placeholders only', () => {
    expect(renderTemplate('Hi {{customer_name}}, pay {{amount}} for {{document}} {{unknown}}!', {
      customer_name: 'A',
      amount: '1.00',
      document: 'INV-1',
    })).toBe('Hi A, pay 1.00 for INV-1 !');
  });

  it('queues only opted-in customers and never duplicates', async () => {
    const first = await wa.scanAndQueue();
    const paymentMsgs = first.filter((m) => m.kind === 'payment_reminder');
    const deliveryMsgs = first.filter((m) => m.kind === 'delivery_reminder');
    expect(paymentMsgs).toHaveLength(1);
    expect(paymentMsgs[0]!.customer_id).toBe(optedInCustomerId);
    expect(deliveryMsgs).toHaveLength(1);
    expect(first.every((m) => m.customer_id !== optedOutCustomerId)).toBe(true);
    expect(first.every((m) => m.status === 'queued')).toBe(true);

    // Second scan: dedupe — nothing new is queued.
    const second = await wa.scanAndQueue();
    expect(second).toHaveLength(0);
    const count = await db
      .selectFrom('whatsapp_messages')
      .select((eb) => eb.fn.countAll<number>().as('c'))
      .where('customer_id', '=', optedInCustomerId)
      .executeTakeFirstOrThrow();
    expect(Number(count.c)).toBe(2);
  });

  it('sends each message exactly once', async () => {
    const msgs = await db
      .selectFrom('whatsapp_messages')
      .selectAll()
      .where('customer_id', '=', optedInCustomerId)
      .where('status', '=', 'queued')
      .execute();
    expect(msgs).toHaveLength(2);
    for (const m of msgs) await wa.deliver(m.id);
    // Re-delivering must be a no-op.
    for (const m of msgs) await wa.deliver(m.id);
    expect(provider.sent).toHaveLength(2);
    expect(provider.sent.every((m) => m.to === '+15550001111')).toBe(true);
    expect(provider.sent.some((m) => m.body.includes('750.00'))).toBe(true);
    expect(provider.sent.some((m) => m.body.includes('WA-SO-'))).toBe(true);
    const rows = await db
      .selectFrom('whatsapp_messages')
      .selectAll()
      .where('id', 'in', msgs.map((m) => m.id))
      .execute();
    expect(rows.every((r) => r.status === 'sent' && r.sent_at !== null)).toBe(true);
  });

  it('retries failures and marks exhausted sends failed', async () => {
    // New receivable -> new dedupe key -> new message.
    const doc = await postReceivable(optedInCustomerId, '100.00', 0);
    const queued = await wa.scanAndQueue();
    const msg = queued.find((m) => m.entity_id === doc.id);
    expect(msg).toBeDefined();

    provider.failNext = 10;
    await wa.deliver(msg!.id); // attempt 1 fails -> requeued
    let row = await db.selectFrom('whatsapp_messages').selectAll().where('id', '=', msg!.id).executeTakeFirstOrThrow();
    expect(row.status).toBe('queued');
    expect(row.attempts).toBe(1);
    await wa.deliver(msg!.id); // attempt 2 fails -> requeued
    await wa.deliver(msg!.id); // attempt 3 fails -> failed
    row = await db.selectFrom('whatsapp_messages').selectAll().where('id', '=', msg!.id).executeTakeFirstOrThrow();
    expect(row.status).toBe('failed');
    expect(row.attempts).toBe(3);
    expect(provider.sent.filter((m) => m.body.includes('100.00'))).toHaveLength(0);

    provider.failNext = 0;
    const retried = await wa.retryMessage(1, msg!.id);
    expect(retried.status).toBe('queued');
    // No Redis in tests: retryMessage delivers inline -> sent.
    row = await db.selectFrom('whatsapp_messages').selectAll().where('id', '=', msg!.id).executeTakeFirstOrThrow();
    expect(row.status).toBe('sent');
  });

  it('skips delivery when opt-in is revoked after queueing', async () => {
    const doc = await postReceivable(optedInCustomerId, '55.00', 0);
    const queued = await wa.scanAndQueue();
    const msg = queued.find((m) => m.entity_id === doc.id);
    expect(msg).toBeDefined();
    await wa.setOptIn(1, optedInCustomerId, { opt_in: false });
    await wa.deliver(msg!.id);
    const row = await db.selectFrom('whatsapp_messages').selectAll().where('id', '=', msg!.id).executeTakeFirstOrThrow();
    expect(row.status).toBe('skipped');
    expect(provider.sent.some((m) => m.body.includes('55.00'))).toBe(false);
    await wa.setOptIn(1, optedInCustomerId, { opt_in: true });
  });

  it('scopes templates, opt-ins and the log to the company', async () => {
    const t2 = await db
      .selectFrom('whatsapp_templates')
      .selectAll()
      .where('company_id', '=', 2)
      .execute();
    expect(t2.length).toBeGreaterThan(0);
    const list = await wa.listMessages(2, { page: 1, pageSize: 50, offset: 0 });
    expect(list.data.every((m) => m.company_id === 2)).toBe(true);
    await expect(wa.setOptIn(2, optedInCustomerId, { opt_in: true })).rejects.toThrow();
    await expect(wa.retryMessage(2, 1)).rejects.toThrow();
  });
});
