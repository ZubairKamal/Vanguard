import { BadRequestException, Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import { ShiftSlabsRepository, type ShiftSlabInput } from './shift-slabs.repository';
import { Inject } from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';

const OBJECT_SHIFT_SLABS = 570; // objects.id 'Employee Slabs' (seed 0003)
const OP_EDIT = 3;
const OP_DELETE = 4;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

function validDate(value: unknown): value is string {
  return typeof value === 'string' && DATE_RE.test(value) && !Number.isNaN(Date.parse(value));
}

/** weekly_hours = DATEDIFF(HH, shift_in, shift_out) — legacy EMSLB rule. */
function computeWeeklyHours(shiftIn?: string | null, shiftOut?: string | null): number | null {
  if (!shiftIn || !shiftOut) return null;
  const a = new Date(`2000-01-01T${shiftIn}:00`);
  const b = new Date(`2000-01-01T${shiftOut}:00`);
  return Math.floor((b.getTime() - a.getTime()) / 3_600_000);
}

@Injectable()
export class ShiftSlabsService {
  constructor(
    private readonly repo: ShiftSlabsRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  /** Calendar view: slabs between two dates (defaults handled by caller). */
  listForUser(companyId: number, from: string, to: string) {
    if (!validDate(from) || !validDate(to) || from > to) {
      throw new BadRequestException('from/to must be YYYY-MM-DD with from <= to');
    }
    // `to` is inclusive — extend the exclusive upper bound by one day.
    const end = new Date(`${to}T00:00:00`);
    end.setDate(end.getDate() + 1);
    return this.repo.listRange(companyId, from, end.toISOString().slice(0, 10));
  }

  async upsertForUser(principal: AuthPrincipal, input: ShiftSlabInput) {
    if (!validDate(input.slab_date)) {
      throw new BadRequestException('slab_date must be YYYY-MM-DD');
    }
    for (const [field, v] of [['shift_in', input.shift_in], ['shift_out', input.shift_out]] as const) {
      if (v !== undefined && v !== null && !HHMM.test(v)) {
        throw new BadRequestException(`${field} must be HH:MM`);
      }
    }
    const weeklyHours = computeWeeklyHours(input.shift_in, input.shift_out);
    return this.db.transaction().execute(async (trx) => {
      const after = await this.repo.upsert(principal.companyId, input, weeklyHours, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SHIFT_SLABS,
          operationId: OP_EDIT, // upsert — edit when exists, add when new
          entityKey: 0,
          description: `Shift slab ${input.slab_date} saved by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }

  async removeForUser(principal: AuthPrincipal, slabDate: string) {
    if (!validDate(slabDate)) {
      throw new BadRequestException('slab_date must be YYYY-MM-DD');
    }
    return this.db.transaction().execute(async (trx) => {
      const result = await this.repo.remove(principal.companyId, slabDate, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_SHIFT_SLABS,
          operationId: OP_DELETE,
          entityKey: 0,
          description: `Shift slab ${slabDate} removed by ${principal.username}`,
        },
        trx,
      );
      return result;
    });
  }
}
