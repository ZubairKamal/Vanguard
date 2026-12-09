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
import { SalesOrdersService } from './sales-orders.service';
import type { JobCardCreateInput } from './sales-orders.repository';

const OBJECT_JOB_CARDS = 540;

@ApiTags('sales-orders')
@Controller('sales-orders')
export class SalesOrdersController {
  constructor(private readonly orders: SalesOrdersService) {}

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
    return this.orders.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('sales', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.orders.getForUser(user.companyId, id);
  }

  /** One-click: Sales Order -> Job Card (stock checked inside the function). */
  @Post(':id/job-cards')
  @RequirePermissions('production', 'add')
  @AuditMeta(OBJECT_JOB_CARDS, 2)
  createJobCard(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Body() body: JobCardCreateInput,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.orders.createJobCardForUser(user, id, body, idempotencyKey(key, body));
  }
}
