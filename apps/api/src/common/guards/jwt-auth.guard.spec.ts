import { UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { describe, expect, it, vi } from 'vitest';
import type { Request } from 'express';
import type { UserRow } from '@vanguard/db';

import { JwtAuthGuard } from './jwt-auth.guard';
import type { AuthStore } from '../../auth/auth.store';
import type { TokenService } from '../../auth/token.service';

function makeContext(req: Partial<Request>): ExecutionContext {
  return {
    getHandler: () => ({}),
    getClass: () => ({}),
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function makeGuard(opts: {
  isPublic?: boolean;
  verifyAccess?: () => Promise<unknown>;
  findUser?: () => Promise<Partial<UserRow> | undefined>;
}) {
  const reflector = {
    getAllAndOverride: (key: string) => (key === 'isPublic' ? opts.isPublic === true : undefined),
  } as unknown as Reflector;
  const tokens = {
    verifyAccess: vi.fn(opts.verifyAccess ?? (async () => ({ sub: 11 }))),
  } as unknown as TokenService;
  const store = {
    findUserById: vi.fn(
      opts.findUser ??
        (async () => ({
          id: 11,
          username: 'accountant',
          name: 'Accounts',
          company_id: 1,
          user_type_id: 2,
          status_id: 10,
          locked_until: null,
        })),
    ),
  } as unknown as AuthStore;
  return { guard: new JwtAuthGuard(reflector, tokens, store), tokens, store };
}

const activeUser = {
  id: 11,
  username: 'accountant',
  name: 'Accounts',
  company_id: 1,
  user_type_id: 2,
  status_id: 10,
  locked_until: null,
};

describe('JwtAuthGuard', () => {
  it('passes public routes through', async () => {
    const { guard } = makeGuard({ isPublic: true });
    await expect(guard.canActivate(makeContext({}))).resolves.toBe(true);
  });

  it('rejects requests with no token', async () => {
    const { guard } = makeGuard({});
    await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('accepts a valid Bearer token and attaches the principal', async () => {
    const { guard } = makeGuard({});
    const req = { headers: { authorization: 'Bearer good-token' } } as Request;
    await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
    expect(req.user).toMatchObject({ id: 11, companyId: 1, username: 'accountant' });
  });

  it('accepts a valid cookie token', async () => {
    const { guard } = makeGuard({});
    const req = { headers: { cookie: 'other=1; vanguard_at=good-token' } } as Request;
    await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
  });

  it('rejects when token verification fails', async () => {
    const { guard } = makeGuard({ verifyAccess: async () => Promise.reject(new Error('bad')) });
    const req = { headers: { authorization: 'Bearer bad' } } as Request;
    await expect(guard.canActivate(makeContext(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects discarded users (status 40)', async () => {
    const { guard } = makeGuard({
      findUser: async () => ({ ...activeUser, status_id: 40 }),
    });
    const req = { headers: { authorization: 'Bearer t' } } as Request;
    await expect(guard.canActivate(makeContext(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects locked users', async () => {
    const { guard } = makeGuard({
      findUser: async () => ({ ...activeUser, locked_until: new Date(Date.now() + 60_000) }),
    });
    const req = { headers: { authorization: 'Bearer t' } } as Request;
    await expect(guard.canActivate(makeContext(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects when the user lookup fails (fail closed)', async () => {
    const { guard } = makeGuard({
      findUser: async () => Promise.reject(new Error('db down')),
    });
    const req = { headers: { authorization: 'Bearer t' } } as Request;
    await expect(guard.canActivate(makeContext(req))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
