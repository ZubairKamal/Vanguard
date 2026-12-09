import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database, ItemRow } from '@vanguard/db';

import { ItemsService } from './items.service';
import type { ItemsRepository } from './items.repository';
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

const item: ItemRow = {
  id: 5,
  type: 'Paper',
  branch: null,
  size: 'A4',
  material: null,
  process: null,
  quantity: 0,
  reorder_level: 10,
  company_id: 1,
  status_id: 10,
  version: 1,
  created_at: new Date(),
  updated_at: new Date(),
};

function makeService(repo: Partial<ItemsRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new ItemsService(repo as ItemsRepository, audit, db),
    audit,
  };
}

describe('ItemsService', () => {
  it('passes pagination params through to the repository', async () => {
    const page = { data: [item], total: 1, page: 1, pageSize: 20 };
    const listByCompany = vi.fn(async () => page);
    const { service } = makeService({ listByCompany });
    const p: PaginationParams = { page: 1, pageSize: 20, offset: 0, q: 'paper' };
    await expect(service.listForUser(1, p)).resolves.toEqual(page);
    expect(listByCompany).toHaveBeenCalledWith(1, p);
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...item, company_id: 2 })),
    });
    await expect(service.getForUser(1, 5)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('creates with auto-assigned id, quantity 0 and add-audit', async () => {
    const created = { ...item, id: 42 };
    const repo = {
      nextId: vi.fn(async () => 42),
      create: vi.fn(async () => created),
    };
    const { service, audit } = makeService(repo);
    const result = await service.createForUser(user, { type: 'Paper', reorder_level: 10 });
    expect(result).toMatchObject({ id: 42 });
    expect(repo.create).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ id: 42, type: 'Paper' }),
      expect.anything(),
    );
    // quantity is never part of the create input
    const createArgs = repo.create.mock.calls[0] as unknown as [number, Record<string, unknown>];
    expect(createArgs[1]).not.toHaveProperty('quantity');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 131, operationId: 2, entityKey: 42 }),
      expect.anything(),
    );
  });

  it('rejects a negative reorder_level', async () => {
    const { service } = makeService({});
    await expect(
      service.createForUser(user, { reorder_level: -1 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('never writes quantity through update', async () => {
    const repo = {
      findById: vi.fn(async () => item),
      update: vi.fn(async () => ({ ...item, version: 2 })),
    };
    const { service } = makeService(repo);
    // quantity is not part of ItemPatch — attempting it is a type error at
    // compile time; at runtime the repo patch simply cannot carry it.
    await service.updateForUser(user, 5, { type: 'Card', reorder_level: 3 });
    const patch = (repo.update.mock.calls[0] as unknown as [number, Record<string, unknown>])[1];
    expect(patch).not.toHaveProperty('quantity');
    expect(patch).toMatchObject({ type: 'Card', reorder_level: 3 });
  });

  it('denies cross-company updates and writes no audit', async () => {
    const repo = {
      findById: vi.fn(async () => ({ ...item, company_id: 2 })),
      update: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(service.updateForUser(user, 5, { type: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('returns conflict on version mismatch', async () => {
    const repo = {
      findById: vi.fn(async () => item),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 5, { type: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('discards idempotently with discard-audit', async () => {
    const discarded = { ...item, status_id: 40, version: 2 };
    const repo = {
      findById: vi.fn(async () => item),
      update: vi.fn(async () => discarded),
    };
    const { service, audit } = makeService(repo);
    const result = await service.discardForUser(user, 5);
    expect(result.status_id).toBe(40);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ operationId: 5, entityKey: 5 }),
      expect.anything(),
    );
  });
});
