import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import { RbacRepository, type RoleGrant } from './rbac.repository';

const OBJECT_ROLES = 602; // objects.id 'Roles'
const OBJECT_USERS = 140; // objects.id 'Users'
const OP_ADD = 2;
const OP_EDIT = 3;
const OP_DELETE = 4;

const GRANT_FLAGS = [
  'can_view',
  'can_add',
  'can_edit',
  'can_delete',
  'can_export',
  'can_approve',
] as const;

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/** Smart dependency rule: Add/Edit/Delete/Export/Approve imply View. */
export function normalizeGrants(grants: RoleGrant[]): RoleGrant[] {
  return grants.map((g) => {
    const anyWrite = g.can_add || g.can_edit || g.can_delete || g.can_export || g.can_approve;
    return { ...g, can_view: g.can_view || anyWrite };
  });
}

@Injectable()
export class RbacService {
  constructor(
    private readonly repo: RbacRepository,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  // ---- roles -----------------------------------------------------------------

  listRoles(companyId: number) {
    return this.repo.listRoles(companyId);
  }

  async getRole(companyId: number, id: number) {
    const role = await this.repo.findRole(id, companyId);
    if (!role) throw new NotFoundException('Role not found');
    const permissions = await this.repo.listRolePermissions(id);
    return { ...role, permissions };
  }

  async createRole(
    principal: AuthPrincipal,
    input: { name?: string; slug?: string; description?: string | null },
  ) {
    const name = input.name?.trim();
    if (!name) throw new BadRequestException('Role name is required');
    const slug = (input.slug?.trim() || slugify(name)).toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,59}$/.test(slug)) {
      throw new BadRequestException('Slug must be lowercase letters, digits and dashes');
    }
    try {
      const role = await this.db.transaction().execute(async (trx) => {
        const created = await this.repo.createRole(
          principal.companyId,
          { name, slug, description: input.description ?? null },
          trx,
        );
        await this.auditRoleChange(principal, created.id, 'CREATE', null, created, trx);
        return created;
      });
      return role;
    } catch (err) {
      if ((err as { code?: string }).code === '23505') {
        throw new ConflictException('A role with this slug already exists');
      }
      throw err;
    }
  }

  async updateRole(
    principal: AuthPrincipal,
    id: number,
    patch: { name?: string; description?: string | null; status_id?: number },
  ) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findRole(id, principal.companyId);
      if (!before) throw new NotFoundException('Role not found');
      if (before.is_system && patch.status_id != null && patch.status_id === 40) {
        throw new ForbiddenException('System roles cannot be deactivated');
      }
      const after = await this.repo.updateRole(
        id,
        principal.companyId,
        patch,
        before.version,
        trx,
      );
      if (!after) throw new ConflictException('Record was modified by someone else');
      await this.auditRoleChange(principal, id, 'UPDATE', before, after, trx);
      return after;
    });
  }

  async deleteRole(principal: AuthPrincipal, id: number) {
    return this.db.transaction().execute(async (trx) => {
      const role = await this.repo.findRole(id, principal.companyId);
      if (!role) throw new NotFoundException('Role not found');
      if (role.is_system) throw new ForbiddenException('System roles cannot be deleted');
      const assigned = await this.repo.countAssignedUsers(id, trx);
      if (assigned > 0) {
        throw new ConflictException(
          `Role is assigned to ${assigned} user(s) — reassign them first`,
        );
      }
      await this.repo.deleteRole(id, principal.companyId, trx);
      await this.auditRoleChange(principal, id, 'DELETE', role, null, trx);
      return { deleted: true };
    });
  }

  async cloneRole(principal: AuthPrincipal, id: number, newName?: string) {
    return this.db.transaction().execute(async (trx) => {
      const source = await this.repo.findRole(id, principal.companyId);
      if (!source) throw new NotFoundException('Role not found');
      const name = (newName ?? `${source.name} (copy)`).trim();
      const slug = `${slugify(name)}-${Date.now().toString(36)}`.slice(0, 60);
      const created = await this.repo.createRole(
        principal.companyId,
        { name, slug, description: source.description },
        trx,
      );
      const perms = await this.repo.listRolePermissions(source.id);
      if (perms.length > 0) {
        await this.repo.replaceRolePermissions(
          created.id,
          perms.map((p) => ({
            object_id: p.object_id,
            can_view: p.can_view,
            can_add: p.can_add,
            can_edit: p.can_edit,
            can_delete: p.can_delete,
            can_export: p.can_export,
            can_approve: p.can_approve,
          })),
          trx,
        );
      }
      await this.auditRoleChange(principal, created.id, 'CREATE', null, created, trx);
      return { ...created, cloned_from: source.id };
    });
  }

  // ---- permission matrix --------------------------------------------------------

  async getMatrix(companyId: number) {
    const [objects, roles] = await Promise.all([
      this.repo.listObjects(),
      this.repo.listRoles(companyId),
    ]);
    return { objects, roles };
  }

  async getRolePermissions(companyId: number, roleId: number) {
    const role = await this.repo.findRole(roleId, companyId);
    if (!role) throw new NotFoundException('Role not found');
    return this.repo.listRolePermissions(roleId);
  }

  async setRolePermissions(
    principal: AuthPrincipal,
    roleId: number,
    grants: RoleGrant[],
  ) {
    // validate object ids exist
    const objects = await this.repo.listObjects();
    const valid = new Set(objects.map((o) => o.id));
    for (const g of grants) {
      if (!valid.has(g.object_id)) {
        throw new BadRequestException(`Unknown object_id ${g.object_id}`);
      }
    }
    const normalized = normalizeGrants(grants);
    return this.db.transaction().execute(async (trx) => {
      const role = await this.repo.findRole(roleId, principal.companyId);
      if (!role) throw new NotFoundException('Role not found');
      const before = await this.repo.listRolePermissions(roleId);
      await this.repo.replaceRolePermissions(roleId, normalized, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId: principal.companyId,
          objectId: OBJECT_ROLES,
          operationId: OP_EDIT,
          entityKey: roleId,
          description: `Permission matrix updated for role '${role.name}' (${normalized.length} objects) by ${principal.username}`,
          before: { grants: before },
          after: { grants: normalized },
        },
        trx,
      );
      return { updated: normalized.length };
    });
  }

  // ---- user roles & overrides (called by UsersService) ---------------------------

  async assignRoles(
    principal: AuthPrincipal,
    userId: number,
    companyId: number,
    roleIds: number[],
  ): Promise<void> {
    const unique = [...new Set(roleIds)];
    if (unique.length > 0) {
      const roles = await this.db
        .selectFrom('roles')
        .select('id')
        .where('company_id', '=', companyId)
        .where('id', 'in', unique)
        .where('status_id', 'is distinct from', 40)
        .execute();
      if (roles.length !== unique.length) {
        throw new BadRequestException('One or more roles are invalid for this company');
      }
    }
    await this.db.transaction().execute(async (trx) => {
      const before = await this.repo.listUserRoles(userId, companyId);
      await this.repo.setUserRoles(userId, companyId, unique, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId,
          objectId: OBJECT_USERS,
          operationId: OP_EDIT,
          entityKey: userId,
          description: `Roles changed for user ${userId} by ${principal.username}`,
          before: { roles: before.map((r) => r.slug) },
          after: { roles: unique },
        },
        trx,
      );
    });
  }

  listUserRoles(userId: number, companyId: number) {
    return this.repo.listUserRoles(userId, companyId);
  }

  async setOverrides(
    principal: AuthPrincipal,
    userId: number,
    companyId: number,
    overrides: Parameters<RbacRepository['replaceOverrides']>[2],
  ): Promise<void> {
    const objects = await this.repo.listObjects();
    const valid = new Set(objects.map((o) => o.id));
    for (const o of overrides) {
      if (!valid.has(o.object_id)) {
        throw new BadRequestException(`Unknown object_id ${o.object_id}`);
      }
      // an override row with every flag null is meaningless — drop it
    }
    const meaningful = overrides.filter((o) =>
      GRANT_FLAGS.some((f) => o[f] !== null),
    );
    await this.db.transaction().execute(async (trx) => {
      const before = await this.repo.listOverrides(userId, companyId);
      await this.repo.replaceOverrides(userId, companyId, meaningful, trx);
      await this.audit.record(
        {
          userId: principal.id,
          companyId,
          objectId: OBJECT_USERS,
          operationId: OP_EDIT,
          entityKey: userId,
          description: `Permission overrides updated for user ${userId} by ${principal.username}`,
          before: { count: before.length },
          after: { count: meaningful.length },
        },
        trx,
      );
    });
  }

  listOverrides(userId: number, companyId: number) {
    return this.repo.listOverrides(userId, companyId);
  }

  // ---- audit viewer ---------------------------------------------------------------

  async listAuditLogs(
    principal: AuthPrincipal,
    query: {
      userId?: string;
      action?: string;
      objectId?: string;
      entityKey?: string;
      from?: string;
      to?: string;
      page?: string;
      pageSize?: string;
    },
  ) {
    const page = Math.max(1, Number(query.page) || 1);
    const pageSize = Math.min(200, Math.max(1, Number(query.pageSize) || 50));
    const filter = {
      companyId: principal.companyId,
      userId: query.userId ? Number(query.userId) : undefined,
      action: query.action?.trim() || undefined,
      objectId: query.objectId ? Number(query.objectId) : undefined,
      entityKey: query.entityKey ? Number(query.entityKey) : undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      page,
      pageSize,
    };
    if (filter.from && Number.isNaN(filter.from.getTime())) {
      throw new BadRequestException('Invalid from date');
    }
    if (filter.to && Number.isNaN(filter.to.getTime())) {
      throw new BadRequestException('Invalid to date');
    }
    const [items, total] = await Promise.all([
      this.repo.listAuditLogs(filter),
      this.repo.countAuditLogs(filter),
    ]);
    return { items, total, page, pageSize };
  }

  private async auditRoleChange(
    principal: AuthPrincipal,
    roleId: number,
    action: 'CREATE' | 'UPDATE' | 'DELETE',
    before: unknown,
    after: unknown,
    trx?: Transaction<Database>,
  ) {
    const opId = action === 'CREATE' ? OP_ADD : action === 'DELETE' ? OP_DELETE : OP_EDIT;
    await this.audit.record(
      {
        userId: principal.id,
        companyId: principal.companyId,
        objectId: OBJECT_ROLES,
        operationId: opId,
        entityKey: roleId,
        description: `Role ${action.toLowerCase()}d by ${principal.username}`,
        before,
        after,
      },
      trx,
    );
  }
}
