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
import { ItemsService } from './items.service';
import type { ItemCreate, ItemPatch } from './items.repository';

const OBJECT_ITEMS = 131;

@ApiTags('items')
@Controller('items')
export class ItemsController {
  constructor(private readonly items: ItemsService) {}

  @Get()
  @RequirePermissions('inventory', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.items.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('inventory', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.items.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('inventory', 'add')
  @AuditMeta(OBJECT_ITEMS, 2)
  create(@Body() input: ItemCreate, @CurrentUser() user: AuthUser) {
    return this.items.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('inventory', 'edit')
  @AuditMeta(OBJECT_ITEMS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: ItemPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.items.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('inventory', 'delete')
  @AuditMeta(OBJECT_ITEMS, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.items.discardForUser(user, id);
  }
}
