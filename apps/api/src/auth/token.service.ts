import { createHash, randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import type { AuthUser } from '@vanguard/shared';
import type { UserRow } from '@vanguard/db';

export interface AccessPayload {
  sub: number;
  username: string;
  companyId: number;
  typ: 'access';
}

export interface RefreshPayload {
  sub: number;
  companyId: number;
  fam: string;
  typ: 'refresh';
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
  familyId: string;
}

@Injectable()
export class TokenService {
  constructor(private readonly jwt: JwtService) {}

  toAuthUser(user: UserRow): AuthUser {
    return {
      id: user.id,
      username: user.username ?? '',
      name: user.name,
      companyId: user.company_id,
      userTypeId: user.user_type_id,
      totpEnabled: user.totp_enabled,
    };
  }

  async issueTokens(user: UserRow, familyId: string = randomUUID()): Promise<IssuedTokens> {
    const authUser = this.toAuthUser(user);
    const accessToken = await this.jwt.signAsync(
      { sub: authUser.id, username: authUser.username, companyId: authUser.companyId, typ: 'access' } satisfies AccessPayload,
    );
    const refreshToken = await this.jwt.signAsync(
      { sub: authUser.id, companyId: authUser.companyId, fam: familyId, typ: 'refresh' } satisfies RefreshPayload,
      { expiresIn: '7d' },
    );
    const decoded = this.jwt.decode(refreshToken) as { exp?: number } | null;
    const refreshExpiresAt = decoded?.exp
      ? new Date(decoded.exp * 1000)
      : new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    return { accessToken, refreshToken, refreshExpiresAt, familyId };
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    const payload = (await this.jwt.verifyAsync(token)) as AccessPayload;
    if (payload?.typ !== 'access' || typeof payload.sub !== 'number') {
      throw new Error('not an access token');
    }
    return payload;
  }

  async verifyRefresh(token: string): Promise<RefreshPayload> {
    const payload = (await this.jwt.verifyAsync(token)) as RefreshPayload;
    if (payload?.typ !== 'refresh' || typeof payload.sub !== 'number') {
      throw new Error('not a refresh token');
    }
    return payload;
  }

  hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex');
  }
}
