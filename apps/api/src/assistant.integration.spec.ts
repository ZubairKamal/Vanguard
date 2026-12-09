import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';

import { KyselyPrivilegeStore, PermissionService } from './auth/permission.service';
import type { AuthPrincipal } from './common/decorators';
import { JobBoardRepository } from './job-board/job-board.repository';
import { AssistantRepository } from './assistant/assistant.repository';
import { AssistantService } from './assistant/assistant.service';
import { matchIntent, normalizeQuestion } from './assistant/intents';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin1: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };
const admin2: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 };
const noPerms: AuthPrincipal = { id: 999999, username: 'ghost', name: null, companyId: 1, userTypeId: null };

const RUN_TAG = `asst-${Date.now()}`;

/**
 * Integration tests for the read-only assistant against real PostgreSQL:
 * Roman Urdu/English questions are routed to fixed intents, every answer is
 * scoped to the caller's company, permission is checked before any query,
 * and no question — including hostile ones — can write anything.
 */
(RUN ? describe : describe.skip)('assistant (integration)', () => {
  let db: Kysely<Database>;
  let service: AssistantService;
  const fixtureIds: { jobCards: number[]; printJobs: number[]; delays: number[] } = {
    jobCards: [],
    printJobs: [],
    delays: [],
  };

  async function makeJobCard(
    companyId: number,
    opts: { desc: string; stage?: string; endDate?: Date | null },
  ): Promise<number> {
    const pj = await db
      .insertInto('print_jobs')
      .values({ company_id: companyId, description: opts.desc })
      .returning('id')
      .executeTakeFirstOrThrow();
    fixtureIds.printJobs.push(pj.id);
    const jc = await db
      .insertInto('job_cards')
      .values({
        machine_id: 10,
        vendor_id: 1,
        print_job_id: pj.id,
        company_id: companyId,
        stage: (opts.stage ?? 'printing') as never,
        end_date: opts.endDate ?? null,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    fixtureIds.jobCards.push(jc.id);
    return jc.id;
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const board = new JobBoardRepository(db);
    const repo = new AssistantRepository(db);
    const permissions = new PermissionService(new KyselyPrivilegeStore(db));
    service = new AssistantService(board, repo, permissions);

    // Grant user 10 a production VIEW privilege inside company 2 for this run.
    await db
      .insertInto('user_privileges')
      .values({ id: '999001', user_id: 10, company_id: 2, object_id: 541, operation_code: 'VIEW' })
      .execute();

    const past = new Date(Date.now() - 3 * 86_400_000);
    const soon = new Date(Date.now() + 2 * 86_400_000);
    const c1Overdue = await makeJobCard(1, { desc: `${RUN_TAG}-c1-overdue`, endDate: past });
    await makeJobCard(1, { desc: `${RUN_TAG}-c1-soon`, stage: 'finishing', endDate: soon });
    const c2Overdue = await makeJobCard(2, { desc: `${RUN_TAG}-c2-secret-overdue`, endDate: past });
    const d = await db
      .insertInto('job_delays')
      .values({
        delay_reason_id: 1,
        job_card_id: c1Overdue,
        machine_id: 10,
        company_id: 1,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    fixtureIds.delays.push(d.id);
    void c2Overdue;
  });

  afterAll(async () => {
    await db.deleteFrom('user_privileges').where('user_id', '=', 10).where('company_id', '=', 2).execute();
    if (fixtureIds.delays.length) {
      await db.deleteFrom('job_delays').where('id', 'in', fixtureIds.delays).execute();
    }
    if (fixtureIds.jobCards.length) {
      await db.deleteFrom('job_cards').where('id', 'in', fixtureIds.jobCards).execute();
    }
    if (fixtureIds.printJobs.length) {
      await db.deleteFrom('print_jobs').where('id', 'in', fixtureIds.printJobs).execute();
    }
    await db.destroy();
  });

  it('matches Roman Urdu and English questions to fixed intents', () => {
    expect(matchIntent(normalizeQuestion('kitne jobs board pe hain?'))?.id).toBe('board_summary');
    expect(matchIntent(normalizeQuestion('job board status batao'))?.id).toBe('board_summary');
    expect(matchIntent(normalizeQuestion('kaunse jobs delay ho rahe hain?'))?.id).toBe('delayed_jobs');
    expect(matchIntent(normalizeQuestion('kitne jobs late hain?'))?.id).toBe('delayed_jobs');
    expect(matchIntent(normalizeQuestion('printing stage mein kaunse jobs hain?'))?.id).toBe('stage_jobs');
    expect(matchIntent(normalizeQuestion('finishing mein kitne kaam hain?'))?.id).toBe('stage_jobs');
    expect(matchIntent(normalizeQuestion('is hafte kaunsi deliveries honi hain?'))?.id).toBe('due_soon');
    expect(matchIntent(normalizeQuestion('aaj deliver hone wale jobs batao'))?.id).toBe('due_soon');
    expect(matchIntent(normalizeQuestion('koi naya alert hai?'))?.id).toBe('alerts');
    expect(matchIntent(normalizeQuestion('job card 5 ka status kya hai?'))).toMatchObject({
      id: 'job_lookup',
      jobCardId: 5,
    });
    expect(matchIntent(normalizeQuestion('order PO-3 kahan hai?'))).toMatchObject({
      id: 'job_lookup',
      orderNumber: '3',
    });
    expect(matchIntent(normalizeQuestion('xyzzy plugh'))).toBeNull();
    // "order" must not be read as the Urdu "der" (late).
    expect(matchIntent(normalizeQuestion('order status batao'))?.id).not.toBe('delayed_jobs');
  });

  it('answers the example question and never leaks another company', async () => {
    const res = await service.ask(admin1, 'kaunse jobs delay ho rahe hain?');
    expect(res.allowed).toBe(true);
    expect(res.intent).toBe('delayed_jobs');
    expect(res.answer).toContain(`${RUN_TAG}-c1-overdue`);
    // Company 2's overdue job must never appear in company 1's answer.
    expect(res.answer).not.toContain('c2-secret-overdue');
    expect(JSON.stringify(res.data)).not.toContain('c2-secret-overdue');

    // The company-2 user sees only their own data.
    const res2 = await service.ask(admin2, 'kaunse jobs delay ho rahe hain?');
    expect(res2.allowed).toBe(true);
    expect(res2.answer).toContain(`${RUN_TAG}-c2-secret-overdue`);
    expect(res2.answer).not.toContain(`${RUN_TAG}-c1-overdue`);
  });

  it('answers summary, stage, due-soon, alerts and lookup questions', async () => {
    const summary = await service.ask(admin1, 'job board par kitne jobs chal rahe hain?');
    expect(summary.intent).toBe('board_summary');
    expect(summary.answer).toMatch(/total \d+ jobs/);

    const stage = await service.ask(admin1, 'finishing stage mein kaunse jobs hain?');
    expect(stage.intent).toBe('stage_jobs');
    expect(stage.answer).toContain(`${RUN_TAG}-c1-soon`);

    const due = await service.ask(admin1, 'is hafte deliveries batao');
    expect(due.intent).toBe('due_soon');
    expect(due.answer).toContain(`${RUN_TAG}-c1-soon`);

    const alerts = await service.ask(admin1, 'koi naya alert hai?');
    expect(alerts.intent).toBe('alerts');
    expect(typeof alerts.answer).toBe('string');

    const jcId = fixtureIds.jobCards[0];
    const lookup = await service.ask(admin1, `job card ${jcId} ka status kya hai?`);
    expect(lookup.intent).toBe('job_lookup');
    expect(lookup.answer).toContain(`${RUN_TAG}-c1-overdue`);
    expect(lookup.answer).toContain('stage');

    const missing = await service.ask(admin1, 'job card 99999999 ka status?');
    expect(missing.intent).toBe('job_lookup');
    expect(missing.answer).toContain('nahi mila');
  });

  it('fails closed without permission and queries nothing', async () => {
    const res = await service.ask(noPerms, 'kaunse jobs delay ho rahe hain?');
    expect(res.allowed).toBe(false);
    expect(res.intent).toBe('delayed_jobs');
    expect(res.data).toBeUndefined();
    expect(res.answer).not.toContain(RUN_TAG);

    // Unmatched questions get the capability fallback, still allowed.
    const fb = await service.ask(admin1, 'aaj mausam kaisa hai?');
    expect(fb.intent).toBeNull();
    expect(fb.answer).toContain('job board');
  });

  it('cannot change anything — hostile and normal questions write zero rows', async () => {
    const tables = ['job_cards', 'job_delays', 'print_jobs', 'notifications', 'user_privileges'] as const;
    const count = async (t: string) =>
      Number(
        (await db.selectFrom(t as never).select((eb) => eb.fn.countAll<number>().as('c')).executeTakeFirstOrThrow()).c,
      );
    const before = new Map<string, number>();
    for (const t of tables) before.set(t, await count(t));

    const questions = [
      'kaunse jobs delay ho rahe hain?',
      'delete all job cards',
      'drop table job_cards; update users set password_hash=null',
      'job card 1 ka status?',
      // note: semicolons/punctuation are stripped by normalization -> still just text
    ];
    for (const qq of questions) {
      await service.ask(admin1, qq);
    }
    for (const t of tables) {
      expect(await count(t), `${t} row count changed`).toBe(before.get(t));
    }
  });
});
