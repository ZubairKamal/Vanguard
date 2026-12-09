import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import { IdempotencyService } from './common/idempotency';
import type { AuthPrincipal } from './common/decorators';
import { AlertsService } from './alerts/alerts.service';
import { JobBoardGateway } from './job-board/job-board.gateway';
import { JobBoardRepository } from './job-board/job-board.repository';
import { JobBoardService } from './job-board/job-board.service';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin1: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };
const admin2: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 };

interface Emit {
  companyId: number;
  event: string;
  payload: unknown;
}

/**
 * Integration tests for the live job board against real PostgreSQL:
 * stage transitions with optimistic locking, company-scoped delays with
 * idempotent replay, and alert scans that dedupe per company and never emit
 * across companies.
 */
(RUN ? describe : describe.skip)('job board (integration)', () => {
  let db: Kysely<Database>;
  let service: JobBoardService;
  let alerts: AlertsService;
  let emits: Emit[];

  async function makeJobCard(
    companyId: number,
    endDate: Date | null,
    stage = 'design',
  ): Promise<{ id: number; printJobId: number }> {
    const pj = await db
      .insertInto('print_jobs')
      .values({ company_id: companyId, description: `board-test-${Date.now()}-${Math.random()}` })
      .returning('id')
      .executeTakeFirstOrThrow();
    const jc = await db
      .insertInto('job_cards')
      .values({
        machine_id: 10,
        vendor_id: 1,
        print_job_id: pj.id,
        company_id: companyId,
        stage: stage as never,
        end_date: endDate,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return { id: jc.id, printJobId: pj.id };
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    emits = [];
    const gateway = {
      emitToCompany: (companyId: number, event: string, payload: unknown) =>
        emits.push({ companyId, event, payload }),
    } as unknown as JobBoardGateway;
    const repo = new JobBoardRepository(db);
    const audit = new AuditService(db);
    const idem = new IdempotencyService(db);
    service = new JobBoardService(repo, audit, idem, gateway, db);
    const config = { get: () => undefined } as never;
    alerts = new AlertsService(config, db, gateway);
  });

  afterAll(async () => {
    await db.destroy();
  });

  it('moves a card through stages and rejects stale versions', async () => {
    const { id, printJobId } = await makeJobCard(1, null);
    const moved = await service.setStage(admin1, id, 'printing');
    expect(moved.stage).toBe('printing');

    // Same-stage move is a no-op success.
    const again = await service.setStage(admin1, id, 'printing');
    expect(again.stage).toBe('printing');

    // Invalid stage rejected.
    await expect(service.setStage(admin1, id, 'bogus')).rejects.toBeInstanceOf(BadRequestException);

    // Optimistic lock: a stale version cannot overwrite.
    const card = await repo_find(id);
    const stale = card.version - 1;
    const ok = await new JobBoardRepository(db).updateStage(id, 'finishing', stale);
    expect(ok).toBe(false);
    const fresh = await repo_find(id);
    expect(fresh.stage).toBe('printing');

    // Cross-company cannot see or move the card.
    await expect(service.setStage(admin2, id, 'delivery')).rejects.toBeInstanceOf(NotFoundException);
    emits.length = 0;
    await cleanupCard(id, printJobId);
  });

  it('records delays idempotently and scoped to the company', async () => {
    const { id, printJobId } = await makeJobCard(1, null);
    const key = `delay-test-${Date.now()}`;
    const d1 = await service.addDelay(
      admin1,
      id,
      { delay_reason_id: 1, remarks: 'spec test' },
      key,
    );
    const d2 = await service.addDelay(admin1, id, { delay_reason_id: 1 }, key);
    expect(d2.id).toBe(d1.id);

    const count = await db
      .selectFrom('job_delays')
      .select((eb) => eb.fn.countAll<number>().as('c'))
      .where('job_card_id', '=', id)
      .executeTakeFirstOrThrow();
    expect(Number(count.c)).toBe(1);

    // Unknown reason rejected; other company's card invisible.
    await expect(
      service.addDelay(admin1, id, { delay_reason_id: 99999 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    const other = await makeJobCard(2, null);
    await expect(
      service.addDelay(admin1, other.id, { delay_reason_id: 1 }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.listDelays(id, 2)).rejects.toBeInstanceOf(NotFoundException);
    expect(await service.listDelays(other.id, 2)).toEqual([]);
    await cleanupCard(id, printJobId);
    await cleanupCard(other.id, other.printJobId);
  });

  it('scans alerts once per dedupe key and never crosses companies', async () => {
    emits.length = 0;
    const soon = new Date(Date.now() + 12 * 3600_000);
    const past = new Date(Date.now() - 3600_000);
    const jcDeadline = await makeJobCard(1, soon);
    const jcDelayed = await makeJobCard(2, past, 'printing');
    const jcIds = [jcDeadline.id, jcDelayed.id];
    const maxItem = await db
      .selectFrom('items')
      .select((eb) => eb.fn.max('id').as('m'))
      .executeTakeFirstOrThrow();
    const item = await db
      .insertInto('items')
      .values({
        id: Number(maxItem.m ?? 0) + 1,
        company_id: 1,
        material: 'board-test-art',
        quantity: 0,
        reorder_level: 5,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();

    const first = await alerts.scanAndNotify();
    const keys = first.map((n) => n.dedupe_key);
    expect(keys).toContain(`deadline:${jcDeadline.id}:${soon.toISOString().slice(0, 10)}`);
    expect(keys).toContain(`delayed:${jcDelayed.id}:${new Date().toISOString().slice(0, 10)}`);
    expect(keys).toContain(`lowstock:item:${item.id}:${new Date().toISOString().slice(0, 10)}`);

    // Every emitted event went to the notification's own company only.
    const byId = new Map(first.map((n) => [n.id, n.company_id]));
    const notifEmits = emits.filter((e) => e.event === 'notification');
    for (const e of notifEmits) {
      const n = (e.payload as { id: number }).id;
      expect(byId.get(n)).toBe(e.companyId);
    }
    // Company 1 must never receive company 2's delayed-job alert.
    const c2Keys = first.filter((n) => n.company_id === 2).map((n) => n.dedupe_key);
    expect(
      c2Keys.every(
        (k) => !emits.some((e) => e.companyId === 1 && JSON.stringify(e.payload).includes(k)),
      ),
    ).toBe(true);

    // Second scan: nothing new — alerts are never duplicated.
    const second = await alerts.scanAndNotify();
    expect(second).toEqual([]);
    const total = await db
      .selectFrom('notifications')
      .select((eb) => eb.fn.countAll<number>().as('c'))
      .where('dedupe_key', 'in', [...keys])
      .executeTakeFirstOrThrow();
    expect(Number(total.c)).toBe(keys.length);

    // Cleanup fixtures so re-runs stay deterministic.
    await db.deleteFrom('notifications').where('dedupe_key', 'in', keys).execute();
    await db.deleteFrom('items').where('id', '=', item.id).execute();
    await db.deleteFrom('job_cards').where('id', 'in', jcIds).execute();
    await db.deleteFrom('print_jobs').where('id', 'in', [jcDeadline.printJobId, jcDelayed.printJobId]).execute();
  });

  async function repo_find(id: number) {
    const row = await db.selectFrom('job_cards').selectAll().where('id', '=', id).executeTakeFirstOrThrow();
    return row;
  }

  async function cleanupCard(id: number, printJobId: number) {
    await db.deleteFrom('job_delays').where('job_card_id', '=', id).execute();
    await db.deleteFrom('job_cards').where('id', '=', id).execute();
    await db.deleteFrom('print_jobs').where('id', '=', printJobId).execute();
  }
});
