import { Body, Controller, Delete, Get, Post, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { ShiftSlabsService } from './shift-slabs.service';
import type { ShiftSlabInput } from './shift-slabs.repository';

const OBJECT_SHIFT_SLABS = 570;

@ApiTags('shift-slabs')
@Controller('shift-slabs')
export class ShiftSlabsController {
  constructor(private readonly slabs: ShiftSlabsService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    const today = new Date().toISOString().slice(0, 10);
    return this.slabs.listForUser(user.companyId, from ?? today.slice(0, 8) + '01', to ?? today);
  }

  @Post()
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_SHIFT_SLABS, 2)
  upsert(@Body() input: ShiftSlabInput, @CurrentUser() user: AuthUser) {
    return this.slabs.upsertForUser(user, input);
  }

  @Delete()
  @RequirePermissions('hr', 'delete')
  @AuditMeta(OBJECT_SHIFT_SLABS, 4)
  remove(@Query('date') date: string, @CurrentUser() user: AuthUser) {
    return this.slabs.removeForUser(user, date);
  }
}
