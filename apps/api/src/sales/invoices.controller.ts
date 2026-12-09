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
import { InvoicesService } from './invoices.service';

const OBJECT_INVOICES = 390;

@ApiTags('invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly invoices: InvoicesService) {}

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
    return this.invoices.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('sales', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.invoices.getForUser(user.companyId, id);
  }

  /** Post: writes ledger journal + stock issue in one transaction. */
  @Post(':id/post')
  @RequirePermissions('sales', 'approve')
  @AuditMeta(OBJECT_INVOICES, 11)
  post(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') key?: string,
    @Body() body?: { idempotency_key?: string },
  ) {
    return this.invoices.postForUser(user, id, idempotencyKey(key, body));
  }
}
