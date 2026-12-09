import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { sql, type Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import { ItemsRepository } from './items/items.repository';
import { ItemsService } from './items/items.service';
import { SuppliesRepository } from './supplies/supplies.repository';
import { SuppliesService } from './supplies/supplies.service';
import { StockRepository } from './stock/stock.repository';
import { StockService } from './stock/stock.service';
import type { AuthPrincipal } from './common/decorators';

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
 * Integration tests for the inventory stock core against real PostgreSQL:
 * movement-only stock changes, the no-negative-stock concurrency guarantee,
 * the direct-update guard, low-stock reporting and movement idempotency.
 */
(RUN ? describe : describe.skip)('inventory stock (integration)', () => {
  let db: Kysely<Database>;
  let items: ItemsService;
  let supplies: SuppliesService;
  let stock: StockService;

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    items = new ItemsService(new ItemsRepository(db), audit, db);
    supplies = new SuppliesService(new SuppliesRepository(db), audit, db);
    stock = new StockService(new StockRepository(db), audit, idem, db);
  });

  afterAll(async () => {
    await db?.destroy();
  });

  it('moves stock only through movement records', async () => {
    const item = await items.createForUser(admin, { type: 'Integration Paper', reorder_level: 5 });
    expect(item.quantity).toBe(0);

    await stock.createMovement(admin, { item_id: item.id, direction: 'in', quantity: 20 });
    const afterIn = await items.getForUser(1, item.id);
    expect(afterIn.quantity).toBe(20);

    // Direct balance writes are rejected by the guard trigger.
    await expect(
      sql`update items set quantity = 999 where id = ${item.id}`.execute(db),
    ).rejects.toThrow(/stock_only_via_movements/);
    const supply = await supplies.createForUser(admin, { description: 'Guard Test' });
    await expect(
      sql`update supplies set quantity = 1 where id = ${supply.id}`.execute(db),
    ).rejects.toThrow(/stock_only_via_movements/);

    // PATCH can never carry quantity either.
    const patched = await items.updateForUser(admin, item.id, { type: 'Integration Card' });
    expect(patched.quantity).toBe(20);
  });

  it('never lets stock go negative — sequential and concurrent issues', async () => {
    const item = await items.createForUser(admin, { type: 'Concurrency Test' });
    await stock.createMovement(admin, { item_id: item.id, direction: 'in', quantity: 10 });

    // Sequential over-issue -> rejected, balance unchanged.
    await expect(
      stock.createMovement(admin, { item_id: item.id, direction: 'out', quantity: 11 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await items.getForUser(1, item.id)).quantity).toBe(10);

    // Two concurrent issues of 7 against 10 on hand: exactly one wins.
    const results = await Promise.allSettled([
      stock.createMovement(admin, { item_id: item.id, direction: 'out', quantity: 7 }),
      stock.createMovement(admin, { item_id: item.id, direction: 'out', quantity: 7 }),
    ]);
    const ok = results.filter((r) => r.status === 'fulfilled');
    const failed = results.filter((r) => r.status === 'rejected');
    expect(ok).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toBeInstanceOf(BadRequestException);

    const final = await items.getForUser(1, item.id);
    expect(final.quantity).toBe(3); // never negative
    expect(final.quantity).toBeGreaterThanOrEqual(0);
  });

  it('supports supplies with the same guarantees', async () => {
    const supply = await supplies.createForUser(admin, { description: 'Integration Ink', reorder_level: 4 });
    expect(supply.quantity).toBe(0);

    await stock.createMovement(admin, { supply_id: supply.id, direction: 'in', quantity: 6 });
    await stock.createMovement(admin, { supply_id: supply.id, direction: 'out', quantity: 2 });
    expect((await supplies.getForUser(1, supply.id)).quantity).toBe(4);

    await expect(
      stock.createMovement(admin, { supply_id: supply.id, direction: 'out', quantity: 5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await supplies.getForUser(1, supply.id)).quantity).toBe(4);
  });

  it('rejects invalid movement payloads', async () => {
    const item = await items.createForUser(admin, { type: 'Validation Test' });
    await expect(
      stock.createMovement(admin, { direction: 'in', quantity: 1 } as never),
    ).rejects.toBeInstanceOf(BadRequestException); // neither target
    await expect(
      stock.createMovement(admin, {
        item_id: item.id,
        supply_id: 1,
        direction: 'in',
        quantity: 1,
      }),
    ).rejects.toBeInstanceOf(BadRequestException); // both targets
    await expect(
      stock.createMovement(admin, { item_id: item.id, direction: 'sideways' as never, quantity: 1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      stock.createMovement(admin, { item_id: item.id, direction: 'in', quantity: 0 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      stock.createMovement(admin, { item_id: 999999, direction: 'in', quantity: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException); // item_not_found -> 404
  });

  it('replays idempotency keys instead of double-posting stock', async () => {
    const item = await items.createForUser(admin, { type: 'Idempotency Test' });
    const key = `stock-test-${Date.now()}`;
    const first = await stock.createMovement(
      admin,
      { item_id: item.id, direction: 'in', quantity: 15 },
      key,
    );
    const second = await stock.createMovement(
      admin,
      { item_id: item.id, direction: 'in', quantity: 15 },
      key,
    );
    expect(String(second.id)).toBe(String(first.id));
    expect((await items.getForUser(1, item.id)).quantity).toBe(15); // not 30
  });

  it('reports low-stock levels', async () => {
    const item = await items.createForUser(admin, { type: 'Low Stock Test', reorder_level: 5 });
    await stock.createMovement(admin, { item_id: item.id, direction: 'in', quantity: 3 });

    const low = await stock.listLowStock(1);
    const hit = low.find((r) => r.kind === 'item' && r.id === item.id);
    expect(hit).toBeDefined();
    expect(hit!.on_hand).toBe(3);
    expect(hit!.reorder_level).toBe(5);

    const levels = await stock.listLevels(1);
    expect(levels.some((r) => r.kind === 'item' && r.id === item.id)).toBe(true);
  });
});
