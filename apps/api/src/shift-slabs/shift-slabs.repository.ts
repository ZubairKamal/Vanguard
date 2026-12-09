import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, ShiftSlabRow } from '@vanguard/db';

type Executor = Kysely<Database> | Transaction<Database>;

export interface ShiftSlabInput {
  slab_date: string; // YYYY-MM-DD
  shift_in?: string | null; // HH:MM
  shift_out?: string | null; // HH:MM
  is_off_day?: boolean;
}

/** Kysely repository for the daily shift-slab calendar (EMSLB -> shift_slabs). */
@Injectable()
export class ShiftSlabsRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  listRange(
    companyId: number,
    from: string,
    to: string,
    executor: Executor = this.db,
  ): Promise<ShiftSlabRow[]> {
    return executor
      .selectFrom('shift_slabs')
      .selectAll()
      .where('company_id', '=', companyId)
      .where('slab_date', '>=', new Date(`${from}T00:00:00`))
      .where('slab_date', '<', new Date(`${to}T00:00:00`))
      .orderBy('slab_date')
      .execute();
  }

  /** Upsert on (slab_date, company_id); weekly_hours is computed by caller. */
  async upsert(
    companyId: number,
    input: ShiftSlabInput,
    weeklyHours: number | null,
    executor: Executor = this.db,
  ): Promise<ShiftSlabRow> {
    const shiftIn = input.shift_in ? new Date(`${input.slab_date}T${input.shift_in}:00`) : null;
    const shiftOut = input.shift_out ? new Date(`${input.slab_date}T${input.shift_out}:00`) : null;
    const isOff = input.is_off_day ?? false;
    return executor
      .insertInto('shift_slabs')
      .values({
        slab_date: new Date(`${input.slab_date}T00:00:00`),
        shift_in: shiftIn,
        shift_out: shiftOut,
        weekly_hours: weeklyHours,
        is_off_day: isOff,
        company_id: companyId,
      })
      .onConflict((oc) =>
        oc.columns(['slab_date', 'company_id']).doUpdateSet({
          shift_in: shiftIn,
          shift_out: shiftOut,
          weekly_hours: weeklyHours,
          is_off_day: isOff,
          version: sql`shift_slabs.version + 1`,
          updated_at: new Date(),
        }),
      )
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async remove(companyId: number, slabDate: string, executor: Executor = this.db) {
    return executor
      .deleteFrom('shift_slabs')
      .where('company_id', '=', companyId)
      .where('slab_date', '=', new Date(`${slabDate}T00:00:00`))
      .executeTakeFirst();
  }
}
