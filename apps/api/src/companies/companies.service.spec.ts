import { ConflictException, NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database } from '@vanguard/db';

import { CompaniesService } from './companies.service';
import type { CompaniesRepository } from './companies.repository';
import type { AuditService } from '../common/audit.service';
import type { AuthPrincipal } from '../common/decorators';

const user: AuthPrincipal = {
  id: 11,
  username: 'admin',
  name: 'Admin',
  companyId: 1,
  userTypeId: 1,
};

const company = {
  id: 1,
  name: 'Vision Enterprises',
  gst_number: 'GST-001',
  ntn_number: 'NTN-001',
  address: 'Main Office',
  contact: '0300',
  status_id: 10,
  version: 3,
  created_at: new Date(),
  updated_at: new Date(),
};

function makeService(repo: Partial<CompaniesRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  // transaction().execute(cb) just invokes cb with a dummy trx
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new CompaniesService(repo as CompaniesRepository, audit, db),
    audit,
  };
}

describe('CompaniesService', () => {
  it('returns the company for the caller’s own company', async () => {
    const { service } = makeService({ findById: vi.fn(async () => company) });
    await expect(service.getForUser(1, 1)).resolves.toMatchObject({ id: 1 });
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...company, id: 2 })),
    });
    await expect(service.getForUser(1, 2)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('denies cross-company updates as not found and writes no audit', async () => {
    const repo = {
      findById: vi.fn(async () => ({ ...company, id: 2 })),
      update: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(service.updateForUser(user, 2, { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('updates own company with optimistic lock and writes before/after audit', async () => {
    const after = { ...company, name: 'New Name', version: 4 };
    const repo = {
      findById: vi.fn(async () => company),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    const result = await service.updateForUser(user, 1, { name: 'New Name' });
    expect(result).toMatchObject({ name: 'New Name', version: 4 });
    expect(repo.update).toHaveBeenCalledWith(1, { name: 'New Name' }, 3, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 11,
        companyId: 1,
        objectId: 600,
        operationId: 3,
        entityKey: 1,
        before: company,
        after,
      }),
      expect.anything(),
    );
  });

  it('rejects on version conflict', async () => {
    const repo = {
      findById: vi.fn(async () => company),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 1, { name: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
