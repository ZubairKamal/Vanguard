import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';

export interface RoleRow {
  id: number;
  company_id: number;
  name: string;
  slug: string;
  description: string | null;
  is_system: boolean;
  status_id: number | null;
  version: number;
  created_at: Date;
  updated_at: Date;
  assigned_users?: number;
  permission_objects?: number;
}

export interface RoleGrant {
  object_id: number;
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_export: boolean;
  can_approve: boolean;
}

export interface ObjectNode {
  id: number;
  name: string | null;
  url: string | null;
  icon: string | null;
  module_id: number | null;
  module_name: string | null;
  module_sort: number | null;
  parent_id: number | null;
  sort_order: number | null;
}

export interface AuditFilter {
  companyId: number;
  userId?: number | undefined;
  action?: string | undefined; // operation name fragment e.g. 'Edit'
  objectId?: number | undefined;
  entityKey?: number | undefined;
  from?: Date | undefined;
  to?: Date | undefined;
  page: number;
  pageSize: number;
}

const ROLE_COLS = [
  'id',
  'company_id',
  'name',
  'slug',
  'description',
  'is_system',
  'status_id',
  'version',
  'created_at',
  'updated_at',
] as const;

/** Thin Kysely repository for roles, the permission matrix and audit reads. */
@Injectable()
export class RbacRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  // ---- roles -----------------------------------------------------------------

  async listRoles(companyId: number): Promise<RoleRow[]> {
    const rows = await this.db
      .selectFrom('roles as r')
      .select(ROLE_COLS.map((c) => `r.${c}` as const))
      .select((eb) => [
        eb
          .selectFrom('user_roles as ur')
          .select((eb2) => eb2.fn.countAll().as('c'))
          .whereRef('ur.role_id', '=', 'r.id')
          .as('assigned_users'),
        eb
          .selectFrom('role_permissions as rp')
          .select((eb2) => eb2.fn.countAll().as('c'))
          .whereRef('rp.role_id', '=', 'r.id')
          .as('permission_objects'),
      ])
      .where('r.company_id', '=', companyId)
      .orderBy('r.name')
      .execute();
    return rows.map((r) => ({
      ...r,
      assigned_users: Number(r.assigned_users),
      permission_objects: Number(r.permission_objects),
    })) as RoleRow[];
  }

  findRole(id: number, companyId: number) {
    return this.db
      .selectFrom('roles')
      .selectAll()
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst();
  }

  async createRole(
    companyId: number,
    input: { name: string; slug: string; description: string | null },
    trx?: Transaction<Database>,
  ) {
    const ex = trx ?? this.db;
    return ex
      .insertInto('roles')
      .values({
        company_id: companyId,
        name: input.name,
        slug: input.slug,
        description: input.description,
        status_id: 10,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async updateRole(
    id: number,
    companyId: number,
    patch: { name?: string; description?: string | null; status_id?: number },
    expectedVersion: number,
    trx?: Transaction<Database>,
  ) {
    const ex = trx ?? this.db;
    return ex
      .updateTable('roles')
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.status_id !== undefined ? { status_id: patch.status_id } : {}),
        version: sql`version + 1`,
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .where('version', '=', expectedVersion)
      .returningAll()
      .executeTakeFirst();
  }

  async deleteRole(id: number, companyId: number, trx?: Transaction<Database>): Promise<boolean> {
    const ex = trx ?? this.db;
    await ex.deleteFrom('role_permissions').where('role_id', '=', id).execute();
    await ex.deleteFrom('user_roles').where('role_id', '=', id).execute();
    const res = await ex
      .deleteFrom('roles')
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst();
    return Number(res.numDeletedRows) > 0;
  }

  async countAssignedUsers(roleId: number, trx?: Transaction<Database>): Promise<number> {
    const ex = trx ?? this.db;
    const row = await ex
      .selectFrom('user_roles')
      .select((eb) => eb.fn.countAll().as('c'))
      .where('role_id', '=', roleId)
      .executeTakeFirstOrThrow();
    return Number(row.c);
  }

  // ---- role permission matrix -------------------------------------------------

  listRolePermissions(roleId: number) {
    return this.db
      .selectFrom('role_permissions')
      .selectAll()
      .where('role_id', '=', roleId)
      .execute();
  }

  /** Replace the whole matrix for a role (delete + insert) inside a transaction. */
  async replaceRolePermissions(
    roleId: number,
    grants: RoleGrant[],
    trx: Transaction<Database>,
  ): Promise<void> {
    await trx.deleteFrom('role_permissions').where('role_id', '=', roleId).execute();
    if (grants.length === 0) return;
    await trx
      .insertInto('role_permissions')
      .values(grants.map((g) => ({ role_id: roleId, ...g })))
      .execute();
  }

  /** All active objects grouped for the matrix UI (module -> parent -> leaf). */
  async listObjects(): Promise<ObjectNode[]> {
    const rows = await this.db
      .selectFrom('objects as o')
      .innerJoin('modules as m', 'm.id', 'o.module_id')
      .select([
        'o.id',
        'o.name',
        'o.url',
        'o.module_id',
        'm.name as module_name',
        'm.sort_order as module_sort',
        'o.parent_id',
        'o.icon',
        'o.sort_order',
      ])
      .where('o.status_id', 'is distinct from', 40)
      .orderBy('m.sort_order')
      .orderBy('o.sort_order')
      .execute();
    return rows;
  }

  // ---- user roles & overrides ---------------------------------------------------

  listUserRoles(userId: number, companyId: number) {
    return this.db
      .selectFrom('user_roles as ur')
      .innerJoin('roles as r', 'r.id', 'ur.role_id')
      .select(['r.id', 'r.name', 'r.slug', 'r.is_system'])
      .where('ur.user_id', '=', userId)
      .where('ur.company_id', '=', companyId)
      .execute();
  }

  async setUserRoles(
    userId: number,
    companyId: number,
    roleIds: number[],
    trx: Transaction<Database>,
  ): Promise<void> {
    await trx
      .deleteFrom('user_roles')
      .where('user_id', '=', userId)
      .where('company_id', '=', companyId)
      .execute();
    if (roleIds.length === 0) return;
    await trx
      .insertInto('user_roles')
      .values(roleIds.map((role_id) => ({ user_id: userId, role_id, company_id: companyId })))
      .execute();
  }

  listOverrides(userId: number, companyId: number) {
    return this.db
      .selectFrom('user_permission_overrides')
      .selectAll()
      .where('user_id', '=', userId)
      .where('company_id', '=', companyId)
      .execute();
  }

  async replaceOverrides(
    userId: number,
    companyId: number,
    overrides: {
      object_id: number;
      can_view: boolean | null;
      can_add: boolean | null;
      can_edit: boolean | null;
      can_delete: boolean | null;
      can_export: boolean | null;
      can_approve: boolean | null;
    }[],
    trx: Transaction<Database>,
  ): Promise<void> {
    await trx
      .deleteFrom('user_permission_overrides')
      .where('user_id', '=', userId)
      .where('company_id', '=', companyId)
      .execute();
    if (overrides.length === 0) return;
    await trx
      .insertInto('user_permission_overrides')
      .values(overrides.map((o) => ({ user_id: userId, company_id: companyId, ...o })))
      .execute();
  }

  // ---- audit ---------------------------------------------------------------------

  async listAuditLogs(filter: AuditFilter) {
    let q = this.db
      .selectFrom('user_logs as l')
      .leftJoin('users as u', 'u.id', 'l.user_id')
      .leftJoin('objects as o', 'o.id', 'l.object_id')
      .leftJoin('operations as op', 'op.id', 'l.operation_id')
      .select([
        'l.id',
        'l.user_id',
        'u.username',
        'u.name as user_name',
        'l.object_id',
        'o.name as object_name',
        'l.operation_id',
        'op.name as operation_name',
        'l.entity_key',
        'l.description',
        'l.before_state',
        'l.after_state',
        'l.occurred_at',
        'l.created_at',
      ])
      .where('l.company_id', '=', filter.companyId)
      .orderBy('l.id', 'desc')
      .limit(filter.pageSize)
      .offset((filter.page - 1) * filter.pageSize);

    if (filter.userId != null) q = q.where('l.user_id', '=', filter.userId);
    if (filter.objectId != null) q = q.where('l.object_id', '=', filter.objectId);
    if (filter.entityKey != null) q = q.where('l.entity_key', '=', filter.entityKey);
    if (filter.action) q = q.where('op.name', 'ilike', `%${filter.action}%`);
    if (filter.from) q = q.where('l.created_at', '>=', filter.from);
    if (filter.to) q = q.where('l.created_at', '<=', filter.to);
    return q.execute();
  }

  async countAuditLogs(filter: AuditFilter): Promise<number> {
    let q = this.db
      .selectFrom('user_logs as l')
      .leftJoin('operations as op', 'op.id', 'l.operation_id')
      .select((eb) => eb.fn.countAll().as('c'))
      .where('l.company_id', '=', filter.companyId);
    if (filter.userId != null) q = q.where('l.user_id', '=', filter.userId);
    if (filter.objectId != null) q = q.where('l.object_id', '=', filter.objectId);
    if (filter.entityKey != null) q = q.where('l.entity_key', '=', filter.entityKey);
    if (filter.action) q = q.where('op.name', 'ilike', `%${filter.action}%`);
    if (filter.from) q = q.where('l.created_at', '>=', filter.from);
    if (filter.to) q = q.where('l.created_at', '<=', filter.to);
    const row = await q.executeTakeFirstOrThrow();
    return Number(row.c);
  }
}
