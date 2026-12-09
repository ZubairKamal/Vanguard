import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, UserRow } from '@vanguard/db';

/** User row as exposed by the API — password_hash is never selected. */
export type UserListItem = Omit<UserRow, 'password_hash'>;

const SAFE_COLUMNS = [
  'id',
  'username',
  'name',
  'user_type_id',
  'company_id',
  'department_id',
  'is_logged_in',
  'default_object_id',
  'status_id',
  'version',
  'failed_login_attempts',
  'locked_until',
  'last_login_at',
  'created_at',
  'updated_at',
] as const;

export interface UserPatch {
  name?: string;
  status_id?: number;
}

/** Thin Kysely repository for users — never selects password_hash. */
@Injectable()
export class UsersRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  listByCompany(companyId: number): Promise<UserListItem[]> {
    return this.db
      .selectFrom('users')
      .select(SAFE_COLUMNS)
      .where('company_id', '=', companyId)
      .orderBy('id')
      .execute() as Promise<UserListItem[]>;
  }

  findById(id: number): Promise<UserListItem | undefined> {
    return this.db
      .selectFrom('users')
      .select(SAFE_COLUMNS)
      .where('id', '=', id)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: UserPatch,
    expectedVersion: number,
    trx?: Transaction<Database>,
  ): Promise<UserListItem | undefined> {
    const executor = trx ?? this.db;
    return executor
      .updateTable('users')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.status_id !== undefined ? { status_id: patch.status_id } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returning(SAFE_COLUMNS)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }
}
