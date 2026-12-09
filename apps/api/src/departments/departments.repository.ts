import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, DepartmentRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface DepartmentCreate {
  acronym?: string | null;
  name: string;
}

export interface DepartmentPatch {
  acronym?: string | null;
  name?: string;
  status_id?: number;
}

/** Thin Kysely repository for departments (DEPTT -> departments). */
@Injectable()
export class DepartmentsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<DepartmentRow>> {
    let query = this.db.selectFrom('departments').where('company_id', '=', companyId);
    let countQuery = this.db.selectFrom('departments').where('company_id', '=', companyId);
    if (params.q) {
      const pattern = `%${params.q}%`;
      const filter = sql<SqlBool>`(name ilike ${pattern} or acronym ilike ${pattern})`;
      query = query.where(filter);
      countQuery = countQuery.where(filter);
    }
    const [rows, count] = await Promise.all([
      query.selectAll().orderBy('id').limit(params.pageSize).offset(params.offset).execute(),
      countQuery.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow(),
    ]);
    return { data: rows, total: count.total, page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<DepartmentRow | undefined> {
    return executor.selectFrom('departments').selectAll().where('id', '=', id).executeTakeFirst();
  }

  async create(
    companyId: number,
    input: DepartmentCreate,
    executor: Executor = this.db,
  ): Promise<DepartmentRow> {
    // departments.id is a manual PK (legacy DEPTT.INDPCODE) — auto-assign max+1.
    const next = await executor
      .selectFrom('departments')
      .select(sql<number>`coalesce(max(id), 0) + 1`.as('next_id'))
      .executeTakeFirstOrThrow();
    return executor
      .insertInto('departments')
      .values({
        id: next.next_id,
        acronym: input.acronym ?? null,
        name: input.name,
        company_id: companyId,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async update(
    id: number,
    patch: DepartmentPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<DepartmentRow | undefined> {
    return executor
      .updateTable('departments')
      .set({
        ...(patch.acronym !== undefined ? { acronym: patch.acronym } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.status_id !== undefined ? { status_id: patch.status_id } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();
  }
}
