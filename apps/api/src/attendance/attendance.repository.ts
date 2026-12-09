import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { AttendanceRow, Database } from '@vanguard/db';
import type { PaginationParams, Paginated } from '../common/pagination';

type Executor = Kysely<Database> | Transaction<Database>;

export interface AttendanceListRow extends AttendanceRow {
  employee_name: string | null;
  employee_acronym: string | null;
}

export interface AttendanceCreate {
  employee_id: number;
  punch_time: string; // ISO timestamp
  punch_type: number; // 1 in, 2 out, 3 night, 4 off-day in, 5 off-day out
}

/** Kysely repository for punch records (ATTND -> attendance). */
@Injectable()
export class AttendanceRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async list(
    companyId: number,
    params: PaginationParams & { employeeId?: number; from?: string; to?: string },
    executor: Executor = this.db,
  ): Promise<Paginated<AttendanceListRow>> {
    let query = executor
      .selectFrom('attendance as a')
      .innerJoin('employees as e', 'e.id', 'a.employee_id')
      .where('a.company_id', '=', companyId)
      .selectAll('a')
      .select(['e.name as employee_name', 'e.acronym as employee_acronym']);
    let countQuery = executor
      .selectFrom('attendance')
      .where('company_id', '=', companyId);

    if (params.employeeId !== undefined) {
      query = query.where('a.employee_id', '=', params.employeeId);
      countQuery = countQuery.where('employee_id', '=', params.employeeId);
    }
    if (params.from) {
      query = query.where('a.attendance_date', '>=', new Date(`${params.from}T00:00:00`));
      countQuery = countQuery.where('attendance_date', '>=', new Date(`${params.from}T00:00:00`));
    }
    if (params.to) {
      const end = new Date(`${params.to}T00:00:00`);
      end.setDate(end.getDate() + 1);
      query = query.where('a.attendance_date', '<', end);
      countQuery = countQuery.where('attendance_date', '<', end);
    }

    const [rows, count] = await Promise.all([
      query.orderBy('a.attendance_date', 'desc').orderBy('a.punch_time').limit(params.pageSize).offset(params.offset).execute(),
      countQuery.select(sql<number>`count(*)::int`.as('total')).executeTakeFirstOrThrow(),
    ]);
    return { data: rows as AttendanceListRow[], total: count.total, page: params.page, pageSize: params.pageSize };
  }

  async create(
    companyId: number,
    input: AttendanceCreate & { attendance_date: Date },
    executor: Executor = this.db,
  ): Promise<AttendanceRow> {
    return executor
      .insertInto('attendance')
      .values({
        employee_id: input.employee_id,
        attendance_date: input.attendance_date,
        punch_time: new Date(input.punch_time),
        punch_type: input.punch_type,
        company_id: companyId,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }
}
