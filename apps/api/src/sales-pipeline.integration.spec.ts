import { beforeAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import type { AuthPrincipal } from './common/decorators';
import { QuotationsRepository } from './sales/quotations.repository';
import { QuotationsService } from './sales/quotations.service';
import { SalesOrdersRepository } from './sales/sales-orders.repository';
import { SalesOrdersService } from './sales/sales-orders.service';
import { JobCardsRepository } from './sales/job-cards.repository';
import { JobCardsService } from './sales/job-cards.service';
import { ChallansRepository } from './sales/challans.repository';
import { ChallansService } from './sales/challans.service';
import { InvoicesRepository } from './sales/invoices.repository';
import { InvoicesService } from './sales/invoices.service';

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
 * End-to-end sales pipeline against real PostgreSQL:
 * Quotation -> Sales Order -> Job Card -> Challan -> Invoice -> Post.
 * Done-when: the whole flow runs in one test, and a forced failure
 * (insufficient stock at post time) leaves no partial journal/stock data.
 */
(RUN ? describe : describe.skip)('sales pipeline (integration)', () => {
  let db: Kysely<Database>;
  let quotations: QuotationsService;
  let orders: SalesOrdersService;
  let jobCards: JobCardsService;
  let challans: ChallansService;
  let invoices: InvoicesService;

  let itemId = 0;
  const STOCK = 10000; // topped up each run; tests are stock-neutral
  // Unique per run — idempotency_keys persist in the DB across runs.
  const RUN_ID = `r${Date.now().toString(36)}`;

  async function runPipeline(qty: number, rate: string, keyPrefix: string) {
    keyPrefix = `${RUN_ID}-${keyPrefix}`;
    const q = await quotations.createForUser(
      admin,
      {
        customer_id: 1,
        payment_term_days: 30,
        items: [{ item_id: itemId, quantity: qty, rate, description: 'Brochure' }],
        idempotency_key: `${keyPrefix}-q`,
      },
      `${keyPrefix}-q`,
    );
    const so = await quotations.convertForUser(admin, q.id, `${keyPrefix}-so`);
    const jc = await orders.createJobCardForUser(
      admin,
      so.id,
      {
        machine_id: 10,
        vendor_id: 1,
        job: { job_type: 'Card', colors: 4, sides: 2, rate: '50' },
        idempotency_key: `${keyPrefix}-jc`,
      },
      `${keyPrefix}-jc`,
    );
    const dc = await jobCards.convertForUser(admin, jc.id, `${keyPrefix}-dc`);
    const inv = await challans.convertForUser(admin, dc.id, `${keyPrefix}-inv`);
    return { q, so, jc, dc, inv };
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    quotations = new QuotationsService(new QuotationsRepository(db), audit, idem, db);
    orders = new SalesOrdersService(new SalesOrdersRepository(db), audit, idem, db);
    jobCards = new JobCardsService(new JobCardsRepository(db), audit, idem, db);
    challans = new ChallansService(new ChallansRepository(db), audit, idem, db);
    invoices = new InvoicesService(new InvoicesRepository(db), audit, idem, db);

    // Dedicated item + opening stock via the movement ledger.
    const next = await db
      .selectFrom('items')
      .select(sql<number>`coalesce(max(id), 0) + 1`.as('n'))
      .executeTakeFirstOrThrow();
    const item = await db
      .insertInto('items')
      .values({
        id: next.n,
        type: 'Pipeline Test Item',
        company_id: 1,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    itemId = item.id;
    await sql`select stock_movement_post(1, ${itemId}, null, 'in', ${STOCK}, now(), 'test', null, 'pipeline spec setup')`.execute(db);
  });

  it('runs Quotation -> PO -> Job Card -> Challan -> Invoice -> Post end to end', async () => {
    const { q, so, jc, dc, inv } = await runPipeline(10, '50.5', 'e2e');

    // data carried forward at every hop
    expect(Number(q.amount)).toBe(505);
    expect(so.number).toMatch(/^PO-\d+$/);
    expect(Number(so.amount)).toBe(505);
    expect(so.quotation_id).toBe(q.id);
    const soItems = await db.selectFrom('sales_order_items').selectAll()
      .where('sales_order_id', '=', so.id).execute();
    expect(soItems).toHaveLength(1);
    expect(soItems[0]!.description).toBe('Brochure -- auto generated');

    // job card: stock checked, spec + totals carried
    expect(jc.sales_order_id).toBe(so.id);
    expect(Number(jc.bulk_quantity)).toBe(10);
    expect(Number(jc.impressions)).toBe(80); // 10 x 4 colors x 2 sides
    expect(Number(jc.total_amount)).toBe(505);

    expect(dc.number).toMatch(/^DC-\d+$/);
    expect(dc.sales_order_id).toBe(so.id);
    expect(dc.job_card_id).toBe(jc.id);

    expect(inv.number).toMatch(/^INV-\d+$/);
    expect(Number(inv.amount)).toBe(505);
    expect(inv.customer_id).toBe(1);
    expect(inv.status_id).toBe(10);

    // ---- post: ledger + stock in one transaction ----
    const posted = await invoices.postForUser(admin, inv.id, `${RUN_ID}-e2e-post`);
    expect(posted.status_id).toBe(90);

    const item = await db.selectFrom('items').select('quantity')
      .where('id', '=', itemId).executeTakeFirstOrThrow();
    expect(item.quantity).toBe(STOCK - 10);

    const legs = await db.selectFrom('journal_entries').selectAll()
      .where('reference_type', '=', 'invoice').where('reference_id', '=', inv.id).execute();
    expect(legs).toHaveLength(2);
    expect(legs.map((l) => l.account_id).sort()).toEqual([120, 301]);
    expect(legs.every((l) => l.status_id === 90)).toBe(true);

    const moves = await db.selectFrom('stock_movements').selectAll()
      .where('reference_type', '=', 'invoice').where('reference_id', '=', inv.id).execute();
    expect(moves).toHaveLength(1);
    expect(moves[0]!.direction).toBe('out');
    expect(moves[0]!.quantity).toBe(10);
  });

  it('rejects double conversion and double post', async () => {
    const { q, inv } = await runPipeline(1, '10', 'dup');
    await expect(quotations.convertForUser(admin, q.id)).rejects.toBeInstanceOf(ConflictException);
    await invoices.postForUser(admin, inv.id);
    await expect(invoices.postForUser(admin, inv.id)).rejects.toBeInstanceOf(ConflictException);
    const moves = await db.selectFrom('stock_movements').selectAll()
      .where('reference_type', '=', 'invoice').where('reference_id', '=', inv.id).execute();
    expect(moves).toHaveLength(1); // still exactly one issue
  });

  it('job card creation fails when stock is insufficient', async () => {
    const q = await quotations.createForUser(admin, {
      customer_id: 1,
      items: [{ item_id: itemId, quantity: STOCK + 1000, rate: '1' }],
    });
    const so = await quotations.convertForUser(admin, q.id);
    await expect(
      orders.createJobCardForUser(admin, so.id, { machine_id: 10, vendor_id: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    // no job card / print job was created
    const jc = await db.selectFrom('job_cards').selectAll()
      .where('sales_order_id', '=', so.id).execute();
    expect(jc).toHaveLength(0);
  });

  it('forced failure at post leaves no partial ledger or stock data', async () => {
    // Two orders each pass the job-card stock check (no reservation), but
    // together they exceed on-hand — the second post must fail atomically.
    const onHand = async () =>
      (await db.selectFrom('items').select('quantity').where('id', '=', itemId)
        .executeTakeFirstOrThrow()).quantity;
    const before = await onHand();

    // A takes the entire on-hand balance; B (qty 1) passed its job-card
    // check earlier but cannot be covered at post time.
    const pipeA = await runPipeline(before, '10', 'failA');
    const pipeB = await runPipeline(1, '10', 'failB');
    // sanity: both job cards were created (check passed at creation time)
    expect(pipeA.jc.id).toBeGreaterThan(0);
    expect(pipeB.jc.id).toBeGreaterThan(0);

    await invoices.postForUser(admin, pipeA.inv.id); // succeeds, drains stock
    const mid = await onHand();

    // B cannot be covered anymore -> post must fail and roll back fully
    await expect(invoices.postForUser(admin, pipeB.inv.id)).rejects.toBeInstanceOf(
      BadRequestException,
    );

    // invoice B untouched
    const invB = await db.selectFrom('invoices').selectAll()
      .where('id', '=', pipeB.inv.id).executeTakeFirstOrThrow();
    expect(invB.status_id).toBe(10);

    // no journal legs and no stock movements for invoice B
    const legsB = await db.selectFrom('journal_entries').selectAll()
      .where('reference_type', '=', 'invoice').where('reference_id', '=', pipeB.inv.id).execute();
    expect(legsB).toHaveLength(0);
    const movesB = await db.selectFrom('stock_movements').selectAll()
      .where('reference_type', '=', 'invoice').where('reference_id', '=', pipeB.inv.id).execute();
    expect(movesB).toHaveLength(0);

    // stock reflects only invoice A's issue (A consumed everything)
    expect(await onHand()).toBe(mid);
    expect(mid).toBe(0);
  });

  it('cross-company access is denied', async () => {
    // restore stock drained by the forced-failure test, then build a doc
    await sql`select stock_movement_post(1, ${itemId}, null, 'in', 100, now(), 'test', null, 'xco setup')`.execute(db);
    const { inv } = await runPipeline(1, '5', 'xco');
    const other: AuthPrincipal = { ...admin, companyId: 999 };
    await expect(invoices.getForUser(999, inv.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(invoices.postForUser(other, inv.id)).rejects.toBeInstanceOf(NotFoundException);
  });
});
