import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type SqlBool, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, VendorRow } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface VendorCreate {
  acronym?: string | null;
  title?: string | null;
  name: string;
  address?: string | null;
  term_days?: number | null;
  /** numeric(19,4) — pass a decimal string, never a float computation. */
  rate?: string | null;
}

export interface VendorPatch {
  acronym?: string | null;
  title?: string | null;
  name?: string;
  address?: string | null;
  term_days?: number | null;
  rate?: string | null;
  status_id?: number;
}

/** Thin Kysely repository for vendors (VENDR -> vendors). */
@Injectable()
export class VendorsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async listByCompany(
    companyId: number,
    params: PaginationParams,
  ): Promise<Paginated<VendorRow>> {
    let query = this.db
      .selectFrom('vendors')
      .where('company_id', '=', companyId);
    let countQuery = this.db
      .selectFrom('vendors')
      .where('company_id', '=', companyId);

    if (params.q) {
      const pattern = `%${params.q}%`;
      const filter = sql<SqlBool>`(name ilike ${pattern} or acronym ilike ${pattern})`;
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

  findById(id: number, executor: Executor = this.db): Promise<VendorRow | undefined> {
    return executor
      .selectFrom('vendors')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
  }

  async create(
    companyId: number,
    input: VendorCreate,
    executor: Executor = this.db,
  ): Promise<VendorRow> {
    return executor
      .insertInto('vendors')
      .values({
        acronym: input.acronym ?? null,
        title: input.title ?? null,
        name: input.name,
        address: input.address ?? null,
        term_days: input.term_days ?? null,
        rate: input.rate ?? null,
        company_id: companyId,
        status_id: 10, // Entered
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: VendorPatch,
    expectedVersion: number,
    executor: Executor = this.db,
  ): Promise<VendorRow | undefined> {
    return executor
      .updateTable('vendors')
      .set({
        ...(patch.acronym !== undefined ? { acronym: patch.acronym } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.term_days !== undefined ? { term_days: patch.term_days } : {}),
        ...(patch.rate !== undefined ? { rate: patch.rate } : {}),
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
