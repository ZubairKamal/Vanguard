import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { AttendanceService } from './attendance.service';
import type { AttendanceCreate } from './attendance.repository';

const OBJECT_ATTENDANCE = 580;

@ApiTags('attendance')
@Controller('attendance')
export class AttendanceController {
  constructor(private readonly attendance: AttendanceService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employee_id') employeeId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const empId = employeeId !== undefined ? Number(employeeId) : undefined;
    return this.attendance.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(empId !== undefined && Number.isInteger(empId) ? { employeeId: empId } : {}),
      ...(from ? { from } : {}),
      ...(to ? { to } : {}),
    });
  }

  @Post()
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_ATTENDANCE, 2)
  punch(@Body() input: AttendanceCreate, @CurrentUser() user: AuthUser) {
    return this.attendance.punchForUser(user, input);
  }
}
