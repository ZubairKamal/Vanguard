import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { CompanyRow, Database } from '@vanguard/db';

export interface CompanyPatch {
  name?: string;
  gst_number?: string | null;
  ntn_number?: string | null;
  address?: string | null;
  contact?: string | null;
}

/** Thin Kysely repository for companies — all queries are company-scoped. */
@Injectable()
export class CompaniesRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  findById(id: number): Promise<CompanyRow | undefined> {
    return this.db
      .selectFrom('companies')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst();
  }

  /** Optimistic-locked update; returns undefined on version conflict.
   *  (companies.id IS the tenant id — scoping is enforced by the service.) */
  async update(
    id: number,
    patch: CompanyPatch,
    expectedVersion: number,
    trx?: Transaction<Database>,
  ): Promise<CompanyRow | undefined> {
    const executor = trx ?? this.db;
    return executor
      .updateTable('companies')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.gst_number !== undefined ? { gst_number: patch.gst_number } : {}),
        ...(patch.ntn_number !== undefined ? { ntn_number: patch.ntn_number } : {}),
        ...(patch.address !== undefined ? { address: patch.address } : {}),
        ...(patch.contact !== undefined ? { contact: patch.contact } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();
  }
}
