import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { LedgerService } from './ledger.service';

const OBJECT_PERIODS = 65;

@ApiTags('ledger')
@Controller('ledger')
export class LedgerController {
  constructor(private readonly ledger: LedgerService) {}

  @Get('trial-balance')
  @RequirePermissions('accounts', 'view')
  trialBalance(
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.ledger.trialBalance(user.companyId, from, to);
  }

  @Get('accounts/:accountId')
  @RequirePermissions('accounts', 'view')
  accountLedger(
    @Param('accountId', ParseIntPipe) accountId: number,
    @CurrentUser() user: AuthUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.ledger.accountLedger(user.companyId, accountId, from, to);
  }

  @Get('balances')
  @RequirePermissions('accounts', 'view')
  balances(@CurrentUser() user: AuthUser) {
    return this.ledger.listBalances(user.companyId);
  }

  @Get('periods')
  @RequirePermissions('accounts', 'view')
  periods(@CurrentUser() user: AuthUser) {
    return this.ledger.listPeriods(user.companyId);
  }

  @Post('periods/close')
  @RequirePermissions('accounts', 'edit')
  @AuditMeta(OBJECT_PERIODS, 3)
  closePeriod(
    @Body() body: { year?: number; month?: number },
    @CurrentUser() user: AuthUser,
  ) {
    const { year, month } = body ?? {};
    if (year === undefined || month === undefined) {
      throw new BadRequestException('year and month are required');
    }
    return this.ledger.closePeriod(user, year, month);
  }
}
