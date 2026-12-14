import { describe, expect, it, vi } from 'vitest';

import { KyselyPrivilegeStore, PermissionService, type PrivilegeStore } from './permission.service';
import type { AuthPrincipal } from '../common/decorators';

const user: AuthPrincipal = {
  id: 11,
  username: 'accountant',
  name: null,
  companyId: 1,
  userTypeId: 2,
};

function fakeStore(overrides: Partial<PrivilegeStore> = {}): PrivilegeStore {
  return {
    findModuleId: vi.fn(async () => 7),
    grantedCodes: vi.fn(async () => new Set(['VIEW', 'EDIT'])),
    effectiveObjectCodes: vi.fn(async () => new Map()),
    menuSummary: vi.fn(async () => ({ objects: [], modules: [] })),
    ...overrides,
  };
}

describe('PermissionService', () => {
  it('grants when every required action code is present', async () => {
    const svc = new PermissionService(fakeStore());
    await expect(svc.hasAll(user, 'settings', ['view', 'edit'])).resolves.toBe(true);
  });

  it('denies when one required action is missing', async () => {
    const svc = new PermissionService(fakeStore());
    await expect(svc.hasAll(user, 'settings', ['view', 'delete'])).resolves.toBe(false);
  });

  it('denies when the module cannot be resolved', async () => {
    const svc = new PermissionService(fakeStore({ findModuleId: async () => null }));
    await expect(svc.hasAll(user, 'nonexistent', ['view'])).resolves.toBe(false);
  });

  it('denies when the user has no grants in the module', async () => {
    const svc = new PermissionService(fakeStore({ grantedCodes: async () => new Set() }));
    await expect(svc.hasAll(user, 'settings', ['view'])).resolves.toBe(false);
  });

  it('propagates store errors so the guard can fail closed', async () => {
    const svc = new PermissionService(
      fakeStore({
        grantedCodes: () => Promise.reject(new Error('db down')),
      }),
    );
    await expect(svc.hasAll(user, 'settings', ['view'])).rejects.toThrow('db down');
  });

  it('bypasses checks for the legacy superuser (10/10)', async () => {
    const store = fakeStore({ findModuleId: vi.fn(async () => null) });
    const svc = new PermissionService(store);
    const superuser: AuthPrincipal = { ...user, id: 10, companyId: 10 };
    await expect(svc.hasAll(superuser, 'anything', ['view', 'delete', 'reverse'])).resolves.toBe(
      true,
    );
    expect(store.findModuleId).not.toHaveBeenCalled();
  });

  it('does not bypass for user 10 in a different company', async () => {
    const svc = new PermissionService(fakeStore({ grantedCodes: async () => new Set() }));
    const notSuper: AuthPrincipal = { ...user, id: 10, companyId: 1 };
    await expect(svc.hasAll(notSuper, 'settings', ['view'])).resolves.toBe(false);
  });
});

describe('KyselyPrivilegeStore', () => {
  it('is instantiable with a db handle', () => {
    expect(new KyselyPrivilegeStore({} as never)).toBeInstanceOf(KyselyPrivilegeStore);
  });
});
