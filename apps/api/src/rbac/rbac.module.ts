import { Module } from '@nestjs/common';

import { AuditLogsController, RolesController } from './rbac.controller';
import { RbacRepository } from './rbac.repository';
import { RbacService } from './rbac.service';

@Module({
  controllers: [RolesController, AuditLogsController],
  providers: [RbacService, RbacRepository],
  exports: [RbacService],
})
export class RbacModule {}
