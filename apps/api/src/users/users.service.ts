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
import { UsersRepository, type UserPatch } from './users.repository';

const OBJECT_USERS = 140; // objects.id 'Users' (migration 0006)
const OP_EDIT = 3; // operations.id Edit

/** Company-scoped user administration. Cross-company ids report not found. */
@Injectable()
export class UsersService {
  constructor(
    private readonly repo: UsersRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number) {
    return this.repo.listByCompany(companyId);
  }

  async getForUser(companyId: number, id: number) {
    const user = await this.repo.findById(id);
    if (!user || user.company_id !== companyId) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: UserPatch) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('User not found');
      }
      const after = await this.repo.update(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_USERS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `User ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
