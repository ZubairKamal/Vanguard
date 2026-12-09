import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { LoansService } from './loans.service';
import type { EmployeeLoanCreate, EmployeeLoanPatch } from './loans.repository';

const OBJECT_LOANS = 562;

@ApiTags('employee-loans')
@Controller('employee-loans')
export class LoansController {
  constructor(private readonly loans: LoansService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('employee_id') employeeId?: string,
  ) {
    const empId = employeeId !== undefined ? Number(employeeId) : undefined;
    return this.loans.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(empId !== undefined && Number.isInteger(empId) ? { employeeId: empId } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('hr', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.loans.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_LOANS, 2)
  create(@Body() input: EmployeeLoanCreate, @CurrentUser() user: AuthUser) {
    return this.loans.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('hr', 'edit')
  @AuditMeta(OBJECT_LOANS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: EmployeeLoanPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.loans.updateForUser(user, id, patch);
  }

  @Post(':id/installments')
  @RequirePermissions('hr', 'edit')
  @AuditMeta(OBJECT_LOANS, 3)
  payInstallment(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.loans.payInstallmentForUser(user, id);
  }

  @Delete(':id')
  @RequirePermissions('hr', 'delete')
  @AuditMeta(OBJECT_LOANS, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.loans.discardForUser(user, id);
  }
}
