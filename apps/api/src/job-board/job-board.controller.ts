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
} from '@nestjs/common';
import { AuditMeta, CurrentUser, RequirePermissions, type AuthPrincipal } from '../common/decorators';
import { idempotencyKey } from '../common/idempotency';
import { JobBoardService, OBJ, OP } from './job-board.service';

@Controller()
export class JobBoardController {
  constructor(private readonly service: JobBoardService) {}

  @Get('job-board')
  @RequirePermissions('production', 'view')
  board(@CurrentUser() user: AuthPrincipal) {
    return this.service.board(user.companyId);
  }

  @Patch('job-cards/:id/stage')
  @RequirePermissions('production', 'edit')
  setStage(
    @CurrentUser() user: AuthPrincipal,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { stage?: string },
  ) {
    return this.service.setStage(user, id, body?.stage ?? '');
  }

  @Get('job-cards/:id/delays')
  @RequirePermissions('production', 'view')
  listDelays(@CurrentUser() user: AuthPrincipal, @Param('id', ParseIntPipe) id: number) {
    return this.service.listDelays(id, user.companyId);
  }

  @Post('job-cards/:id/delays')
  @RequirePermissions('production', 'add')
  @AuditMeta(OBJ.jobDelays, OP.add)
  async addDelay(
    @CurrentUser() user: AuthPrincipal,
    @Param('id', ParseIntPipe) id: number,
    @Body()
    body: {
      delay_reason_id?: number;
      start_date?: string | null;
      end_date?: string | null;
      remarks?: string | null;
      idempotency_key?: string;
    },
    @Headers('idempotency-key') headerKey?: string,
  ) {
    if (typeof body?.delay_reason_id !== 'number') {
      throw new BadRequestException('delay_reason_id is required');
    }
    return this.service.addDelay(
      user,
      id,
      {
        delay_reason_id: body.delay_reason_id,
        start_date: body.start_date ?? null,
        end_date: body.end_date ?? null,
        remarks: body.remarks ?? null,
      },
      idempotencyKey(headerKey, body),
    );
  }

  @Get('delay-reasons')
  @RequirePermissions('production', 'view')
  delayReasons() {
    return this.service.listDelayReasons();
  }

  @Post('delay-reasons')
  @RequirePermissions('production', 'add')
  @AuditMeta(OBJ.delayReasons, OP.add)
  createDelayReason(@CurrentUser() user: AuthPrincipal, @Body() body: { description?: string }) {
    return this.service.createDelayReason(user, body?.description ?? '');
  }

  @Patch('delay-reasons/:id')
  @RequirePermissions('production', 'edit')
  @AuditMeta(OBJ.delayReasons, OP.edit)
  updateDelayReason(
    @CurrentUser() user: AuthPrincipal,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { description?: string },
  ) {
    return this.service.updateDelayReason(user, id, body?.description ?? '');
  }

  @Get('notifications')
  @RequirePermissions('production', 'view')
  notifications(@CurrentUser() user: AuthPrincipal) {
    return this.service.listNotifications(user.companyId);
  }

  @Get('notifications/unread-count')
  @RequirePermissions('production', 'view')
  unreadCount(@CurrentUser() user: AuthPrincipal) {
    return this.service.unreadCount(user.companyId);
  }

  @Post('notifications/read-all')
  @RequirePermissions('production', 'view')
  markAllRead(@CurrentUser() user: AuthPrincipal) {
    return this.service.markAllRead(user);
  }

  @Post('notifications/:id/read')
  @RequirePermissions('production', 'view')
  markRead(@CurrentUser() user: AuthPrincipal, @Param('id', ParseIntPipe) id: number) {
    return this.service.markRead(user, id);
  }
}

