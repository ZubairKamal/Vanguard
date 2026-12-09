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
import { VouchersService } from './vouchers.service';
import type { VoucherCreate, VoucherPatch } from './vouchers.repository';

const OBJECT_VOUCHERS = 61;

@ApiTags('vouchers')
@Controller('vouchers')
export class VouchersController {
  constructor(private readonly vouchers: VouchersService) {}

  @Get()
  @RequirePermissions('accounts', 'view')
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
    return this.vouchers.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize, q }),
      ...(status_id !== undefined ? { status_id } : {}),
    });
  }

  @Get(':id')
  @RequirePermissions('accounts', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vouchers.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('accounts', 'add')
  @AuditMeta(OBJECT_VOUCHERS, 2)
  create(
    @Body() input: VoucherCreate & { idempotency_key?: string },
    @Headers('idempotency-key') headerKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vouchers.createForUser(user, input, idempotencyKey(headerKey, input));
  }

  @Patch(':id')
  @RequirePermissions('accounts', 'edit')
  @AuditMeta(OBJECT_VOUCHERS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: VoucherPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.vouchers.updateForUser(user, id, patch);
  }

  // Workflow transitions. 'post' reuses the APPROVE grant — posting is the
  // final approval step into the ledger (no separate POST operation code).
  @Post(':id/approve')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_VOUCHERS, 7)
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vouchers.approve(user, id);
  }

  @Post(':id/post')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_VOUCHERS, 11)
  post(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vouchers.post(user, id);
  }

  @Post(':id/reverse')
  @RequirePermissions('accounts', 'reverse')
  @AuditMeta(OBJECT_VOUCHERS, 8)
  reverse(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vouchers.reverse(user, id);
  }

  @Post(':id/discard')
  @RequirePermissions('accounts', 'discard')
  @AuditMeta(OBJECT_VOUCHERS, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.vouchers.discard(user, id);
  }
}
