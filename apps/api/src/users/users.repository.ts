import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database, UserRow } from '@vanguard/db';

/** User row as exposed by the API — password_hash is never selected. */
export type UserListItem = Omit<UserRow, 'password_hash' | 'totp_secret'>;

const COLUMNS = [
  'id',
  'username',
  'name',
  'email',
  'phone',
  'avatar',
  'user_type_id',
  'company_id',
  'department_id',
  'is_logged_in',
  'default_object_id',
  'status_id',
  'account_status',
  'force_password_reset',
  'password_changed_at',
  'totp_enabled',
  'failed_login_attempts',
  'locked_until',
  'last_login_at',
  'version',
  'created_at',
  'updated_at',
] as const;

export interface UserPatch {
  name?: string;
  email?: string | null;
  phone?: string | null;
  avatar?: string | null;
  status_id?: number;
}

export interface UserListQuery {
  search?: string | undefined;
  roleId?: number | undefined;
  accountStatus?: string | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  sort?: string | undefined;
  order?: 'asc' | 'desc' | undefined;
  page: number;
  pageSize: number;
}

const SORTABLE = new Set(['id', 'username', 'name', 'email', 'created_at', 'account_status']);

/** Thin Kysely repository for users — never selects password_hash/totp_secret. */
@Injectable()
export class UsersRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  listByCompany(companyId: number): Promise<UserListItem[]> {
    return this.db
      .selectFrom('users')
      .select(COLUMNS)
      .where('company_id', '=', companyId)
      .orderBy('id')
      .execute() as Promise<UserListItem[]>;
  }

  private filteredUsers(companyId: number, q: UserListQuery) {
    let qy = this.db
      .selectFrom('users as u')
      .leftJoin('user_roles as ur', (join) =>
        join.onRef('ur.user_id', '=', 'u.id').on('ur.company_id', '=', companyId),
      )
      .where('u.company_id', '=', companyId);
    if (q.search) {
      const like = `%${q.search}%`;
      qy = qy.where((eb) =>
        eb.or([
          eb('u.name', 'ilike', like),
          eb('u.username', 'ilike', like),
          eb('u.email', 'ilike', like),
        ]),
      );
    }
    if (q.roleId != null) qy = qy.where('ur.role_id', '=', q.roleId);
    if (q.accountStatus) qy = qy.where('u.account_status', '=', q.accountStatus);
    if (q.from) qy = qy.where('u.created_at', '>=', q.from);
    if (q.to) qy = qy.where('u.created_at', '<=', q.to);
    return qy;
  }

  async listPaginated(companyId: number, q: UserListQuery) {
    const base = this.filteredUsers(companyId, q);
    const ids = base.select('u.id').distinct().as('d');
    const countRow = await this.db
      .selectFrom(ids)
      .select((eb) => eb.fn.countAll().as('c'))
      .executeTakeFirstOrThrow();
    const total = Number(countRow.c);

    const sortCol = SORTABLE.has(q.sort ?? '') ? (q.sort as string) : 'id';
    const rows = await base
      .select(COLUMNS.map((c) => `u.${c}` as const))
      .groupBy('u.id')
      .orderBy(`u.${sortCol}` as never, q.order ?? 'asc')
      .limit(q.pageSize)
      .offset((q.page - 1) * q.pageSize)
      .execute();
    return { items: rows as unknown as UserListItem[], total };
  }

  findById(id: number): Promise<UserListItem | undefined> {
    return this.db
      .selectFrom('users')
      .select(COLUMNS)
      .where('id', '=', id)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }

  findByUsername(username: string, companyId: number) {
    return this.db
      .selectFrom('users')
      .select(COLUMNS)
      .where('username', '=', username)
      .where('company_id', '=', companyId)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }

  async create(
    companyId: number,
    input: {
      username: string;
      name: string;
      email: string | null;
      phone: string | null;
      passwordHash: string;
    },
    trx?: Transaction<Database>,
  ): Promise<UserListItem> {
    const ex = trx ?? this.db;
    // users.id is a plain integer (legacy-compatible ids) — allocate max+1 in-txn.
    const idRow = await ex
      .selectFrom('users')
      .select((eb) => eb.fn.max('id').as('m'))
      .executeTakeFirstOrThrow();
    const nextId = Number(idRow.m ?? 0) + 1;
    return ex
      .insertInto('users')
      .values({
        id: nextId,
        company_id: companyId,
        username: input.username,
        name: input.name,
        email: input.email,
        phone: input.phone,
        password_hash: input.passwordHash,
        force_password_reset: true,
        password_changed_at: new Date(),
        account_status: 'active',
        status_id: 10,
      })
      .returning(COLUMNS)
      .executeTakeFirstOrThrow() as Promise<UserListItem>;
  }

  /** Optimistic-locked update; returns undefined on version conflict. */
  async update(
    id: number,
    patch: UserPatch,
    expectedVersion: number,
    trx?: Transaction<Database>,
  ): Promise<UserListItem | undefined> {
    const ex = trx ?? this.db;
    return ex
      .updateTable('users')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.email !== undefined ? { email: patch.email } : {}),
        ...(patch.phone !== undefined ? { phone: patch.phone } : {}),
        ...(patch.avatar !== undefined ? { avatar: patch.avatar } : {}),
        ...(patch.status_id !== undefined ? { status_id: patch.status_id } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .returning(COLUMNS)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }

  async setAccountStatus(
    id: number,
    accountStatus: string,
    trx?: Transaction<Database>,
  ): Promise<UserListItem | undefined> {
    const ex = trx ?? this.db;
    return ex
      .updateTable('users')
      .set({ account_status: accountStatus, version: sql`version + 1`, updated_at: new Date() })
      .where('id', '=', id)
      .returning(COLUMNS)
      .executeTakeFirst() as Promise<UserListItem | undefined>;
  }

  async setPasswordReset(
    id: number,
    passwordHash: string,
    trx?: Transaction<Database>,
  ): Promise<void> {
    const ex = trx ?? this.db;
    await ex
      .updateTable('users')
      .set({
        password_hash: passwordHash,
        force_password_reset: true,
        password_changed_at: new Date(),
        failed_login_attempts: 0,
        locked_until: null,
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .execute();
  }
}
