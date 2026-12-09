import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.service';
import { IdempotencyService } from './idempotency';
import { KyselyPrivilegeStore, PermissionService } from '../auth/permission.service';

@Global()
@Module({
  providers: [AuditService, IdempotencyService, KyselyPrivilegeStore, PermissionService],
  exports: [AuditService, IdempotencyService, KyselyPrivilegeStore, PermissionService],
})
export class CommonModule {}
