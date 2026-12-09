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
import { VendorsService } from './vendors.service';
import type { VendorCreate, VendorPatch } from './vendors.repository';

const OBJECT_VENDORS = 90;

@ApiTags('vendors')
@Controller('vendors')
export class VendorsController {
  constructor(private readonly vendors: VendorsService) {}

  @Get()
  @RequirePermissions('masters', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.vendors.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('masters', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vendors.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('masters', 'add')
  @AuditMeta(OBJECT_VENDORS, 2)
  create(@Body() input: VendorCreate, @CurrentUser() user: AuthUser) {
    return this.vendors.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('masters', 'edit')
  @AuditMeta(OBJECT_VENDORS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: VendorPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vendors.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('masters', 'delete')
  @AuditMeta(OBJECT_VENDORS, 5) // legacy discard semantics
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vendors.discardForUser(user, id);
  }
}
