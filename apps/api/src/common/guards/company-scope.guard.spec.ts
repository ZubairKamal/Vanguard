import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { Request } from 'express';

import { CompanyScopeGuard } from './company-scope.guard';
import type { AuthPrincipal } from '../decorators';

const user: AuthPrincipal = {
  id: 11,
  username: 'accountant',
  name: null,
  companyId: 1,
  userTypeId: 2,
};

function makeContext(req: Partial<Request>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function makeGuard(isPublic = false): CompanyScopeGuard {
  const reflector = {
    getAllAndOverride: (key: string) => (key === 'isPublic' ? isPublic : undefined),
  } as unknown as Reflector;
  return new CompanyScopeGuard(reflector);
}

describe('CompanyScopeGuard', () => {
  it('allows requests with no explicit company target', () => {
    const guard = makeGuard();
    expect(guard.canActivate(makeContext({ user } as Request))).toBe(true);
  });

  it('allows when :companyId matches the caller company', () => {
    const guard = makeGuard();
    const req = { user, params: { companyId: '1' } } as unknown as Request;
    expect(guard.canActivate(makeContext(req))).toBe(true);
  });

  it('denies cross-company access via :companyId param', () => {
    const guard = makeGuard();
    const req = { user, params: { companyId: '2' } } as unknown as Request;
    expect(() => guard.canActivate(makeContext(req))).toThrow(ForbiddenException);
  });

  it('denies cross-company access via x-company-id header', () => {
    const guard = makeGuard();
    const req = { user, headers: { 'x-company-id': '2' } } as unknown as Request;
    expect(() => guard.canActivate(makeContext(req))).toThrow(ForbiddenException);
  });

  it('denies non-numeric company targets', () => {
    const guard = makeGuard();
    const req = { user, params: { companyId: 'abc' } } as unknown as Request;
    expect(() => guard.canActivate(makeContext(req))).toThrow(ForbiddenException);
  });

  it('denies when no user is present', () => {
    const guard = makeGuard();
    expect(() => guard.canActivate(makeContext({} as Request))).toThrow(ForbiddenException);
  });

  it('skips public routes', () => {
    const guard = makeGuard(true);
    const req = { params: { companyId: '2' } } as unknown as Request;
    expect(guard.canActivate(makeContext(req))).toBe(true);
  });
});
