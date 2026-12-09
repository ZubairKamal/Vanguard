import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams, Paginated } from '../common/pagination';
import { AuditService } from '../common/audit.service';
import { mapDbError } from '../common/db-errors';
import {
  AttendanceRepository,
  type AttendanceCreate,
  type AttendanceListRow,
} from './attendance.repository';

const OBJECT_ATTENDANCE = 580; // objects.id 'Attendance' (seed 0003)
const OP_ADD = 2;
const PUNCH_TYPES = new Set([1, 2, 3, 4, 5]);

@Injectable()
export class AttendanceService {
  constructor(
    private readonly repo: AttendanceRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(
    companyId: number,
    params: PaginationParams & { employeeId?: number; from?: string; to?: string },
  ): Promise<Paginated<AttendanceListRow>> {
    return this.repo.list(companyId, params);
  }

  /** Record one punch. attendance_date derives from punch_time (local date). */
  async punchForUser(principal: AuthPrincipal, input: AttendanceCreate) {
    if (!PUNCH_TYPES.has(input.punch_type)) {
      throw new BadRequestException('punch_type must be 1 (in), 2 (out), 3 (night), 4 (off-day in) or 5 (off-day out)');
    }
    const punchTime = new Date(input.punch_time);
    if (Number.isNaN(punchTime.getTime())) {
      throw new BadRequestException('punch_time must be an ISO timestamp');
    }
    const attendanceDate = new Date(punchTime.getFullYear(), punchTime.getMonth(), punchTime.getDate());

    return this.db.transaction().execute(async (trx) => {
      const emp = await trx
        .selectFrom('employees')
        .select(['id', 'company_id'])
        .where('id', '=', input.employee_id)
        .executeTakeFirst();
      if (!emp || emp.company_id !== principal.companyId) {
        throw new NotFoundException('Employee not found');
      }
      const after = await this.repo
        .create(principal.companyId, { ...input, punch_time: punchTime.toISOString(), attendance_date: attendanceDate }, trx)
        .catch(mapDbError); // 23505 -> duplicate punch = ConflictException
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ATTENDANCE,
          operationId: OP_ADD,
          entityKey: 0,
          description: `Attendance punch type ${input.punch_type} for employee ${input.employee_id} by ${principal.username}`,
          after,
        },
        trx,
      );
      return after;
    });
  }
}
