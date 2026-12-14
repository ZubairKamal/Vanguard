import {
  Body,
  Controller,
  Delete,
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
import { RbacService } from './rbac.service';
import type { RoleGrant } from './rbac.repository';

@ApiTags('roles')
@Controller('roles')
export class RolesController {
  constructor(private readonly rbac: RbacService) {}

  @Get()
  @RequirePermissions('security', 'view')
  list(@CurrentUser() user: AuthPrincipal) {
    return this.rbac.listRoles(user.companyId);
  }

  /** Objects tree + role list — drives the permission matrix page. */
  @Get('matrix')
  @RequirePermissions('security', 'view')
  matrix(@CurrentUser() user: AuthPrincipal) {
    return this.rbac.getMatrix(user.companyId);
  }

  @Get(':id')
  @RequirePermissions('security', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.rbac.getRole(user.companyId, id);
  }

  @Get(':id/permissions')
  @RequirePermissions('security', 'view')
  permissions(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.rbac.getRolePermissions(user.companyId, id);
  }

  @Put(':id/permissions')
  @RequirePermissions('security', 'edit')
  @AuditMeta(602, 3)
  setPermissions(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { grants?: RoleGrant[] },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rbac.setRolePermissions(user, id, body?.grants ?? []);
  }

  @Post()
  @RequirePermissions('security', 'add')
  @AuditMeta(602, 2)
  create(
    @Body() body: { name?: string; slug?: string; description?: string | null },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rbac.createRole(user, body ?? {});
  }

  @Post(':id/clone')
  @RequirePermissions('security', 'add')
  @AuditMeta(602, 2)
  clone(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rbac.cloneRole(user, id, body?.name);
  }

  @Patch(':id')
  @RequirePermissions('security', 'edit')
  @AuditMeta(602, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { name?: string; description?: string | null; status_id?: number },
    @CurrentUser() user: AuthPrincipal,
  ) {
    return this.rbac.updateRole(user, id, body ?? {});
  }

  @Delete(':id')
  @RequirePermissions('security', 'delete')
  @AuditMeta(602, 4)
  remove(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthPrincipal) {
    return this.rbac.deleteRole(user, id);
  }
}

@ApiTags('audit-logs')
@Controller('audit-logs')
export class AuditLogsController {
  constructor(private readonly rbac: RbacService) {}

  @Get()
  @RequirePermissions('security', 'view')
  list(
    @CurrentUser() user: AuthPrincipal,
    @Query()
    query: {
      userId?: string;
      action?: string;
      objectId?: string;
      entityKey?: string;
      from?: string;
      to?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    return this.rbac.listAuditLogs(user, query);
  }
}
