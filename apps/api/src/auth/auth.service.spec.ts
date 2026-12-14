import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { UserRow } from '@vanguard/db';

import { AuthService, type LoginDto } from './auth.service';
import type { AuthStore } from './auth.store';
import type { PasswordService } from './password.service';
import type { TokenService } from './token.service';
import type { AuditService } from '../common/audit.service';

function user(overrides: Partial<UserRow> = {}): UserRow {
  return {
    id: 11,
    username: 'accountant',
    name: 'Accounts User',
    password_hash: '$argon2id$hash',
    user_type_id: 2,
    company_id: 1,
    department_id: 1,
    is_logged_in: false,
    default_object_id: null,
    status_id: 10,
    version: 1,
    failed_login_attempts: 0,
    locked_until: null,
    last_login_at: null,
    email: null,
    phone: null,
    force_password_reset: false,
    password_changed_at: null,
    totp_secret: null,
    totp_enabled: false,
    account_status: 'active',
    avatar: null,
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

const DTO: LoginDto = { username: 'accountant', password: 'secret', companyId: 1 };

function makeService(overrides: {
  store?: Partial<AuthStore>;
  verify?: (h: string, p: string) => Promise<boolean>;
  issueTokens?: () => Promise<{
    accessToken: string;
    refreshToken: string;
    refreshExpiresAt: Date;
    familyId: string;
  }>;
  verifyRefresh?: () => Promise<{ sub: number; companyId: number; fam: string; typ: 'refresh' }>;
}) {
  const store = {
    findUserByLogin: vi.fn(async () => user()),
    findUserById: vi.fn(async () => user()),
    recordLoginFailure: vi.fn(async () => user()),
    recordLoginSuccess: vi.fn(async () => undefined),
    createRefreshToken: vi.fn(async () => 'token-row-id'),
    findRefreshTokenByHash: vi.fn(async () => undefined),
    markTokenReplaced: vi.fn(async () => undefined),
    revokeToken: vi.fn(async () => undefined),
    revokeFamily: vi.fn(async () => undefined),
    ...overrides.store,
  } as unknown as AuthStore;

  const passwords = {
    verify: vi.fn(overrides.verify ?? (async () => true)),
  } as unknown as PasswordService;

  const tokens = {
    issueTokens:
      overrides.issueTokens ??
      (async () => ({
        accessToken: 'at',
        refreshToken: 'rt',
        refreshExpiresAt: new Date(Date.now() + 7 * 86400_000),
        familyId: 'fam-1',
      })),
    verifyRefresh: overrides.verifyRefresh ?? (async () => ({ sub: 11, companyId: 1, fam: 'fam-1', typ: 'refresh' as const })),
    hashToken: (t: string) => `hash:${t}`,
    toAuthUser: (u: UserRow) => ({
      id: u.id,
      username: u.username ?? '',
      name: u.name,
      companyId: u.company_id,
      userTypeId: u.user_type_id,
    }),
  } as unknown as TokenService;

  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;

  return {
    service: new AuthService(store, passwords, tokens, audit),
    store,
    audit,
  };
}

describe('AuthService.login', () => {
  it('rejects missing fields', async () => {
    const { service } = makeService({});
    await expect(service.login({ username: '', password: '', companyId: 1 })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects unknown user with generic error', async () => {
    const { service } = makeService({
      store: { findUserByLogin: vi.fn(async () => undefined) } as Partial<AuthStore>,
    });
    await expect(service.login(DTO)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects locked accounts', async () => {
    const { service } = makeService({
      store: {
        findUserByLogin: vi.fn(async () => user({ locked_until: new Date(Date.now() + 60_000) })),
      } as Partial<AuthStore>,
    });
    await expect(service.login(DTO)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects discarded users (status 40)', async () => {
    const { service } = makeService({
      store: { findUserByLogin: vi.fn(async () => user({ status_id: 40 })) } as Partial<AuthStore>,
    });
    await expect(service.login(DTO)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('records a failure and rejects on bad password', async () => {
    const { service, store, audit } = makeService({ verify: async () => false });
    await expect(service.login(DTO)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(store.recordLoginFailure).toHaveBeenCalledWith(11);
    expect(audit.record).toHaveBeenCalled();
  });

  it('issues tokens and resets lockout on success', async () => {
    const { service, store } = makeService({});
    const result = await service.login(DTO);
    expect(result.accessToken).toBe('at');
    expect(result.refreshToken).toBe('rt');
    expect(result.user.companyId).toBe(1);
    expect(store.recordLoginSuccess).toHaveBeenCalledWith(11);
    expect(store.createRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 11, companyId: 1, tokenHash: 'hash:rt' }),
    );
  });
});

describe('AuthService.refresh', () => {
  const liveRow = {
    id: 'row-1',
    user_id: 11,
    company_id: 1,
    token_hash: 'hash:rt',
    family_id: 'fam-1',
    expires_at: new Date(Date.now() + 86400_000),
    revoked_at: null,
    replaced_by: null,
    ip: null,
    user_agent: null,
    created_at: new Date(),
    updated_at: new Date(),
  };

  it('rejects when the token row is unknown', async () => {
    const { service } = makeService({
      store: { findRefreshTokenByHash: vi.fn(async () => undefined) } as Partial<AuthStore>,
    });
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('revokes the whole family on token reuse', async () => {
    const { service, store } = makeService({
      store: {
        findRefreshTokenByHash: vi.fn(async () => ({ ...liveRow, revoked_at: new Date() })),
      } as Partial<AuthStore>,
    });
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
    expect(store.revokeFamily).toHaveBeenCalledWith('fam-1');
  });

  it('rejects expired sessions', async () => {
    const { service } = makeService({
      store: {
        findRefreshTokenByHash: vi.fn(async () => ({
          ...liveRow,
          expires_at: new Date(Date.now() - 1000),
        })),
      } as Partial<AuthStore>,
    });
    await expect(service.refresh('rt')).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rotates tokens and marks the old one replaced', async () => {
    const { service, store } = makeService({
      store: {
        findRefreshTokenByHash: vi.fn(async () => liveRow),
        findUserById: vi.fn(async () => user()),
      } as Partial<AuthStore>,
    });
    const result = await service.refresh('rt');
    expect(result.accessToken).toBe('at');
    expect(store.createRefreshToken).toHaveBeenCalledWith(
      expect.objectContaining({ familyId: 'fam-1' }),
    );
    expect(store.markTokenReplaced).toHaveBeenCalledWith('row-1', 'token-row-id');
  });
});
