import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import {
  LedgerRepository,
  type AccountLedgerRow,
  type TrialBalanceRow,
} from './ledger.repository';
import { AccountsRepository } from '../accounts/accounts.repository';

const OBJECT_PERIODS = 65; // objects.id 'Accounting Periods'
const OP_EDIT = 3;

function parseDateParam(value: string | null | undefined, name: string): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (Number.isNaN(Date.parse(value))) {
    throw new BadRequestException(`${name} must be an ISO date`);
  }
  return value;
}

/** Ledger reports + accounting period closing (company-scoped). */
@Injectable()
export class LedgerService {
  constructor(
    private readonly repo: LedgerRepository,
    private readonly accounts: AccountsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  trialBalance(companyId: number, from?: string | null, to?: string | null): Promise<TrialBalanceRow[]> {
    return this.repo.trialBalance(
      companyId,
      parseDateParam(from, 'from'),
      parseDateParam(to, 'to'),
    );
  }

  async accountLedger(
    companyId: number,
    accountId: number,
    from?: string | null,
    to?: string | null,
  ): Promise<AccountLedgerRow[]> {
    const account = await this.accounts.findById(accountId);
    if (!account || account.company_id !== companyId) {
      throw new NotFoundException('Account head not found');
    }
    return this.repo.accountLedger(
      companyId,
      accountId,
      parseDateParam(from, 'from'),
      parseDateParam(to, 'to'),
    );
  }

  listBalances(companyId: number) {
    return this.repo.listBalances(companyId);
  }

  listPeriods(companyId: number) {
    return this.repo.listPeriods(companyId);
  }

  /** Close (or re-close) a monthly accounting period. */
  async closePeriod(principal: AuthPrincipal, year: number, month: number) {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('year must be an integer between 2000 and 2100');
    }
    if (!Number.isInteger(month) || month < 1 || month > 12) {
      throw new BadRequestException('month must be an integer between 1 and 12');
    }
    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.closePeriod(
        { company_id: principal.companyId, year, month, user_id: principal.id },
        trx,
      );
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_PERIODS,
          operationId: OP_EDIT,
          entityKey: after.id,
          description: `Accounting period ${year}-${String(month).padStart(2, '0')} closed by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
