import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BadRequestException } from '@nestjs/common';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { idempotencyKey } from '../common/idempotency';
import { ChallansService } from './challans.service';

const OBJECT_INVOICES = 390;

@ApiTags('delivery-challans')
@Controller('delivery-challans')
export class ChallansController {
  constructor(private readonly challans: ChallansService) {}

  @Get()
  @RequirePermissions('sales', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('status_id') statusId?: string,
  ) {
    const status_id = statusId === undefined ? undefined : Number(statusId);
    if (status_id !== undefined && !Number.isInteger(status_id)) {
      throw new BadRequestException('status_id must be an integer');
    }
    return this.challans.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('sales', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.challans.getForUser(user.companyId, id);
  }

  /** One-click conversion: Challan -> Invoice. */
  @Post(':id/convert')
  @RequirePermissions('sales', 'add')
  @AuditMeta(OBJECT_INVOICES, 2)
  convert(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') key?: string,
    @Body() body?: { idempotency_key?: string },
  ) {
    return this.challans.convertForUser(user, id, idempotencyKey(key, body));
  }
}
