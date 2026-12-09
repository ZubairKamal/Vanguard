import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import { CompaniesRepository, type CompanyPatch } from './companies.repository';

const OBJECT_COMPANIES = 600; // objects.id 'Companies' (migration 0006)
const OP_EDIT = 3; // operations.id Edit

/**
 * Company-scoped service. Every method takes the caller's companyId and
 * refuses cross-company access — a company id that isn't the caller's own
 * is reported as not found (existence is not leaked).
 */
@Injectable()
export class CompaniesService {
  constructor(
    private readonly repo: CompaniesRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  async getForUser(companyId: number, id: number) {
    const company = await this.repo.findById(id);
    if (!company || company.id !== companyId) {
      throw new NotFoundException('Company not found');
    }
    return company;
  }

  async updateForUser(
    user: AuthPrincipal,
    id: number,
    patch: CompanyPatch,
  ) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id);
      if (!before || before.id !== user.companyId) {
        throw new NotFoundException('Company not found');
      }
      const after = await this.repo.update(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: user.id,
          companyId: user.companyId,
          objectId: OBJECT_COMPANIES,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Company ${id} updated by ${user.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
