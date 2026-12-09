import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { UsersService } from './users.service';
import type { UserPatch } from './users.repository';

@ApiTags('users')
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @RequirePermissions('security', 'view')
  list(@CurrentUser() user: AuthUser) {
    return this.users.listForUser(user.companyId);
  }

  @Get(':id')
  @RequirePermissions('security', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.users.getForUser(user.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('security', 'edit')
  @AuditMeta(140, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: UserPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.users.updateForUser(user, id, patch);
  }
}
