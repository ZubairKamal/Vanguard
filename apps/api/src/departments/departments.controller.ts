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
import { DepartmentsService } from './departments.service';
import type { DepartmentCreate, DepartmentPatch } from './departments.repository';

const OBJECT_DEPARTMENTS = 561;

@ApiTags('departments')
@Controller('departments')
export class DepartmentsController {
  constructor(private readonly departments: DepartmentsService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.departments.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('hr', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.departments.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_DEPARTMENTS, 2)
  create(@Body() input: DepartmentCreate, @CurrentUser() user: AuthUser) {
    return this.departments.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('hr', 'edit')
  @AuditMeta(OBJECT_DEPARTMENTS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: DepartmentPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.departments.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('hr', 'delete')
  @AuditMeta(OBJECT_DEPARTMENTS, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.departments.discardForUser(user, id);
  }
}
