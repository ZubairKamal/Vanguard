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
import { PASSWORD_POLICY, PasswordService, validatePasswordPolicy } from './password.service';
import { TokenService } from './token.service';
import { generateTotpSecret, otpauthUrl, verifyTotp } from './totp';
import type { AuthPrincipal } from '../common/decorators';

export interface LoginDto {
  username: string;
  password: string;
  companyId: number;
  totpCode?: string;
}

export interface AuthResult {
  user: AuthUser;
  accessToken: string;
  refreshToken: string;
}

const OBJECT_USERS = 140; // objects.id for USERS (audit FK)
const OP_LOGIN = 9; // operations.id Login
const OP_LOGOUT = 10; // operations.id Logout
const OP_EDIT = 3; // operations.id Edit

function isActive(user: UserRow): boolean {
  return (
    user.account_status === 'active' &&
    user.status_id !== 40 &&
    !(user.locked_until && user.locked_until > new Date())
  );
}

/** True when the password is expired or a reset was forced. */
export function passwordExpired(user: UserRow): boolean {
  if (user.force_password_reset) return true;
  if (!user.password_changed_at || PASSWORD_POLICY.maxAgeDays <= 0) return false;
  const ageMs = Date.now() - new Date(user.password_changed_at).getTime();
  return ageMs > PASSWORD_POLICY.maxAgeDays * 86_400_000;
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

    // TOTP second factor — a valid code is required when enabled.
    if (user.totp_enabled && user.totp_secret) {
      if (!dto.totpCode || !verifyTotp(user.totp_secret, dto.totpCode)) {
        await this.auditLogin(user, 'failed');
        throw new UnauthorizedException('Invalid or missing authenticator code');
      }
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
    const authUser = this.tokens.toAuthUser(user);
    return {
      user: { ...authUser, mustChangePassword: passwordExpired(user) },
      ...issued,
    };
  }

  /** Self-service password change: verifies current, enforces policy + history. */
  async changePassword(principal: AuthPrincipal, current: string, next: string): Promise<void> {
    const policyError = validatePasswordPolicy(next);
    if (policyError) throw new BadRequestException(policyError);
    const user = await this.store.findUserById(principal.id);
    if (!user?.password_hash) throw new UnauthorizedException('Account unavailable');
    if (!(await this.passwords.verify(user.password_hash, current))) {
      throw new UnauthorizedException('Current password is incorrect');
    }
    // Reuse prevention: candidate must differ from current + last N hashes.
    const history = await this.store.recentPasswordHashes(user.id, PASSWORD_POLICY.historySize);
    for (const h of [user.password_hash, ...history]) {
      if (await this.passwords.verify(h, next)) {
        throw new BadRequestException(
          `Password was used recently — choose a different one (last ${PASSWORD_POLICY.historySize} are blocked)`,
        );
      }
    }
    const newHash = await this.passwords.hash(next);
    await this.store.recordPasswordHistory(user.id, user.company_id, user.password_hash);
    await this.store.updatePassword(user.id, newHash);
    await this.audit.record({
      userId: principal.id,
      companyId: principal.companyId,
      objectId: OBJECT_USERS,
      operationId: OP_EDIT,
      entityKey: principal.id,
      description: `Password changed by ${principal.username}`,
    });
  }

  // ---- TOTP 2FA ---------------------------------------------------------------

  async setup2fa(principal: AuthPrincipal) {
    const secret = generateTotpSecret();
    await this.store.setTotpSecret(principal.id, secret, false);
    return { secret, otpauthUrl: otpauthUrl(secret, principal.username) };
  }

  async enable2fa(principal: AuthPrincipal, code: string) {
    const user = await this.store.findUserById(principal.id);
    if (!user?.totp_secret) throw new BadRequestException('Run 2FA setup first');
    if (!verifyTotp(user.totp_secret, code)) {
      throw new UnauthorizedException('Invalid authenticator code');
    }
    await this.store.setTotpSecret(principal.id, user.totp_secret, true);
    return { enabled: true };
  }

  async disable2fa(principal: AuthPrincipal, code: string) {
    const user = await this.store.findUserById(principal.id);
    if (!user?.totp_enabled || !user.totp_secret) {
      throw new BadRequestException('2FA is not enabled');
    }
    if (!verifyTotp(user.totp_secret, code)) {
      throw new UnauthorizedException('Invalid authenticator code');
    }
    await this.store.setTotpSecret(principal.id, null, false);
    return { enabled: false };
  }

  // ---- sessions -----------------------------------------------------------------

  sessions(userId: number) {
    return this.store.listSessions(userId);
  }

  async revokeSession(userId: number, sessionId: string): Promise<void> {
    const ok = await this.store.revokeSession(sessionId, userId);
    if (!ok) throw new UnauthorizedException('Session not found');
  }

  async revokeAllSessions(userId: number): Promise<number> {
    return this.store.revokeAllSessions(userId);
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
