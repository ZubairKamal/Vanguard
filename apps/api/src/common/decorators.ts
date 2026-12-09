import {
  createParamDecorator,
  type ExecutionContext,
  SetMetadata,
} from '@nestjs/common';
import type { PermissionAction } from '@vanguard/shared';
import type { Request } from 'express';

export const IS_PUBLIC_KEY = 'isPublic';
export const REQUIRE_PERMISSIONS_KEY = 'requirePermissions';
export const AUDIT_META_KEY = 'auditMeta';

/** Marks a route as public — skips JWT auth, permission and company guards. */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export interface RequirePermissionsMeta {
  /** Module name (case-insensitive) or numeric module id. */
  module: string | number;
  actions: PermissionAction[];
}

/**
 * Requires the authenticated user to hold every listed action on the module.
 * Grants are resolved from user_privileges joined to objects.module_id.
 * Fails closed: no grant or any lookup error => 403.
 */
export const RequirePermissions = (module: string | number, ...actions: PermissionAction[]) =>
  SetMetadata(REQUIRE_PERMISSIONS_KEY, { module, actions } satisfies RequirePermissionsMeta);

export interface AuditMeta {
  objectId: number;
  operationId: number;
}

/** Explicit audit object/operation ids for the request audit interceptor. */
export const AuditMeta = (objectId: number, operationId: number) =>
  SetMetadata(AUDIT_META_KEY, { objectId, operationId } satisfies AuditMeta);

export interface AuthPrincipal {
  id: number;
  username: string;
  name: string | null;
  companyId: number;
  userTypeId: number | null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthPrincipal;
    }
  }
}

/** Injects the authenticated principal (set by JwtAuthGuard). */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthPrincipal | undefined => {
    const req = ctx.switchToHttp().getRequest<Request>();
    return req.user;
  },
);
