import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';
import { BadRequestException, NotFoundException } from '@nestjs/common';

import { AuditService } from './common/audit.service';
import type { AuthPrincipal } from './common/decorators';
import { LoansRepository } from './loans/loans.repository';
import { LoansService } from './loans/loans.service';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };
const admin2: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 };

/**
 * Employee loan register: create, installment tracking, settlement,
 * optimistic locking, company scoping. Loans never touch payroll.
 */
(RUN ? describe : describe.skip)('employee loans (integration)', () => {
  let db: Kysely<Database>;
  let loans: LoansService;
  let employeeId: number;
  let loanId = 0;

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    loans = new LoansService(new LoansRepository(db), new AuditService(db), db);
    const emp = await db
      .insertInto('employees')
      .values({
        acronym: `LT${Date.now() % 100000}`,
        name: `Loan Test ${Date.now()}`,
        monthly_salary: '20000',
        company_id: 1,
        status_id: 10,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    employeeId = emp.id;
  });

  afterAll(async () => {
    if (loanId) {
      await db.deleteFrom('employee_loans').where('id', '=', loanId).execute();
    }
    await db.deleteFrom('employees').where('id', '=', employeeId).execute();
    await db.destroy();
  });

  it('creates a loan with remaining = principal', async () => {
    const loan = await loans.createForUser(admin, {
      employee_id: employeeId,
      principal: '10000',
      installment_amount: '2500',
      total_installments: 4,
      loan_date: '2025-01-15',
      description: 'Advance recovery test',
    });
    loanId = loan.id;
    expect(Number(loan.principal)).toBe(10000);
    expect(Number(loan.remaining)).toBe(10000);
    expect(loan.paid_installments).toBe(0);
  });

  it('tracks installments and settles at zero remaining', async () => {
    let loan = await loans.payInstallmentForUser(admin, loanId);
    expect(loan.paid_installments).toBe(1);
    expect(Number(loan.remaining)).toBe(7500);
    expect(loan.status_id).toBe(10);

    loan = await loans.payInstallmentForUser(admin, loanId);
    loan = await loans.payInstallmentForUser(admin, loanId);
    loan = await loans.payInstallmentForUser(admin, loanId);
    expect(loan.paid_installments).toBe(4);
    expect(Number(loan.remaining)).toBe(0);
    expect(loan.status_id).toBe(90);
  });

  it('rejects invalid input and cross-company access', async () => {
    await expect(
      loans.createForUser(admin, {
        employee_id: employeeId,
        principal: '-5',
        installment_amount: '100',
        total_installments: 1,
        loan_date: '2025-01-15',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    await expect(loans.getForUser(2, loanId)).rejects.toBeInstanceOf(NotFoundException);

    const detail = await loans.getForUser(1, loanId);
    expect(detail.employee_id).toBe(employeeId);
  });

  it('discards via soft delete and blocks company-2 mutation', async () => {
    await expect(loans.discardForUser(admin2, loanId)).rejects.toBeInstanceOf(NotFoundException);
    const discarded = await loans.discardForUser(admin, loanId);
    expect(discarded.status_id).toBe(40);
    const again = await loans.discardForUser(admin, loanId);
    expect(again.status_id).toBe(40); // idempotent
  });
});
