import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { BadRequestException } from '@nestjs/common';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { idempotencyKey } from '../common/idempotency';
import { QuotationsService } from './quotations.service';
import type { QuotationCreate, QuotationPatch } from './quotations.repository';

const OBJECT_QUOTATIONS = 310;

@ApiTags('quotations')
@Controller('quotations')
export class QuotationsController {
  constructor(private readonly quotations: QuotationsService) {}

  @Get()
  @RequirePermissions('sales', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
    @Query('status_id') statusId?: string,
  ) {
    const status_id = statusId === undefined ? undefined : Number(statusId);
    if (status_id !== undefined && !Number.isInteger(status_id)) {
      throw new BadRequestException('status_id must be an integer');
    }
    return this.quotations.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize, q }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('sales', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.quotations.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('sales', 'add')
  @AuditMeta(OBJECT_QUOTATIONS, 2)
  create(
    @CurrentUser() user: AuthUser,
    @Body() body: QuotationCreate,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.quotations.createForUser(user, body, idempotencyKey(key, body));
  }

  @Patch(':id')
  @RequirePermissions('sales', 'edit')
  @AuditMeta(OBJECT_QUOTATIONS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Body() body: QuotationPatch,
  ) {
    return this.quotations.updateForUser(user, id, body);
  }

  /** One-click conversion: Quotation -> Sales Order. */
  @Post(':id/convert')
  @RequirePermissions('sales', 'add')
  @AuditMeta(OBJECT_QUOTATIONS, 2)
  convert(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') key?: string,
    @Body() body?: { idempotency_key?: string },
  ) {
    return this.quotations.convertForUser(user, id, idempotencyKey(key, body));
  }
}
