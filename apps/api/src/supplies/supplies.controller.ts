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
import { SuppliesService } from './supplies.service';
import type { SupplyCreate, SupplyPatch } from './supplies.repository';

const OBJECT_SUPPLIES = 132;

@ApiTags('supplies')
@Controller('supplies')
export class SuppliesController {
  constructor(private readonly supplies: SuppliesService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.supplies.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.supplies.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('inventory', 'add')
  @AuditMeta(OBJECT_SUPPLIES, 2)
  create(@Body() input: SupplyCreate, @CurrentUser() user: AuthUser) {
    return this.supplies.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('inventory', 'edit')
  @AuditMeta(OBJECT_SUPPLIES, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: SupplyPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.supplies.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('inventory', 'delete')
  @AuditMeta(OBJECT_SUPPLIES, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.supplies.discardForUser(user, id);
  }
}
