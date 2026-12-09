import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { CurrentUser, RequirePermissions } from '../common/decorators';
import { parsePagination } from '../common/pagination';
import { WhatsAppService } from './whatsapp.service';

@ApiTags('whatsapp')
@Controller('whatsapp')
export class WhatsAppController {
  constructor(private readonly whatsapp: WhatsAppService) {}

  // ---- templates -----------------------------------------------------------

  @Get('templates')
  @RequirePermissions('sales', 'view')
  templates(@CurrentUser() user: AuthUser) {
    return this.whatsapp.listTemplates(user.companyId);
  }

  @Put('templates/:id')
  @RequirePermissions('sales', 'edit')
  updateTemplate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; body?: string; is_active?: boolean },
    @CurrentUser() user: AuthUser,
  ) {
    return this.whatsapp.updateTemplate(user.companyId, id, body ?? {});
  }

  // ---- customer opt-ins ----------------------------------------------------

  @Get('customers')
  @RequirePermissions('sales', 'view')
  optIns(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.whatsapp.listOptIns(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Put('customers/:id/opt-in')
  @RequirePermissions('sales', 'edit')
  setOptIn(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { opt_in?: boolean; phone?: string | null },
    @CurrentUser() user: AuthUser,
  ) {
    return this.whatsapp.setOptIn(user.companyId, id, body ?? {});
  }

  // ---- send log ------------------------------------------------------------

  @Get('messages')
  @RequirePermissions('sales', 'view')
  messages(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('kind') kind?: string,
    @Query('status') status?: string,
    @Query('customer_id') customerId?: string,
  ) {
    const params = parsePagination({ page, pageSize });
    const cid = customerId === undefined ? undefined : Number(customerId);
    return this.whatsapp.listMessages(user.companyId, {
      ...params,
      kind,
      status,
      customerId: Number.isInteger(cid) ? cid : undefined,
    });
  }

  @Post('messages/:id/retry')
  @RequirePermissions('sales', 'edit')
  retry(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.whatsapp.retryMessage(user.companyId, id);
  }

  @Post('scan')
  @RequirePermissions('sales', 'edit')
  scan() {
    return this.whatsapp.scanAndQueue();
  }
}
