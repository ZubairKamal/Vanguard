import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';
import type { PermissionAction } from '@vanguard/shared';
import { ACTION_TO_OPERATION_CODE } from '@vanguard/shared';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { AuthPrincipal } from '../common/decorators';

export interface PrivilegeStore {
  /** Resolve a module reference (name, case-insensitive, or numeric id) to its id. */
  findModuleId(ref: string | number): Promise<number | null>;
  /** Operation codes granted to the user on any object inside the module. */
  grantedCodes(userId: number, companyId: number, moduleId: number): Promise<Set<string>>;
  /** Effective operation codes per object for the user (direct ∪ roles ∪ overrides). */
  effectiveObjectCodes(userId: number, companyId: number): Promise<Map<number, Set<string>>>;
  /** Active menu objects + modules annotated with the user's effective codes. */
  menuSummary(
    userId: number,
    companyId: number,
  ): Promise<{
    objects: {
      id: number;
      name: string;
      url: string | null;
      moduleId: number;
      moduleName: string;
      parentId: number | null;
      sortOrder: number;
      codes: string[];
    }[];
    modules: { id: number; name: string; codes: string[] }[];
  }>;
}

/** Kysely-backed privilege lookups. Any DB error propagates -> guard denies. */
@Injectable()
export class KyselyPrivilegeStore implements PrivilegeStore {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async findModuleId(ref: string | number): Promise<number | null> {
    if (typeof ref === 'number') {
      const row = await this.db
        .selectFrom('modules')
        .select('id')
        .where('id', '=', ref)
        .executeTakeFirst();
      return row?.id ?? null;
    }
    const row = await this.db
      .selectFrom('modules')
      .select('id')
      .where(sql`lower(name)`, '=', ref.toLowerCase())
      .executeTakeFirst();
    return row?.id ?? null;
  }

  async grantedCodes(userId: number, companyId: number, moduleId: number): Promise<Set<string>> {
    const objects = await this.db
      .selectFrom('objects')
      .select('id')
      .where('module_id', '=', moduleId)
      .execute();
    if (objects.length === 0) return new Set();
    const codesByObject = await this.effectiveObjectCodes(userId, companyId);
    const wanted = new Set(objects.map((o) => o.id));
    const granted = new Set<string>();
    for (const [objectId, codes] of codesByObject) {
      if (!wanted.has(objectId)) continue;
      for (const code of codes) granted.add(code);
    }
    return granted;
  }

  async effectiveObjectCodes(userId: number, companyId: number): Promise<Map<number, Set<string>>> {
    const objects = await this.db.selectFrom('objects').select('id').execute();
    const objectIds = objects.map((o) => o.id);
    if (objectIds.length === 0) return new Map();

    // Base grants = direct user_privileges UNION role_permissions (via
    // user_roles -> active roles in the same company).
    const [direct, roleGrants] = await Promise.all([
      this.db
        .selectFrom('user_privileges')
        .select(['object_id', 'operation_code'])
        .where('user_id', '=', userId)
        .where('company_id', '=', companyId)
        .where('object_id', 'in', objectIds)
        .where('operation_code', 'is not', null)
        .execute(),
      this.db
        .selectFrom('role_permissions as rp')
        .innerJoin('user_roles as ur', 'ur.role_id', 'rp.role_id')
        .innerJoin('roles as r', 'r.id', 'rp.role_id')
        .select([
          'rp.object_id',
          'rp.can_view',
          'rp.can_add',
          'rp.can_edit',
          'rp.can_delete',
          'rp.can_export',
          'rp.can_approve',
        ])
        .where('ur.user_id', '=', userId)
        .where('ur.company_id', '=', companyId)
        .where('r.company_id', '=', companyId)
        .where('r.status_id', 'is distinct from', 40)
        .where('rp.object_id', 'in', objectIds)
        .execute(),
    ]);

    const codesByObject = new Map<number, Set<string>>();
    const add = (objectId: number, code: string) => {
      const set = codesByObject.get(objectId) ?? new Set<string>();
      set.add(code);
      codesByObject.set(objectId, set);
    };
    for (const d of direct) {
      if (d.operation_code) add(d.object_id, d.operation_code);
    }
    for (const g of roleGrants) {
      if (g.can_view) add(g.object_id, 'VIEW');
      if (g.can_add) add(g.object_id, 'ADD');
      if (g.can_edit) add(g.object_id, 'EDIT');
      if (g.can_delete) add(g.object_id, 'DELETE');
      if (g.can_export) add(g.object_id, 'PRINT');
      if (g.can_approve) add(g.object_id, 'APPROVE');
    }

    // Per-user overrides: a non-null flag forces that permission on/off.
    const overrides = await this.db
      .selectFrom('user_permission_overrides')
      .selectAll()
      .where('user_id', '=', userId)
      .where('company_id', '=', companyId)
      .where('object_id', 'in', objectIds)
      .execute();
    for (const o of overrides) {
      for (const [flag, code] of Object.entries(FLAG_CODES) as [keyof typeof FLAG_CODES, string][]) {
        const v = o[flag];
        if (v === true) add(o.object_id, code);
        if (v === false) codesByObject.get(o.object_id)?.delete(code);
      }
    }

    return codesByObject;
  }

  async menuSummary(
    userId: number,
    companyId: number,
  ): Promise<{
    objects: {
      id: number;
      name: string;
      url: string | null;
      icon: string | null;
      moduleId: number;
      moduleName: string;
      parentId: number | null;
      sortOrder: number;
      codes: string[];
    }[];
    modules: { id: number; name: string; codes: string[] }[];
  }> {
    const [codesByObject, rows] = await Promise.all([
      this.effectiveObjectCodes(userId, companyId),
      this.db
        .selectFrom('objects as o')
        .innerJoin('modules as m', 'm.id', 'o.module_id')
        .select([
          'o.id',
          'o.name',
          'o.url',
          'o.icon',
          'o.module_id',
          'm.name as module_name',
          'o.parent_id',
          'o.sort_order',
          'm.sort_order as module_sort',
        ])
        .where('o.status_id', 'is distinct from', 40)
        .orderBy('m.sort_order')
        .orderBy('o.sort_order')
        .execute(),
    ]);

    const objects = rows.map((r) => ({
      id: r.id,
      name: r.name ?? '',
      url: r.url,
      icon: r.icon,
      moduleId: r.module_id ?? 0,
      moduleName: r.module_name ?? '',
      parentId: r.parent_id,
      sortOrder: r.sort_order ?? 0,
      codes: [...(codesByObject.get(r.id) ?? [])].sort(),
    }));

    const moduleCodes = new Map<number, Set<string>>();
    for (const o of objects) {
      const set = moduleCodes.get(o.moduleId) ?? new Set<string>();
      for (const c of o.codes) set.add(c);
      moduleCodes.set(o.moduleId, set);
    }
    const modules = [...moduleCodes.entries()].map(([id, codes]) => ({
      id,
      name: rows.find((r) => r.module_id === id)?.module_name ?? '',
      codes: [...codes].sort(),
    }));
    return { objects, modules };
  }
}

/** role_permissions / override flag -> operation code. */
const FLAG_CODES = {
  can_view: 'VIEW',
  can_add: 'ADD',
  can_edit: 'EDIT',
  can_delete: 'DELETE',
  can_export: 'PRINT',
  can_approve: 'APPROVE',
} as const;

const SUPERUSER_ID = 10;
const SUPERUSER_COMPANY_ID = 10; // legacy rule: user 10 in company 10 bypasses checks

/**
 * Role-based permission checks, module granularity.
 * A user may perform an action on a module when ANY object in that module
 * grants the corresponding operation code (user_privileges normalized to
 * one row per object+code).
 */
@Injectable()
export class PermissionService {
  constructor(
    @Inject(KyselyPrivilegeStore) private readonly store: PrivilegeStore,
  ) {}

  async hasAll(user: AuthPrincipal, module: string | number, actions: PermissionAction[]): Promise<boolean> {
    if (actions.length === 0) {
      return true;
    }
    if (user.id === SUPERUSER_ID && user.companyId === SUPERUSER_COMPANY_ID) {
      return true;
    }
    const moduleId = await this.store.findModuleId(module);
    if (moduleId == null) {
      return false;
    }
    const needed = actions.map((a) => ACTION_TO_OPERATION_CODE[a]);
    const granted = await this.store.grantedCodes(user.id, user.companyId, moduleId);
    return needed.every((code) => granted.has(code));
  }

  /** Menu tree + per-object codes for the logged-in user (drives the UI). */
  async summaryForUser(user: AuthPrincipal) {
    const summary = await this.store.menuSummary(user.id, user.companyId);
    if (user.id === SUPERUSER_ID && user.companyId === SUPERUSER_COMPANY_ID) {
      const all = ['VIEW', 'ADD', 'EDIT', 'DELETE', 'PRINT', 'APPROVE'];
      return {
        objects: summary.objects.map((o) => ({ ...o, codes: all })),
        modules: summary.modules.map((m) => ({ ...m, codes: all })),
      };
    }
    return summary;
  }
}
