import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { IS_PUBLIC_KEY, REQUIRE_PERMISSIONS_KEY, type RequirePermissionsMeta } from '../decorators';
import { PermissionService } from '../../auth/permission.service';

/**
 * Global RBAC guard. Runs after JwtAuthGuard. Routes without
 * @RequirePermissions metadata are allowed for any authenticated user;
 * public routes skip entirely. Permission lookup errors deny (fail closed).
 */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly permissions: PermissionService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const meta = this.reflector.getAllAndOverride<RequirePermissionsMeta | undefined>(
      REQUIRE_PERMISSIONS_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!meta) {
      return true;
    }

    const req = context.switchToHttp().getRequest<Request>();
    const user = req.user;
    if (!user) {
      throw new ForbiddenException('Insufficient permissions');
    }

    let allowed = false;
    try {
      allowed = await this.permissions.hasAll(user, meta.module, meta.actions);
    } catch {
      allowed = false; // fail closed on lookup errors
    }
    if (!allowed) {
      throw new ForbiddenException('Insufficient permissions');
    }
    return true;
  }
}
