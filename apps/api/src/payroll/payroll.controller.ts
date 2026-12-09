import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { PayrollService } from './payroll.service';

const OBJECT_PAYROLL = 591;

@ApiTags('payroll')
@Controller('payroll')
export class PayrollController {
  constructor(private readonly payroll: PayrollService) {}

  @Get()
  @RequirePermissions('hr', 'view')
  list(@CurrentUser() user: AuthUser) {
    return this.payroll.listForUser(user.companyId);
  }

  /** Generate (or fetch) the draft run for a month — must precede :id. */
  @Post('generate')
  @RequirePermissions('hr', 'add')
  @AuditMeta(OBJECT_PAYROLL, 2)
  generate(@Body() body: { month?: string }, @CurrentUser() user: AuthUser) {
    return this.payroll.generateForUser(user, body.month ?? '');
  }

  @Get(':id')
  @RequirePermissions('hr', 'view')
  detail(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.payroll.detailForUser(user.companyId, id);
  }

  @Post(':id/approve')
  @RequirePermissions('hr', 'approve')
  @AuditMeta(OBJECT_PAYROLL, 7)
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.payroll.approveForUser(user, id);
  }

  @Post(':id/post')
  @RequirePermissions('hr', 'approve')
  @AuditMeta(OBJECT_PAYROLL, 11)
  post(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { account_id?: number; pay_date?: string },
    @CurrentUser() user: AuthUser,
  ) {
    return this.payroll.postForUser(user, id, body.account_id ?? 0, body.pay_date ?? '');
  }

  @Post(':id/reverse')
  @RequirePermissions('hr', 'reverse')
  @AuditMeta(OBJECT_PAYROLL, 8)
  reverse(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.payroll.reverseForUser(user, id);
  }

  @Delete(':id')
  @RequirePermissions('hr', 'delete')
  @AuditMeta(OBJECT_PAYROLL, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.payroll.discardForUser(user, id);
  }
}
