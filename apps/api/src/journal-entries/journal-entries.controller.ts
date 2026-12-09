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
import { JournalEntriesService } from './journal-entries.service';
import type {
  JournalDocumentCreate,
  JournalPairPatch,
} from './journal-entries.repository';

const OBJECT_JOURNAL_ENTRIES = 62;

@ApiTags('journal-entries')
@Controller('journal-entries')
export class JournalEntriesController {
  constructor(private readonly journals: JournalEntriesService) {}

  @Get()
  @RequirePermissions('accounts', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
    @Query('status_id') statusId?: string,
    @Query('pair') pair?: string,
  ) {
    const status_id = statusId === undefined ? undefined : Number(statusId);
    if (status_id !== undefined && !Number.isInteger(status_id)) {
      throw new BadRequestException('status_id must be an integer');
    }
    return this.journals.listForUser(user.companyId, {
      ...parsePagination({ page, pageSize, q }),
      ...(status_id !== undefined ? { status_id } : {}),
      ...(pair ? { pair } : {}),
    });
  }

  /** Returns all legs of the document containing leg :id. */
  @Get(':id')
  @RequirePermissions('accounts', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('accounts', 'add')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 2)
  create(
    @Body() input: JournalDocumentCreate & { idempotency_key?: string },
    @Headers('idempotency-key') headerKey: string | undefined,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journals.createForUser(user, input, idempotencyKey(headerKey, input));
  }

  @Patch(':id')
  @RequirePermissions('accounts', 'edit')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: JournalPairPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.journals.updateForUser(user, id, patch);
  }

  @Post(':id/approve')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 7)
  approve(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.approve(user, id);
  }

  @Post(':id/post')
  @RequirePermissions('accounts', 'approve')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 11)
  post(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.post(user, id);
  }

  @Post(':id/reverse')
  @RequirePermissions('accounts', 'reverse')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 8)
  reverse(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.reverse(user, id);
  }

  @Post(':id/discard')
  @RequirePermissions('accounts', 'discard')
  @AuditMeta(OBJECT_JOURNAL_ENTRIES, 5)
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.journals.discard(user, id);
  }
}
