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
    const rows = await this.db
      .selectFrom('user_privileges as up')
      .innerJoin('objects as o', 'o.id', 'up.object_id')
      .select('up.operation_code')
      .where('up.user_id', '=', userId)
      .where('up.company_id', '=', companyId)
      .where('o.module_id', '=', moduleId)
      .where('up.operation_code', 'is not', null)
      .execute();
    return new Set(rows.map((r) => r.operation_code as string));
  }
}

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
}
