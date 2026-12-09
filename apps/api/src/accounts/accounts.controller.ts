import {
  Body,
  Controller,
  Delete,
  Get,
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
import { AccountsService } from './accounts.service';
import type { AccountCreate, AccountPatch } from './accounts.repository';

const OBJECT_ACCOUNT_HEADS = 60;

@ApiTags('accounts')
@Controller('accounts')
export class AccountsController {
  constructor(private readonly accounts: AccountsService) {}

  @Get()
  @RequirePermissions('accounts', 'view')
  list(
    @CurrentUser() user: AuthUser,
    @Query('page') page?: string,
    @Query('pageSize') pageSize?: string,
    @Query('q') q?: string,
  ) {
    return this.accounts.listForUser(user.companyId, parsePagination({ page, pageSize, q }));
  }

  @Get(':id')
  @RequirePermissions('accounts', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.accounts.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('accounts', 'add')
  @AuditMeta(OBJECT_ACCOUNT_HEADS, 2)
  create(@Body() input: AccountCreate, @CurrentUser() user: AuthUser) {
    return this.accounts.createForUser(user, input);
  }

  @Patch(':id')
  @RequirePermissions('accounts', 'edit')
  @AuditMeta(OBJECT_ACCOUNT_HEADS, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: AccountPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.accounts.updateForUser(user, id, patch);
  }

  @Delete(':id')
  @RequirePermissions('accounts', 'delete')
  @AuditMeta(OBJECT_ACCOUNT_HEADS, 5) // legacy discard semantics
  discard(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.accounts.discardForUser(user, id);
  }
}
