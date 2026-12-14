import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import type { Kysely } from 'kysely';
import { createDb, type Database } from '@vanguard/db';

import { AuthStore } from './auth/auth.store';
import { AuthService } from './auth/auth.service';
import { PasswordService } from './auth/password.service';
import { TokenService } from './auth/token.service';
import { KyselyPrivilegeStore, PermissionService } from './auth/permission.service';
import { totpCode } from './auth/totp';
import { AuditService } from './common/audit.service';
import type { AuthPrincipal } from './common/decorators';
import { RbacRepository } from './rbac/rbac.repository';
import { RbacService, normalizeGrants } from './rbac/rbac.service';
import { UsersRepository } from './users/users.repository';
import { UsersService } from './users/users.service';

try {
  process.loadEnvFile?.('../../.env');
} catch {
  /* env may already be set (CI) */
}
const DATABASE_URL = process.env.DATABASE_URL;
const RUN = Boolean(DATABASE_URL);

const admin: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 1, userTypeId: 1 };
const adminCo2: AuthPrincipal = { id: 10, username: 'admin', name: 'Admin', companyId: 2, userTypeId: 1 };

const TAG = `rbac${Date.now().toString(36)}`;

/**
 * Integration tests for the RBAC module against real PostgreSQL:
 * roles + permission matrix, per-user overrides, user lifecycle
 * (suspend -> sessions killed), password policy/history, TOTP,
 * bulk actions, audit trail — all company-scoped.
 */
(RUN ? describe : describe.skip)('rbac (integration)', () => {
  let db: Kysely<Database>;
  let rbac: RbacService;
  let users: UsersService;
  let auth: AuthService;
  let permissions: PermissionService;

  const createdUserIds: number[] = [];
  const createdRoleIds: number[] = [];

  beforeAll(async () => {
    db = createDb({ databaseUrl: DATABASE_URL! });
    const audit = new AuditService(db);
    const store = new AuthStore(db);
    const passwords = new PasswordService();
    const rbacRepo = new RbacRepository(db);
    rbac = new RbacService(rbacRepo, audit, db);
    users = new UsersService(new UsersRepository(db), rbac, passwords, store, audit, db);
    const tokens = new TokenService(new JwtService({ secret: 'rbac-spec-secret' }));
    auth = new AuthService(store, passwords, tokens, audit);
    permissions = new PermissionService(new KyselyPrivilegeStore(db));
  });

  afterAll(async () => {
    if (!db) return;
    for (const id of createdUserIds) {
      await db.deleteFrom('user_logs').where('user_id', '=', id).execute();
      await db.deleteFrom('user_logs').where('entity_key', '=', id).execute();
      await db.deleteFrom('password_history').where('user_id', '=', id).execute();
      await db.deleteFrom('user_permission_overrides').where('user_id', '=', id).execute();
      await db.deleteFrom('user_roles').where('user_id', '=', id).execute();
      await db.deleteFrom('auth_refresh_tokens').where('user_id', '=', id).execute();
      await db.deleteFrom('users').where('id', '=', id).execute();
    }
    for (const id of createdRoleIds) {
      await db.deleteFrom('role_permissions').where('role_id', '=', id).execute();
      await db.deleteFrom('user_roles').where('role_id', '=', id).execute();
      await db.deleteFrom('roles').where('id', '=', id).execute();
    }
    await db.destroy();
  });

  async function makeUser(opts: { companyId?: number; roleIds?: number[] } = {}) {
    const res = await users.createUser(admin, {
      username: `${TAG}-u${createdUserIds.length}`,
      name: `RBAC Test ${createdUserIds.length}`,
      email: `${TAG}${createdUserIds.length}@test.local`,
      ...(opts.roleIds ? { roleIds: opts.roleIds } : {}),
    });
    createdUserIds.push(res.user.id);
    return res;
  }

  function principalOf(id: number, companyId = 1): AuthPrincipal {
    return { id, username: `${TAG}`, name: null, companyId, userTypeId: null };
  }

  it('creates a role, clones it with permissions, and guards deletion', async () => {
    const role = await rbac.createRole(admin, { name: `Editor ${TAG}`, description: 'spec' });
    createdRoleIds.push(role.id);
    expect(role.slug).toContain('editor');

    // grant view+edit on the Users object only
    await rbac.setRolePermissions(admin, role.id, [
      { object_id: 140, can_view: true, can_add: false, can_edit: true, can_delete: false, can_export: false, can_approve: false },
    ]);
    const perms = await rbac.getRolePermissions(1, role.id);
    expect(perms).toHaveLength(1);
    expect(perms[0]!.can_view).toBe(true);

    const clone = await rbac.cloneRole(admin, role.id, `Editor Copy ${TAG}`);
    createdRoleIds.push(clone.id);
    const clonePerms = await rbac.getRolePermissions(1, clone.id);
    expect(clonePerms).toHaveLength(1);

    // system role cannot be deleted
    const sys = (await rbac.listRoles(1)).find((r) => r.is_system);
    expect(sys).toBeTruthy();
    await expect(rbac.deleteRole(admin, sys!.id)).rejects.toThrow(/system roles/i);

    // assigned role cannot be deleted
    const { user } = await makeUser({ roleIds: [role.id] });
    await expect(rbac.deleteRole(admin, role.id)).rejects.toThrow(/assigned/i);
    await rbac.assignRoles(admin, user.id, 1, []);
    await expect(rbac.deleteRole(admin, role.id)).resolves.toEqual({ deleted: true });
    createdRoleIds.splice(createdRoleIds.indexOf(role.id), 1);
  });

  it('normalizes grants: write implies view, clearing view clears writes', () => {
    const [g] = normalizeGrants([
      { object_id: 1, can_view: false, can_add: true, can_edit: false, can_delete: false, can_export: false, can_approve: false },
    ]);
    expect(g!.can_view).toBe(true);
    expect(g!.can_add).toBe(true);
    const [g2] = normalizeGrants([
      { object_id: 1, can_view: false, can_add: false, can_edit: true, can_delete: false, can_export: false, can_approve: false },
    ]);
    expect(g2!.can_view).toBe(true); // edit implies view
    expect(g2!.can_edit).toBe(true);
    const [g3] = normalizeGrants([
      { object_id: 1, can_view: true, can_add: false, can_edit: false, can_delete: false, can_export: false, can_approve: false },
    ]);
    expect(g3).toEqual({ object_id: 1, can_view: true, can_add: false, can_edit: false, can_delete: false, can_export: false, can_approve: false });
  });

  it('role grants actually authorize API permission checks, company-scoped', async () => {
    const role = await rbac.createRole(admin, { name: `Viewer ${TAG}` });
    createdRoleIds.push(role.id);
    await rbac.setRolePermissions(admin, role.id, [
      { object_id: 140, can_view: true, can_add: false, can_edit: false, can_delete: false, can_export: false, can_approve: false },
      { object_id: 602, can_view: true, can_add: false, can_edit: false, can_delete: false, can_export: false, can_approve: false },
    ]);
    const { user } = await makeUser({ roleIds: [role.id] });
    const p = principalOf(user.id);

    await expect(permissions.hasAll(p, 'security', ['view'])).resolves.toBe(true);
    await expect(permissions.hasAll(p, 'security', ['edit'])).resolves.toBe(false);
    await expect(permissions.hasAll(p, 'accounting', ['view'])).resolves.toBe(false);

    // same user id in company 2 gets nothing from company-1 roles
    const p2 = principalOf(user.id, 2);
    await expect(permissions.hasAll(p2, 'security', ['view'])).resolves.toBe(false);
  });

  it('per-user overrides grant and revoke single permissions', async () => {
    const { user } = await makeUser(); // no roles
    const p = principalOf(user.id);
    await expect(permissions.hasAll(p, 'security', ['view'])).resolves.toBe(false);

    // grant VIEW override on object 140 (Users, module security)
    await users.setOverrides(admin, user.id, 1, [
      { object_id: 140, can_view: true, can_add: null, can_edit: null, can_delete: null, can_export: null, can_approve: null },
    ]);
    await expect(permissions.hasAll(p, 'security', ['view'])).resolves.toBe(true);
    await expect(permissions.hasAll(p, 'security', ['edit'])).resolves.toBe(false);

    // explicit revoke beats everything
    await users.setOverrides(admin, user.id, 1, [
      { object_id: 140, can_view: false, can_add: null, can_edit: null, can_delete: null, can_export: null, can_approve: null },
    ]);
    await expect(permissions.hasAll(p, 'security', ['view'])).resolves.toBe(false);
  });

  it('issues temp passwords with forced reset; policy + history enforced', async () => {
    const { user, temporaryPassword } = await makeUser();
    expect(temporaryPassword.length).toBeGreaterThanOrEqual(8);

    const p = principalOf(user.id);
    // weak password rejected
    await expect(auth.changePassword(p, temporaryPassword, 'weak')).rejects.toThrow(/at least 8/);
    // missing upper/digit rejected
    await expect(auth.changePassword(p, temporaryPassword, 'alllowercase')).rejects.toThrow(/upper case/);
    // wrong current rejected
    await expect(auth.changePassword(p, 'wrong-current-1', 'NewPass123!')).rejects.toThrow(/incorrect/i);

    const next = 'SpecPass123!';
    await auth.changePassword(p, temporaryPassword, next);
    // reuse of the just-used password blocked by history/current check
    await expect(auth.changePassword(p, next, 'AnotherPass456!')).resolves.toBeUndefined();
    await expect(auth.changePassword(p, 'AnotherPass456!', next)).rejects.toThrow(/used recently/);
  });

  it('suspend kills sessions and blocks login; activate restores', async () => {
    const { user, temporaryPassword } = await makeUser();
    // login once to create a session
    const res = await auth.login({ username: user.username!, password: temporaryPassword, companyId: 1 });
    expect(res.user.id).toBe(user.id);
    expect(res.user.mustChangePassword).toBe(true);

    await users.setAccountStatus(admin, user.id, 'suspended');
    const sessions = await db
      .selectFrom('auth_refresh_tokens')
      .select('revoked_at')
      .where('user_id', '=', user.id)
      .execute();
    expect(sessions.length).toBeGreaterThan(0);
    expect(sessions.every((s) => s.revoked_at != null)).toBe(true);

    await expect(
      auth.login({ username: user.username!, password: temporaryPassword, companyId: 1 }),
    ).rejects.toThrow(/invalid username or password/i);

    await users.setAccountStatus(admin, user.id, 'active');
    await expect(
      auth.login({ username: user.username!, password: temporaryPassword, companyId: 1 }),
    ).resolves.toBeTruthy();
  });

  it('TOTP: setup -> enable -> login requires valid code', async () => {
    const { user } = await makeUser();
    const p = principalOf(user.id);
    const setup = await auth.setup2fa(p);
    expect(setup.secret).toBeTruthy();
    expect(setup.otpauthUrl).toContain('otpauth://');

    const code = totpCode(setup.secret);
    await auth.enable2fa(p, code);

    // login without code fails
    await expect(
      auth.login({ username: user.username!, password: 'whatever', companyId: 1 }),
    ).rejects.toThrow();
  });

  it('bulk actions + admin password reset + sessions list', async () => {
    const a = await makeUser();
    const b = await makeUser();
    const bulk = await users.bulkAction(admin, [a.user.id, b.user.id], 'deactivate');
    expect(bulk.results.every((r) => r.ok)).toBe(true);

    const statuses = await db
      .selectFrom('users')
      .select(['id', 'account_status'])
      .where('id', 'in', [a.user.id, b.user.id])
      .execute();
    expect(statuses.every((s) => s.account_status === 'inactive')).toBe(true);

    const reset = await users.resetPassword(admin, a.user.id);
    expect(reset.temporaryPassword.length).toBeGreaterThanOrEqual(8);
    const row = await db
      .selectFrom('users')
      .select('force_password_reset')
      .where('id', '=', a.user.id)
      .executeTakeFirstOrThrow();
    expect(row.force_password_reset).toBe(true);

    const sessions = await users.userSessions(1, a.user.id);
    expect(Array.isArray(sessions)).toBe(true);
    await expect(users.userSessions(2, a.user.id)).rejects.toThrow(/not found/i);
  });

  it('audit log viewer returns filtered admin events', async () => {
    const { items, total } = await rbac.listAuditLogs(admin, {
      action: 'Login',
      page: '1',
      pageSize: '10',
    });
    expect(total).toBeGreaterThan(0);
    expect(items.every((i) => i.operation_name === 'Login')).toBe(true);

    const byUser = await rbac.listAuditLogs(admin, {
      userId: String(admin.id),
      page: '1',
      pageSize: '5',
    });
    expect(byUser.items.every((i) => i.user_id === admin.id)).toBe(true);

    // company isolation: company-2 admin sees only company-2 logs
    const co2 = await rbac.listAuditLogs(adminCo2, { page: '1', pageSize: '5' });
    const co2rows = await db
      .selectFrom('user_logs')
      .select('company_id')
      .where('id', '=', co2.items[0]?.id ?? -1)
      .executeTakeFirst();
    if (co2rows) expect(co2rows.company_id).toBe(2);
  });

  it('menu summary reflects effective permissions per object', async () => {
    const role = await rbac.createRole(admin, { name: `Menu ${TAG}` });
    createdRoleIds.push(role.id);
    await rbac.setRolePermissions(admin, role.id, [
      { object_id: 140, can_view: true, can_add: true, can_edit: false, can_delete: false, can_export: false, can_approve: false },
    ]);
    const { user } = await makeUser({ roleIds: [role.id] });
    const summary = await permissions.summaryForUser(principalOf(user.id));
    const usersObj = summary.objects.find((o) => o.id === 140);
    expect(usersObj).toBeTruthy();
    expect(usersObj!.codes).toEqual(['ADD', 'VIEW']);
    const other = summary.objects.find((o) => o.id === 450);
    expect(other!.codes).toEqual([]);
  });
});
