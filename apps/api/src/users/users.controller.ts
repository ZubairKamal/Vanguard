import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthPrincipal } from '../common/decorators';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { UsersService } from './users.service';
import type { UserPatch } from './users.repository';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('security', 'view')
  list(@CurrentUser() user: AuthPrincipal, @Query() query: Record<string, string | undefined>) {
    // ?page=&pageSize=&search=&roleId=&accountStatus=&from=&to=&sort=&order=
    if (query.page || query.search || query.roleId || query.accountStatus || query.from || query.to) {
      return this.users.listPaginated(user.companyId, query);
    }
    return this.users.listForUser(user.companyId);
  }

  @Get(':id')
  @RequirePermissions('security', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.getForUser(user.companyId, id);
  }

  @Post()
  @RequirePermissions('security', 'add')
  @AuditMeta(140, 2)
  create(
    @Body()
    body: {
      username?: string;
      name?: string;
      email?: string | null;
      phone?: string | null;
      roleIds?: number[];
    },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.createUser(user, body ?? {});
  }

  @Patch(':id')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: UserPatch,
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.updateForUser(user, id, patch);
  }

  @Post(':id/status')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  setStatus(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { status?: string },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.setAccountStatus(user, id, body?.status ?? '');
  }

  @Post(':id/reset-password')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  resetPassword(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.resetPassword(user, id);
  }

  @Post('bulk')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  bulk(
    @Body() body: { ids?: number[]; action?: string; roleIds?: number[] },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.bulkAction(user, body?.ids ?? [], body?.action ?? '', body?.roleIds);
  }

  @Get(':id/roles')
  @RequirePermissions('security', 'view')
  roles(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.getForUser(user.companyId, id).then((u) => u.roles);
  }

  @Put(':id/roles')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  setRoles(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { roleIds?: number[] },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.assignRoles(user, id, user.companyId, body?.roleIds ?? []);
  }

  @Get(':id/overrides')
  @RequirePermissions('security', 'view')
  overrides(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.getForUser(user.companyId, id).then((u) => u.overrides);
  }

  @Put(':id/overrides')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  setOverrides(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { overrides?: unknown[] },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.users.setOverrides(
      user,
      id,
      user.companyId,
      (body?.overrides ?? []) as Parameters<UsersService['setOverrides']>[3],
    );
  }

  @Get(':id/sessions')
  @RequirePermissions('security', 'view')
  sessions(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.userSessions(user.companyId, id);
  }

  @Post(':id/sessions/revoke')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  revokeSessions(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.users.revokeUserSessions(user, id);
  }
}
