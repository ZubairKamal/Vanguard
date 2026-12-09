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
import { JobCardsService } from './job-cards.service';

const OBJECT_CHALLANS = 360;

@ApiTags('job-cards')
@Controller('job-cards')
export class JobCardsController {
  constructor(private readonly jobCards: JobCardsService) {}

  @Get()
  @RequirePermissions('production', 'view')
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
    return this.jobCards.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('production', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.jobCards.getForUser(user.companyId, id);
  }

  /** One-click conversion: Job Card -> Delivery Challan. */
  @Post(':id/convert')
  @RequirePermissions('sales', 'add')
  @AuditMeta(OBJECT_CHALLANS, 2)
  convert(
    @Param('id', ParseIntPipe) id: number,
    @CurrentUser() user: AuthUser,
    @Headers('idempotency-key') key?: string,
    @Body() body?: { idempotency_key?: string },
  ) {
    return this.jobCards.convertForUser(user, id, idempotencyKey(key, body));
  }
}
