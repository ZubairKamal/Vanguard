import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { CustomerRow, Database } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface CustomerCreate {
  acronym?: string | null;
  title?: string | null;
  name: string;
  address?: string | null;
  contact?: string | null;
  term_days?: number | null;
  gst_number?: string | null;
  ntn_number?: string | null;
  credit_limit?: string | null;
}

export interface CustomerPatch {
  acronym?: string | null;
  title?: string | null;
  name?: string;
  address?: string | null;
  contact?: string | null;
  term_days?: number | null;
  gst_number?: string | null;
  ntn_number?: string | null;
  credit_limit?: string | null;
  status_id?: number;
}

/** Thin Kysely repository for customers (CUSTM -> customers). */
@Injectable()
export class CustomersRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<CustomerRow>> {
    let query = this.db
      .selectFrom('customers')
      .where('company_id', '=', companyId);
    let countQuery = this.db
      .selectFrom('customers')
      .where('company_id', '=', companyId);

    if (params.q) {
      const pattern = `%${params.q}%`;
      const filter = sql<SqlBool>`(name ilike ${pattern} or acronym ilike ${pattern} or contact ilike ${pattern})`;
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

  findById(id: number, executor: Executor = this.db): Promise<CustomerRow | undefined> {
    return executor
      .selectFrom('customers')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
  }

  async create(
    companyId: number,
    input: CustomerCreate,
    executor: Executor = this.db,
  ): Promise<CustomerRow> {
    return executor
      .insertInto('customers')
      .values({
        acronym: input.acronym ?? null,
        title: input.title ?? null,
        name: input.name,
        address: input.address ?? null,
        contact: input.contact ?? null,
        term_days: input.term_days ?? null,
        gst_number: input.gst_number ?? null,
        ntn_number: input.ntn_number ?? null,
        credit_limit: input.credit_limit ?? null,
        company_id: companyId,
        status_id: 10, // Entered
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: CustomerPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<CustomerRow | undefined> {
    return executor
      .updateTable('customers')
      .set({
        ...(patch.acronym !== undefined ? { acronym: patch.acronym } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.contact !== undefined ? { contact: patch.contact } : {}),
        ...(patch.term_days !== undefined ? { term_days: patch.term_days } : {}),
        ...(patch.gst_number !== undefined ? { gst_number: patch.gst_number } : {}),
        ...(patch.ntn_number !== undefined ? { ntn_number: patch.ntn_number } : {}),
        ...(patch.credit_limit !== undefined ? { credit_limit: patch.credit_limit } : {}),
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
