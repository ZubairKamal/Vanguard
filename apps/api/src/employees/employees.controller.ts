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
import { EmployeesService } from './employees.service';
import type { EmployeeCreate, EmployeePatch } from './employees.repository';

const OBJECT_EMPLOYEES = 560;

@ApiTags('employees')
@Controller('employees')
export class EmployeesController {
  constructor(private readonly employees: EmployeesService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.employees.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  /** Lookup list for forms — must precede :id. */
  @Get('types')
  @RequirePermissions('hr', 'view')
  types() {
    return this.employees.types();
  }

  @Get(':id')
  @RequirePermissions('hr', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.employees.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_EMPLOYEES, 2)
  create(@Body() input: EmployeeCreate, @CurrentUser() user: AuthUser) {
    return this.employees.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('hr', 'edit')
  @AuditMeta(OBJECT_EMPLOYEES, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: EmployeePatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.employees.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('hr', 'delete')
  @AuditMeta(OBJECT_EMPLOYEES, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.employees.discardForUser(user, id);
  }
}
