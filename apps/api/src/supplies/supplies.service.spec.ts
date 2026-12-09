import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database, SupplyRow } from '@vanguard/db';

import { SuppliesService } from './supplies.service';
import type { SuppliesRepository } from './supplies.repository';
import type { AuditService } from '../common/audit.service';
import type { AuthPrincipal } from '../common/decorators';
import type { PaginationParams } from '../common/pagination';

const user: AuthPrincipal = {
  id: 10,
  username: 'admin',
  name: 'Admin',
  companyId: 1,
  userTypeId: 1,
};

const supply: SupplyRow = {
  id: 7,
  description: 'A4 Paper 80gsm',
  quantity: 100,
  reorder_level: 20,
  company_id: 1,
  status_id: 10,
  version: 1,
  created_at: new Date(),
  updated_at: new Date(),
};

function makeService(repo: Partial<SuppliesRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new SuppliesService(repo as SuppliesRepository, audit, db),
    audit,
  };
}

describe('SuppliesService', () => {
  it('passes pagination params through', async () => {
    const page = { data: [supply], total: 1, page: 2, pageSize: 10 };
    const listByCompany = vi.fn(async () => page);
    const { service } = makeService({ listByCompany });
    const p: PaginationParams = { page: 2, pageSize: 10, offset: 10, q: 'paper' };
    await expect(service.listForUser(1, p)).resolves.toEqual(page);
    expect(listByCompany).toHaveBeenCalledWith(1, p);
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...supply, company_id: 2 })),
    });
    await expect(service.getForUser(1, 7)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates starting at quantity 0 and writes add-audit', async () => {
    const created = { ...supply, id: 77, quantity: 0 };
    const repo = {
      nextId: vi.fn(async () => 77),
      create: vi.fn(async () => created),
    };
    const { service, audit } = makeService(repo);
    const result = await service.createForUser(user, { description: 'Ink' });
    expect(result).toMatchObject({ id: 77 });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 132, operationId: 2, entityKey: 77 }),
      expect.anything(),
    );
  });

  it('rejects invalid reorder_level', async () => {
    const { service } = makeService({});
    await expect(
      service.createForUser(user, { reorder_level: -5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never writes quantity through update', async () => {
    const repo = {
      findById: vi.fn(async () => supply),
      update: vi.fn(async () => ({ ...supply, version: 2 })),
    };
    const { service } = makeService(repo);
    await service.updateForUser(user, 7, { description: 'New desc' });
    const patch = (repo.update.mock.calls[0] as unknown as [number, Record<string, unknown>])[1];
    expect(patch).not.toHaveProperty('quantity');
  });

  it('denies cross-company discard and writes no audit', async () => {
    const repo = {
      findById: vi.fn(async () => ({ ...supply, company_id: 2 })),
      update: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(service.discardForUser(user, 7)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns conflict on version mismatch', async () => {
    const repo = {
      findById: vi.fn(async () => supply),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 7, { description: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
