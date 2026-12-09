import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import type { AuthPrincipal } from './common/decorators';
import { PayrollRepository } from './payroll/payroll.repository';
import { PayrollService } from './payroll/payroll.service';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };

const ACCOUNT_SALARIES = 410;
const ACCOUNT_CASH = 100;

/**
 * Integration tests for payroll on real PostgreSQL. Expected figures are
 * computed by hand from the legacy spOverTimeDetail formula:
 *   OT pay = (total_diff_minutes / 60) * (monthly_salary / 30 / 9) * 1.5
 *   gross   = monthly_salary + allowance + OT pay
 * where per-day difference = span - 60*weekly_hours (full span on off-day
 * slabs, fixed 900 min for night punches, employee weekly_hours when no slab).
 */
(RUN ? describe : describe.skip)('payroll (integration)', () => {
  let db: Kysely<Database>;
  let payroll: PayrollService;
  let employeeId: number;
  let runId = 0;

  // Test month = two months ago so seeded/current-month attendance can't leak in.
  const testDate = new Date();
  testDate.setMonth(testDate.getMonth() - 2);
  const M = `${testDate.getFullYear()}-${String(testDate.getMonth() + 1).padStart(2, '0')}`;
  const md = (day: number) => `${M}-${String(day).padStart(2, '0')}`;

  // Hand-computed expectation for the fixture employee (see beforeAll):
  //   day  +OT min  reason
  //   05     15     regular slab 9h, span 555 -> 555-540
  //   06    480     off-day slab, span 480 -> full span
  //   07    120     no slab, span 660 -> 660 - 60*9
  //   08    900     night punch
  //   total 1515
  //   OT pay = 25.25 * (30000/30/9) * 1.5 = 4208.33
  //   gross  = 30000 + 2000 + 4208.33 = 36208.33
  const EXPECT_OT_MIN = 1515;
  const EXPECT_OT_PAY = '4208.33';
  const EXPECT_GROSS = '36208.33';

  async function salariesBalance(): Promise<number> {
    const r = await db
      .selectFrom('account_balances')
      .select('balance')
      .where('account_id', '=', ACCOUNT_SALARIES)
      .where('company_id', '=', 1)
      .executeTakeFirst();
    return Number(r?.balance ?? 0);
  }

  async function cashBalance(): Promise<number> {
    const r = await db
      .selectFrom('account_balances')
      .select('balance')
      .where('account_id', '=', ACCOUNT_CASH)
      .where('company_id', '=', 1)
      .executeTakeFirst();
    return Number(r?.balance ?? 0);
  }

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    payroll = new PayrollService(new PayrollRepository(db), new AuditService(db), db);

    // Idempotent setup: clear payroll runs and orphaned fixture employees
    // left behind by a previously crashed run for the same test month.
    const oldRuns = await db
      .selectFrom('payroll_runs')
      .select('id')
      .where('company_id', '=', 1)
      .where('period_month', '=', new Date(`${M}-01T00:00:00`))
      .execute();
    for (const r of oldRuns) {
      await db.deleteFrom('payroll_entries').where('payroll_run_id', '=', r.id).execute();
      await db.deleteFrom('payroll_runs').where('id', '=', r.id).execute();
    }
    const oldEmps = await db
      .selectFrom('employees')
      .select('id')
      .where('company_id', '=', 1)
      .where('acronym', 'like', 'PT%')
      .execute();
    for (const e of oldEmps) {
      await db.deleteFrom('attendance').where('employee_id', '=', e.id).execute();
      await db.deleteFrom('employees').where('id', '=', e.id).execute();
    }
    await db.deleteFrom('shift_slabs').where('company_id', '=', 1).where('slab_date', 'in', [new Date(`${md(5)}T00:00:00`), new Date(`${md(6)}T00:00:00`)]).execute();

    const emp = await db
      .insertInto('employees')
      .values({
        acronym: `PT${Date.now() % 100000}`,
        name: `Payroll Test ${Date.now()}`,
        monthly_salary: '30000',
        overtime_factor: '1.5', // must be ignored — legacy hardcodes 1.5
        allowance: 2000,
        weekly_hours: 9,
        company_id: 1,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    employeeId = emp.id;

    await db
      .insertInto('shift_slabs')
      .values([
        { slab_date: new Date(`${md(5)}T00:00:00`), shift_in: new Date(`${md(5)}T09:00:00`), shift_out: new Date(`${md(5)}T18:00:00`), weekly_hours: 9, is_off_day: false, company_id: 1 },
        { slab_date: new Date(`${md(6)}T00:00:00`), shift_in: new Date(`${md(6)}T09:00:00`), shift_out: new Date(`${md(6)}T13:00:00`), weekly_hours: 4, is_off_day: true, company_id: 1 },
      ])
      .execute();

    const punch = (day: number, time: string, type: number) => ({
      employee_id: employeeId,
      attendance_date: new Date(`${md(day)}T00:00:00`),
      punch_time: new Date(`${md(day)}T${time}:00`),
      punch_type: type,
      company_id: 1,
    });
    await db
      .insertInto('attendance')
      .values([
        punch(5, '09:00', 1), punch(5, '18:15', 2),   // span 555, slab 9h -> +15
        punch(6, '09:00', 4), punch(6, '17:00', 5),   // off-day span 480 -> +480
        punch(7, '09:00', 1), punch(7, '20:00', 2),   // no slab, span 660 -> +120
        punch(8, '22:00', 3),                          // night -> +900
      ])
      .execute();
  });

  afterAll(async () => {
    if (runId) {
      await db.deleteFrom('payroll_entries').where('payroll_run_id', '=', runId).execute();
      await db.deleteFrom('payroll_runs').where('id', '=', runId).execute();
    }
    await db.deleteFrom('journal_entries').where('reference_type', '=', 'payroll_run').execute();
    await db.deleteFrom('journal_entries').where('reference_type', '=', 'payroll_reversal').execute();
    await db.deleteFrom('attendance').where('employee_id', '=', employeeId).execute();
    const slabEnd = new Date(testDate.getFullYear(), testDate.getMonth() + 1, 1);
    await db.deleteFrom('shift_slabs').where('slab_date', '>=', new Date(`${M}-01`)).where('slab_date', '<', slabEnd).execute();
    await db.deleteFrom('employees').where('id', '=', employeeId).execute();
    await db.destroy();
  });

  it('computes OT minutes and pay exactly per the legacy formula', async () => {
    const { sql } = await import('kysely');
    const r = await sql<{ m: number }>`select attendance_overtime_minutes(${employeeId}, ${`${M}-01`}::date, ${`${M}-28`}::date) as m`.execute(db);
    expect(r.rows[0]!.m).toBe(EXPECT_OT_MIN);
  });

  it('generates a draft with exact salary math and is idempotent', async () => {
    const run = await payroll.generateForUser(admin, M);
    runId = run.id;
    expect(run.status_id).toBe(10);
    expect(run.period_month).toBeTruthy();

    const again = await payroll.generateForUser(admin, M);
    expect(again.id).toBe(run.id);

    const detail = await payroll.detailForUser(1, run.id);
    const entry = detail.entries.find((e) => e.employee_id === employeeId);
    expect(entry).toBeTruthy();
    expect(Number(entry!.basic)).toBe(30000);
    expect(Number(entry!.allowance)).toBe(2000);
    expect(entry!.overtime_minutes).toBe(EXPECT_OT_MIN);
    expect(Number(entry!.overtime_pay)).toBeCloseTo(Number(EXPECT_OT_PAY), 2);
    expect(Number(entry!.gross)).toBeCloseTo(Number(EXPECT_GROSS), 2);
    expect(Number(entry!.net)).toBeCloseTo(Number(entry!.gross), 2);
  });

  it('only an approved draft posts to accounts', async () => {
    const sal0 = await salariesBalance();
    const cash0 = await cashBalance();

    // Post while still draft -> 409
    await expect(
      payroll.postForUser(admin, runId, ACCOUNT_CASH, new Date().toISOString()),
    ).rejects.toBeInstanceOf(ConflictException);

    const approved = await payroll.approveForUser(admin, runId);
    expect(approved.status_id).toBe(20);

    const posted = await payroll.postForUser(admin, runId, ACCOUNT_CASH, new Date().toISOString());
    expect(posted.status_id).toBe(90);
    expect(posted.payment_account_id).toBe(ACCOUNT_CASH);

    const detail = await payroll.detailForUser(1, runId);
    const gross = detail.entries.reduce((s, e) => s + Number(e.gross), 0);

    // Ledger: DR 410 gross / CR 100 gross — balances moved by exactly the total.
    expect(await salariesBalance()).toBeCloseTo(sal0 + gross, 2);
    expect(await cashBalance()).toBeCloseTo(cash0 - gross, 2);

    const legs = await db
      .selectFrom('journal_entries')
      .selectAll()
      .where('reference_type', '=', 'payroll_run')
      .where('reference_id', '=', runId)
      .execute();
    expect(legs.length).toBe(2);
    const dr = legs.find((l) => l.voucher_type_id === 11)!;
    const cr = legs.find((l) => l.voucher_type_id === 12)!;
    expect(dr.account_id).toBe(ACCOUNT_SALARIES);
    expect(Number(dr.amount)).toBeCloseTo(gross, 2);
    expect(cr.account_id).toBe(ACCOUNT_CASH);
    expect(Number(cr.amount)).toBeCloseTo(gross, 2);
  });

  it('reversal mirrors the journal and returns balances', async () => {
    const salBefore = await salariesBalance();
    const reversed = await payroll.reverseForUser(admin, runId);
    expect(reversed.status_id).toBe(70);
    expect(await salariesBalance()).toBeCloseTo(salBefore - (await payroll.detailForUser(1, runId)).entries.reduce((s, e) => s + Number(e.gross), 0), 2);

    const revLegs = await db
      .selectFrom('journal_entries')
      .selectAll()
      .where('reference_type', '=', 'payroll_reversal')
      .where('reference_id', '=', runId)
      .execute();
    expect(revLegs.length).toBe(2);

    // Reversed run blocks re-generation for the same month? No — reversed is
    // excluded from the unique index, so a fresh run may be created.
    const fresh = await payroll.generateForUser(admin, M);
    expect(fresh.id).not.toBe(runId);
    await db.deleteFrom('payroll_entries').where('payroll_run_id', '=', fresh.id).execute();
    await db.deleteFrom('payroll_runs').where('id', '=', fresh.id).execute();
  });

  it('scopes runs to the company', async () => {
    await expect(payroll.detailForUser(2, runId)).rejects.toBeInstanceOf(NotFoundException);
    const list2 = await payroll.listForUser(2);
    expect(list2.every((r) => r.company_id === 2)).toBe(true);
  });

  it('rejects malformed months', async () => {
    await expect(payroll.generateForUser(admin, '2025-13')).rejects.toBeInstanceOf(BadRequestException);
  });
});
