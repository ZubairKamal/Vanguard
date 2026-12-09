import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { KyselyPrivilegeStore, PermissionService } from '../auth/permission.service';

@Global()
@Module({
  providers: [AuditService, KyselyPrivilegeStore, PermissionService],
  exports: [AuditService, KyselyPrivilegeStore, PermissionService],
})
export class CommonModule {}
