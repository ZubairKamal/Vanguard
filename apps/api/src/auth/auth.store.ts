import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, UserRow } from '@vanguard/db';

export interface NewRefreshToken {
  userId: number;
  companyId: number;
  tokenHash: string;
  familyId: string;
  expiresAt: Date;
  ip: string | null;
  userAgent: string | null;
}

/** All Kysely access for authentication lives here so services stay testable. */
@Injectable()
export class AuthStore {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  findUserByLogin(username: string, companyId: number) {
    return this.db
      .selectFrom('users')
      .selectAll()
      .where('username', '=', username)
      .where('company_id', '=', companyId)
      .executeTakeFirst();
  }

  findUserById(id: number) {
    return this.db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
  }

  async recordLoginFailure(userId: number): Promise<UserRow> {
    const user = await this.findUserById(userId);
    const attempts = (user?.failed_login_attempts ?? 0) + 1;
    const lockedUntil =
      attempts >= 5 ? new Date(Date.now() + 15 * 60 * 1000) : (user?.locked_until ?? null);
    const updated = await this.db
      .updateTable('users')
      .set({
        failed_login_attempts: attempts,
        locked_until: lockedUntil,
        version: (user?.version ?? 0) + 1,
        updated_at: new Date(),
      })
      .where('id', '=', userId)
      .returningAll()
      .executeTakeFirstOrThrow();
    return updated;
  }

  async recordLoginSuccess(userId: number): Promise<void> {
    await this.db
      .updateTable('users')
      .set({
        failed_login_attempts: 0,
        locked_until: null,
        is_logged_in: true,
        last_login_at: new Date(),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', userId)
      .execute();
  }

  async createRefreshToken(input: NewRefreshToken): Promise<string> {
    const row = await this.db
      .insertInto('auth_refresh_tokens')
      .values({
        user_id: input.userId,
        company_id: input.companyId,
        token_hash: input.tokenHash,
        family_id: input.familyId,
        expires_at: input.expiresAt,
        ip: input.ip,
        user_agent: input.userAgent,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }

  findRefreshTokenByHash(tokenHash: string) {
    return this.db
      .selectFrom('auth_refresh_tokens')
      .selectAll()
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();
  }

  async markTokenReplaced(id: string, replacedBy: string): Promise<void> {
    await this.db
      .updateTable('auth_refresh_tokens')
      .set({ revoked_at: new Date(), replaced_by: replacedBy, updated_at: new Date() })
      .where('id', '=', id)
      .execute();
  }

  async revokeToken(id: string): Promise<void> {
    await this.db
      .updateTable('auth_refresh_tokens')
      .set({ revoked_at: new Date(), updated_at: new Date() })
      .where('id', '=', id)
      .where('revoked_at', 'is', null)
      .execute();
  }

  /** Reuse detection: kill every live token in the family. */
  async revokeFamily(familyId: string): Promise<void> {
    await this.db
      .updateTable('auth_refresh_tokens')
      .set({ revoked_at: new Date(), updated_at: new Date() })
      .where('family_id', '=', familyId)
      .where('revoked_at', 'is', null)
      .execute();
  }

  // ---- sessions ---------------------------------------------------------------

  /** Active (non-revoked, unexpired) sessions for a user — one row per device/login. */
  listSessions(userId: number) {
    return this.db
      .selectFrom('auth_refresh_tokens')
      .select(['id', 'ip', 'user_agent', 'family_id', 'created_at', 'expires_at'])
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .where('expires_at', '>', new Date())
      .orderBy('created_at', 'desc')
      .execute();
  }

  async revokeSession(id: string, userId: number): Promise<boolean> {
    const res = await this.db
      .updateTable('auth_refresh_tokens')
      .set({ revoked_at: new Date(), updated_at: new Date() })
      .where('id', '=', id)
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  /** Force-logout: revoke every live session for a user (suspend/deactivate). */
  async revokeAllSessions(userId: number): Promise<number> {
    const res = await this.db
      .updateTable('auth_refresh_tokens')
      .set({ revoked_at: new Date(), updated_at: new Date() })
      .where('user_id', '=', userId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    return Number(res.numUpdatedRows);
  }

  // ---- password policy ----------------------------------------------------------

  async recordPasswordHistory(userId: number, companyId: number, passwordHash: string): Promise<void> {
    await this.db
      .insertInto('password_history')
      .values({ user_id: userId, company_id: companyId, password_hash: passwordHash })
      .execute();
  }

  /** Most recent N historical hashes (newest first). */
  async recentPasswordHashes(userId: number, limit: number): Promise<string[]> {
    const rows = await this.db
      .selectFrom('password_history')
      .select('password_hash')
      .where('user_id', '=', userId)
      .orderBy('created_at', 'desc')
      .limit(limit)
      .execute();
    return rows.map((r) => r.password_hash);
  }

  async setTotpSecret(userId: number, secret: string | null, enabled: boolean): Promise<void> {
    await this.db
      .updateTable('users')
      .set({ totp_secret: secret, totp_enabled: enabled, version: sql`version + 1`, updated_at: new Date() })
      .where('id', '=', userId)
      .execute();
  }

  async updatePassword(userId: number, passwordHash: string): Promise<void> {
    await this.db
      .updateTable('users')
      .set({
        password_hash: passwordHash,
        force_password_reset: false,
        password_changed_at: new Date(),
        failed_login_attempts: 0,
        locked_until: null,
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', userId)
      .execute();
  }
}
