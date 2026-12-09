import { Body, Controller, Get, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import type { AuthUser } from '@vanguard/shared';

import { AuditMeta, CurrentUser, RequirePermissions } from '../common/decorators';
import { CompaniesService } from './companies.service';
import type { CompanyPatch } from './companies.repository';

@ApiTags('companies')
@Controller('companies')
export class CompaniesController {
  constructor(private readonly companies: CompaniesService) {}

  @Get('me')
  @RequirePermissions('settings', 'view')
  me(@CurrentUser() user: AuthUser) {
    return this.companies.getForUser(user.companyId, user.companyId);
  }

  @Get(':id')
  @RequirePermissions('settings', 'view')
  get(@Param('id', ParseIntPipe) id: number, @CurrentUser() user: AuthUser) {
    return this.companies.getForUser(user.companyId, id);
  }

  @Patch(':id')
  @RequirePermissions('settings', 'edit')
  @AuditMeta(600, 3)
  update(
    @Param('id', ParseIntPipe) id: number,
    @Body() patch: CompanyPatch,
    @CurrentUser() user: AuthUser,
  ) {
    return this.companies.updateForUser(user, id, patch);
  }
}
