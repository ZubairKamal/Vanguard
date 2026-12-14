import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import type { Kysely, Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { AuthPrincipal } from '../common/decorators';
import { AuditService } from '../common/audit.service';
import { AuthStore } from '../auth/auth.store';
import { PasswordService } from '../auth/password.service';
import { RbacService } from '../rbac/rbac.service';
import { UsersRepository, type UserListQuery, type UserPatch } from './users.repository';

const OBJECT_USERS = 140; // objects.id 'Users' (migration 0006)
const OP_ADD = 2;
const OP_EDIT = 3;

const ACCOUNT_STATUSES = new Set(['active', 'inactive', 'suspended', 'pending']);
const BULK_ACTIONS = new Set(['activate', 'deactivate', 'suspend', 'assign-role']);

function tempPassword(): string {
  // readable but policy-compliant temporary password
  return `Vg!${randomBytes(6).toString('base64url')}9`;
}

/** Company-scoped user administration. Cross-company ids report not found. */
@Injectable()
export class UsersService {
  constructor(
    private readonly repo: UsersRepository,
    private readonly rbac: RbacService,
    private readonly passwords: PasswordService,
    private readonly store: AuthStore,
    private readonly audit: AuditService,
    @Inject(DB) private readonly db: Kysely<Database>,
  ) {}

  listForUser(companyId: number) {
    return this.repo.listByCompany(companyId);
  }

  listPaginated(companyId: number, query: Record<string, string | undefined>) {
    const q: UserListQuery = {
      search: query.search?.trim() || undefined,
      roleId: query.roleId ? Number(query.roleId) : undefined,
      accountStatus: query.accountStatus || undefined,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      sort: query.sort || 'id',
      order: query.order === 'desc' ? 'desc' : 'asc',
      page: Math.max(1, Number(query.page) || 1),
      pageSize: Math.min(200, Math.max(1, Number(query.pageSize) || 25)),
    };
    if ((q.from && Number.isNaN(q.from.getTime())) || (q.to && Number.isNaN(q.to.getTime()))) {
      throw new BadRequestException('Invalid date filter');
    }
    return this.repo.listPaginated(companyId, q);
  }

  async getForUser(companyId: number, id: number) {
    const user = await this.repo.findById(id);
    if (!user || user.company_id !== companyId) {
      throw new NotFoundException('User not found');
    }
    const [roles, overrides] = await Promise.all([
      this.rbac.listUserRoles(id, companyId),
      this.rbac.listOverrides(id, companyId),
    ]);
    return { ...user, roles, overrides };
  }

  async updateForUser(principal: AuthPrincipal, id: number, patch: UserPatch) {
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('User not found');
      }
      const after = await this.repo.update(id, patch, before.version, trx);
      if (!after) {
        throw new ConflictException('Record was modified by someone else');
      }
      await this.auditUser(principal, OP_EDIT, id, `User ${id} updated by ${principal.username}`, before, after, trx);
      return after;
    });
  }

  /** Admin-created account: temp password + forced reset on first login. */
  async createUser(
    principal: AuthPrincipal,
    input: { username?: string; name?: string; email?: string | null; phone?: string | null; roleIds?: number[] },
  ) {
    const username = input.username?.trim();
    const name = input.name?.trim();
    if (!username || !name) throw new BadRequestException('username and name are required');
    if (!/^[a-zA-Z0-9_.-]{3,50}$/.test(username)) {
      throw new BadRequestException('Username must be 3-50 chars: letters, digits, _ . -');
    }
    const temp = tempPassword();
    const hash = await this.passwords.hash(temp);
    const created = await this.db.transaction().execute(async (trx) => {
      const existing = await this.repo.findByUsername(username, principal.companyId);
      if (existing) throw new ConflictException('Username already exists in this company');
      const user = await this.repo.create(
        principal.companyId,
        {
          username,
          name,
          email: input.email?.trim() || null,
          phone: input.phone?.trim() || null,
          passwordHash: hash,
        },
        trx,
      );
      await this.auditUser(
        principal,
        OP_ADD,
        user.id,
        `User '${username}' created by ${principal.username} (temp password issued)`,
        null,
        { id: user.id, username, name, email: user.email },
        trx,
      );
      return user;
    });
    // role assignment runs in its own transaction (user row must be visible)
    if (input.roleIds?.length) {
      await this.rbac.assignRoles(principal, created.id, principal.companyId, input.roleIds);
    }
    // temp password returned once — never stored or logged
    return { user: created, temporaryPassword: temp };
  }

  /** Account lifecycle: active | inactive | suspended | pending. */
  async setAccountStatus(principal: AuthPrincipal, id: number, status: string) {
    if (!ACCOUNT_STATUSES.has(status)) {
      throw new BadRequestException(`status must be one of: ${[...ACCOUNT_STATUSES].join(', ')}`);
    }
    if (id === principal.id && status !== 'active') {
      throw new BadRequestException('You cannot change your own account status');
    }
    return this.db.transaction().execute(async (trx) => {
      const before = await this.repo.findById(id);
      if (!before || before.company_id !== principal.companyId) {
        throw new NotFoundException('User not found');
      }
      const after = await this.repo.setAccountStatus(id, status, trx);
      // suspended/inactive/pending => kill every live session immediately
      let revoked = 0;
      if (status !== 'active') {
        revoked = await this.store.revokeAllSessions(id);
      }
      await this.auditUser(
        principal,
        OP_EDIT,
        id,
        `Account status '${before.account_status}' -> '${status}' for user ${id} by ${principal.username}${revoked ? ` (${revoked} session(s) revoked)` : ''}`,
        { account_status: before.account_status },
        { account_status: status, sessions_revoked: revoked },
        trx,
      );
      return { ...after, sessions_revoked: revoked };
    });
  }

  async bulkAction(
    principal: AuthPrincipal,
    ids: number[],
    action: string,
    roleIds?: number[],
  ) {
    if (!BULK_ACTIONS.has(action)) {
      throw new BadRequestException(`action must be one of: ${[...BULK_ACTIONS].join(', ')}`);
    }
    const targets = [...new Set(ids)].filter((i) => i !== principal.id);
    if (targets.length === 0) throw new BadRequestException('No valid target users');
    const results: { id: number; ok: boolean; error?: string }[] = [];
    for (const id of targets) {
      try {
        if (action === 'assign-role') {
          await this.rbac.assignRoles(principal, id, principal.companyId, roleIds ?? []);
        } else {
          const status =
            action === 'activate' ? 'active' : action === 'deactivate' ? 'inactive' : 'suspended';
          await this.setAccountStatus(principal, id, status);
        }
        results.push({ id, ok: true });
      } catch (err) {
        results.push({ id, ok: false, error: (err as Error).message });
      }
    }
    await this.audit.record({
      userId: principal.id,
      companyId: principal.companyId,
      objectId: OBJECT_USERS,
      operationId: OP_EDIT,
      entityKey: principal.id,
      description: `Bulk ${action} on users [${targets.join(',')}] by ${principal.username}`,
      after: { results },
    });
    return { results };
  }

  /** Admin password reset: new temp password + forced change + sessions killed. */
  async resetPassword(principal: AuthPrincipal, id: number) {
    const user = await this.repo.findById(id);
    if (!user || user.company_id !== principal.companyId) {
      throw new NotFoundException('User not found');
    }
    const temp = tempPassword();
    const hash = await this.passwords.hash(temp);
    await this.db.transaction().execute(async (trx) => {
      await this.repo.setPasswordReset(id, hash, trx);
      await this.store.revokeAllSessions(id);
      await this.auditUser(
        principal,
        OP_EDIT,
        id,
        `Password reset for user ${id} by ${principal.username}`,
        null,
        { force_password_reset: true },
        trx,
      );
    });
    return { temporaryPassword: temp };
  }

  assignRoles(principal: AuthPrincipal, userId: number, companyId: number, roleIds: number[]) {
    return this.rbac.assignRoles(principal, userId, companyId, roleIds);
  }

  setOverrides(
    principal: AuthPrincipal,
    userId: number,
    companyId: number,
    overrides: Parameters<RbacService['setOverrides']>[3],
  ) {
    return this.rbac.setOverrides(principal, userId, companyId, overrides);
  }

  // ---- sessions (admin view of a user's devices) --------------------------------

  async userSessions(companyId: number, userId: number) {
    const user = await this.repo.findById(userId);
    if (!user || user.company_id !== companyId) throw new NotFoundException('User not found');
    return this.store.listSessions(userId);
  }

  async revokeUserSessions(principal: AuthPrincipal, userId: number) {
    const user = await this.repo.findById(userId);
    if (!user || user.company_id !== principal.companyId) {
      throw new NotFoundException('User not found');
    }
    const revoked = await this.store.revokeAllSessions(userId);
    await this.audit.record({
      userId: principal.id,
      companyId: principal.companyId,
      objectId: OBJECT_USERS,
      operationId: OP_EDIT,
      entityKey: userId,
      description: `All sessions revoked for user ${userId} by ${principal.username}`,
      after: { revoked },
    });
    return { revoked };
  }

  private async auditUser(
    principal: AuthPrincipal,
    opId: number,
    entityKey: number,
    description: string,
    before: unknown,
    after: unknown,
    trx?: Transaction<Database>,
  ) {
    await this.audit.record(
      {
        userId: principal.id,
        companyId: principal.companyId,
        objectId: OBJECT_USERS,
        operationId: opId,
        entityKey,
        description,
        before,
        after,
      },
      trx,
    );
  }
}
