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
import { CustomersService } from './customers.service';
import type { CustomerCreate, CustomerPatch } from './customers.repository';

const OBJECT_CUSTOMERS = 80;

@ApiTags('customers')
@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('masters', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.customers.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('masters', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.customers.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('masters', 'add')
  @AuditMeta(OBJECT_CUSTOMERS, 2)
  create(@Body() input: CustomerCreate, @CurrentUser() user: AuthUser) {
    return this.customers.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('masters', 'edit')
  @AuditMeta(OBJECT_CUSTOMERS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: CustomerPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.customers.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('masters', 'delete')
  @AuditMeta(OBJECT_CUSTOMERS, 5) // legacy discard semantics
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.customers.discardForUser(user, id);
  }
}
