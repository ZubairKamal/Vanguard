import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';

import { PermissionsGuard } from './permissions.guard';
import type { PermissionService } from '../../auth/permission.service';
import type { AuthPrincipal, RequirePermissionsMeta } from '../decorators';

const user: AuthPrincipal = {
  id: 11,
  username: 'accountant',
  name: 'Accounts User',
  companyId: 1,
  userTypeId: 2,
};

function makeContext(req: Request): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function makeReflector(meta: RequirePermissionsMeta | undefined, isPublic = false): Reflector {
  return {
    getAllAndOverride: (key: string) => {
      if (key === 'isPublic') return isPublic;
      if (key === 'requirePermissions') return meta;
      return undefined;
    },
  } as unknown as Reflector;
}

function makeGuard(
  meta: RequirePermissionsMeta | undefined,
  hasAll: PermissionService['hasAll'],
  isPublic = false,
): PermissionsGuard {
  const permissions = { hasAll: vi.fn(hasAll) } as unknown as PermissionService;
  return new PermissionsGuard(makeReflector(meta, isPublic), permissions);
}

const META: RequirePermissionsMeta = { module: 'settings', actions: ['view'] };

describe('PermissionsGuard', () => {
  it('allows public routes without any permission check', async () => {
    const guard = makeGuard(META, vi.fn(async () => false), true);
    await expect(guard.canActivate(makeContext({ user } as Request))).resolves.toBe(true);
  });

  it('allows routes with no permission metadata for authenticated users', async () => {
    const guard = makeGuard(undefined, vi.fn(async () => false));
    await expect(guard.canActivate(makeContext({ user } as Request))).resolves.toBe(true);
  });

  it('allows when all required actions are granted', async () => {
    const guard = makeGuard(META, vi.fn(async () => true));
    await expect(guard.canActivate(makeContext({ user } as Request))).resolves.toBe(true);
  });

  it('denies when the permission lookup returns false (missing permission)', async () => {
    const guard = makeGuard(META, vi.fn(async () => false));
    await expect(guard.canActivate(makeContext({ user } as Request))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies when the permission lookup throws (failed lookup -> fail closed)', async () => {
    const guard = makeGuard(META, vi.fn(async () => Promise.reject(new Error('db down'))));
    await expect(guard.canActivate(makeContext({ user } as Request))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('denies when there is no authenticated user', async () => {
    const guard = makeGuard(META, vi.fn(async () => true));
    await expect(guard.canActivate(makeContext({} as Request))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });
});
