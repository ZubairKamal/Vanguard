import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { AccountRow, Database } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface AccountCreate {
  /** Chart-of-accounts code (legacy INACCODE). Optional — assigned max+1 when omitted. */
  id?: number;
  name: string;
  parent_type?: number | null;
  description?: string | null;
  is_debit_nature?: boolean | null;
}

export interface AccountPatch {
  name?: string;
  parent_type?: number | null;
  description?: string | null;
  is_debit_nature?: boolean | null;
  status_id?: number;
}

/** Thin Kysely repository for the chart of accounts (ACCHD -> accounts). */
@Injectable()
export class AccountsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<AccountRow>> {
    let query = this.db
      .selectFrom('accounts')
      .where('company_id', '=', companyId);
    let countQuery = this.db
      .selectFrom('accounts')
      .where('company_id', '=', companyId);

    if (params.q) {
      const pattern = `%${params.q}%`;
      const filter = sql<SqlBool>`(name ilike ${pattern} or id::text ilike ${pattern})`;
      query = query.where(filter);
      countQuery = countQuery.where(filter);
    }

    const [rows, count] = await Promise.all([
      query
        .selectAll()
        .orderBy('id')
        .limit(params.pageSize)
        .offset(params.offset)
        .execute(),
      countQuery.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow(),
    ]);

    return { data: rows, total: count.total, page: params.page, pageSize: params.pageSize };
  }

  findById(id: number, executor: Executor = this.db): Promise<AccountRow | undefined> {
    return executor
      .selectFrom('accounts')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
  }

  /** Next free account code — legacy INACCODE is a global manual PK. */
  async nextId(executor: Executor = this.db): Promise<number> {
    const row = await executor
      .selectFrom('accounts')
      .select(sql<number>`coalesce(max(id), 0) + 1`.as('next'))
      .executeTakeFirstOrThrow();
    return row.next;
  }

  async create(
    companyId: number,
    input: AccountCreate & { id: number },
    executor: Executor = this.db,
  ): Promise<AccountRow> {
    return executor
      .insertInto('accounts')
      .values({
        id: input.id,
        name: input.name,
        parent_type: input.parent_type ?? null,
        description: input.description ?? null,
        is_debit_nature: input.is_debit_nature ?? null,
        company_id: companyId,
        status_id: 10, // Entered
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: AccountPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<AccountRow | undefined> {
    return executor
      .updateTable('accounts')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.parent_type !== undefined ? { parent_type: patch.parent_type } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.is_debit_nature !== undefined
          ? { is_debit_nature: patch.is_debit_nature }
          : {}),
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
