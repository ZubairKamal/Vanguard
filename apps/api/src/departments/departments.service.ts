import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database, DepartmentRow } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import {
  DepartmentsRepository,
  type DepartmentCreate,
  type DepartmentPatch,
} from './departments.repository';

const OBJECT_DEPARTMENTS = 561; // objects.id 'Departments' (migration 0015)
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DISCARD = 5;
const STATUS_DISCARDED = 40;

function validateName(name: unknown): string {
  if (typeof name !== 'string' || name.trim().length === 0 || name.length > 200) {
    throw new BadRequestException('name is required (max 200 characters)');
  }
  return name.trim();
}

function optionalText(value: unknown, field: string, max = 200): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string' || value.length > max) {
    throw new BadRequestException(`${field} must be a string (max ${max} characters)`);
  }
  return value;
}

@Injectable()
export class DepartmentsService {
  constructor(
    private readonly repo: DepartmentsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number, params: PaginationParams): Promise<Paginated<DepartmentRow>> {
    return this.repo.listByCompany(companyId, params);
  }

  async getForUser(companyId: number, id: number): Promise<DepartmentRow> {
    const dept = await this.repo.findById(id);
    if (!dept || dept.company_id !== companyId) {
      throw new NotFoundException('Department not found');
    }
    return dept;
  }

  async createForUser(principal: AuthPrincipal, input: DepartmentCreate) {
    const clean: DepartmentCreate = {
      ...input,
      name: validateName(input.name),
      acronym: optionalText(input.acronym, 'acronym', 50) ?? null,
    };
    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.create(principal.companyId, clean, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_DEPARTMENTS,
          operationId: OP_ADD,
          entityKey: after.id,
          description: `Department ${after.id} "${clean.name}" created by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: DepartmentPatch) {
    const clean: DepartmentPatch = { ...patch };
    if (patch.name !== undefined) clean.name = validateName(patch.name);
    const acronym = optionalText(patch.acronym, 'acronym', 50);
    if (acronym !== undefined) clean.acronym = acronym;

    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Department not found');
      }
      const after = await this.repo.update(id, clean, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_DEPARTMENTS,
          operationId: OP_EDIT,
          entityKey: id,
          description: `Department ${id} updated by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async discardForUser(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id, trx);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('Department not found');
      }
      if (before.status_id === STATUS_DISCARDED) return before;
      const after = await this.repo.update(id, { status_id: STATUS_DISCARDED }, before.version, trx);
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_DEPARTMENTS,
          operationId: OP_DISCARD,
          entityKey: id,
          description: `Department ${id} discarded by ${principal.username}`,
          before,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
