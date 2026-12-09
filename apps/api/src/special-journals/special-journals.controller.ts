import {
  BadRequestException,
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
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { idempotencyKey } from '../common/idempotency';
import { SpecialJournalsService } from './special-journals.service';
import type {
  SpecialJournalCreate,
  SpecialJournalPatch,
} from './special-journals.repository';

const OBJECT_SPECIAL_JOURNALS = 63;

@ApiTags('special-journals')
@Controller('special-journals')
export class SpecialJournalsController {
  constructor(private readonly journals: SpecialJournalsService) {}

  @Get()
  @RequirePermissions('accounts', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
    @Query('status_id') statusId?: string,
    @Query('voucher_type_id') voucherTypeId?: string,
  ) {
    const num = (v?: string) => (v === undefined ? undefined : Number(v));
    const status_id = num(statusId);
    const voucher_type_id = num(voucherTypeId);
    for (const [name, v] of [['status_id', status_id], ['voucher_type_id', voucher_type_id]] as const) {
      if (v !== undefined && !Number.isInteger(v)) {
        throw new BadRequestException(`${name} must be an integer`);
      }
    }
    return this.journals.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize, q }),
      ...(status_id !== undefined ? { status_id } : {}),
      ...(voucher_type_id !== undefined ? { voucher_type_id } : {}),
    });
  }

  @Get('aging')
  @RequirePermissions('accounts', 'view')
  aging(
    @CurrentUser() user: AuthUser,
    @Query('voucher_type_id') voucherTypeId?: string,
    @Query('as_of') asOf?: string,
  ) {
    const vt = Number(voucherTypeId);
    if (!Number.isInteger(vt)) {
      throw new BadRequestException('voucher_type_id is required (11 payable, 12 receivable)');
    }
    return this.journals.agingForUser(user.companyId, vt, asOf);
  }

  @Get('overdue')
  @RequirePermissions('accounts', 'view')
  overdue(
    @CurrentUser() user: AuthUser,
    @Query('voucher_type_id') voucherTypeId?: string,
  ) {
    const vt = voucherTypeId === undefined ? undefined : Number(voucherTypeId);
    if (vt !== undefined && !Number.isInteger(vt)) {
      throw new BadRequestException('voucher_type_id must be an integer');
    }
    return this.journals.overdueForUser(user.companyId, vt);
  }

  @Get(':id')
  @RequirePermissions('accounts', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('accounts', 'add')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 2)
  create(
    @Body() input: SpecialJournalCreate & { idempotency_key?: string },
    @Headers('idempotency-key') headerKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journals.createForUser(user, input, idempotencyKey(headerKey, input));
  }

  @Patch(':id')
  @RequirePermissions('accounts', 'edit')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: SpecialJournalPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journals.updateForUser(user, id, patch);
  }

  @Post(':id/approve')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 7)
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.approve(user, id);
  }

  @Post(':id/post')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 11)
  post(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.post(user, id);
  }

  @Post(':id/reverse')
  @RequirePermissions('accounts', 'reverse')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 8)
  reverse(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.reverse(user, id);
  }

  @Post(':id/discard')
  @RequirePermissions('accounts', 'discard')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.discard(user, id);
  }

  // ---------- receivables / payables ---------------------------------------

  @Get(':id/payments')
  @RequirePermissions('accounts', 'view')
  payments(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.listPayments(user.companyId, id);
  }

  @Post(':id/payments')
  @RequirePermissions('accounts', 'add')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 2)
  pay(
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      amount?: string;
      account_id?: number;
      payment_date?: string;
      description?: string | null;
      idempotency_key?: string;
    },
    @Headers('idempotency-key') headerKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journals.payForUser(
      user,
      id,
      {
        amount: body?.amount,
        account_id: body?.account_id,
        payment_date: body?.payment_date,
        description: body?.description ?? null,
      },
      idempotencyKey(headerKey, body),
    );
  }

  @Post('payments/:paymentId/reverse')
  @RequirePermissions('accounts', 'reverse')
  @AuditMeta(OBJECT_SPECIAL_JOURNALS, 8)
  reversePayment(@Param('paymentId', ParseIntPipe) paymentId: number, @CurrentUser() user: AuthUser) {
    return this.journals.reversePaymentForUser(user, paymentId);
  }
}
