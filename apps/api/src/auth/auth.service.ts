import {
  BadRequestException,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import type { AuthUser } from '@vanguard/shared';
import type { UserRow } from '@vanguard/db';

import { AuditService } from '../common/audit.service';
import { AuthStore } from './auth.store';
import { PasswordService } from './password.service';
import { TokenService } from './token.service';

export interface LoginDto {
  username: string;
  password: string;
  companyId: number;
}

export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

const OBJECT_USERS = 140; // objects.id for USERS (audit FK)
const OP_LOGIN = 9; // operations.id Login
const OP_LOGOUT = 10; // operations.id Logout

function isActive(user: UserRow): boolean {
  return user.status_id !== 40 && !(user.locked_until && user.locked_until > new Date());
}

function clientMeta(req?: Request): { ip: string | null; userAgent: string | null } {
  return {
    ip: req?.ip ?? null,
    userAgent: req?.headers?.['user-agent'] ?? null,
  };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly store: AuthStore,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
  ) {}

  async login(dto: LoginDto, req?: Request): Promise<AuthResult> {
    if (!dto.username || !dto.password || !Number.isInteger(dto.companyId)) {
      throw new BadRequestException('username, password and companyId are required');
    }
    const user = await this.store.findUserByLogin(dto.username, dto.companyId);
    // generic failure — do not reveal which part was wrong
    if (!user?.password_hash || !isActive(user)) {
      throw new UnauthorizedException('Invalid username or password');
    }

    const ok = await this.passwords.verify(user.password_hash, dto.password);
    if (!ok) {
      await this.store.recordLoginFailure(user.id);
      await this.auditLogin(user, 'failed');
      throw new UnauthorizedException('Invalid username or password');
    }

    await this.store.recordLoginSuccess(user.id);
    const issued = await this.tokens.issueTokens(user);
    await this.store.createRefreshToken({
      userId: user.id,
      companyId: user.company_id,
      tokenHash: this.tokens.hashToken(issued.refreshToken),
      familyId: issued.familyId,
      expiresAt: issued.refreshExpiresAt,
      ...clientMeta(req),
    });
    await this.auditLogin(user, 'success');
    return { user: this.tokens.toAuthUser(user), ...issued };
  }

  async refresh(refreshToken: string, req?: Request): Promise<AuthResult> {
    if (!refreshToken) {
      throw new UnauthorizedException('Refresh token required');
    }
    try {
      await this.tokens.verifyRefresh(refreshToken);
    } catch {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const row = await this.store.findRefreshTokenByHash(this.tokens.hashToken(refreshToken));
    if (!row) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (row.revoked_at) {
      // token reuse — kill the whole family
      await this.store.revokeFamily(row.family_id);
      this.logger.warn(`refresh token reuse detected for user ${row.user_id}; family revoked`);
      throw new UnauthorizedException('Invalid or expired refresh token');
    }
    if (row.expires_at < new Date()) {
      throw new UnauthorizedException('Invalid or expired refresh token');
    }

    const user = await this.store.findUserById(row.user_id);
    if (!user || !isActive(user) || user.company_id !== row.company_id) {
      throw new UnauthorizedException('Account unavailable');
    }

    const issued = await this.tokens.issueTokens(user, row.family_id);
    const newId = await this.store.createRefreshToken({
      userId: user.id,
      companyId: user.company_id,
      tokenHash: this.tokens.hashToken(issued.refreshToken),
      familyId: row.family_id,
      expiresAt: issued.refreshExpiresAt,
      ...clientMeta(req),
    });
    await this.store.markTokenReplaced(row.id, newId);
    return { user: this.tokens.toAuthUser(user), ...issued };
  }

  async logout(refreshToken: string | undefined, user?: AuthUser): Promise<void> {
    if (refreshToken) {
      const row = await this.store.findRefreshTokenByHash(this.tokens.hashToken(refreshToken));
      if (row) {
        await this.store.revokeToken(row.id);
      }
    }
    if (user) {
      await this.audit.record({
        userId: user.id,
        companyId: user.companyId,
        objectId: OBJECT_USERS,
        operationId: OP_LOGOUT,
        entityKey: user.id,
        description: `User ${user.username} logged out`,
      });
    }
  }

  private async auditLogin(user: UserRow, outcome: 'success' | 'failed'): Promise<void> {
    try {
      await this.audit.record({
        userId: user.id,
        companyId: user.company_id,
        objectId: OBJECT_USERS,
        operationId: OP_LOGIN,
        entityKey: user.id,
        description: `Login ${outcome} for ${user.username}`,
        after: { outcome },
      });
    } catch (err) {
      this.logger.error('failed to write login audit entry', err);
    }
  }
}
