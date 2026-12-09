import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { Database, VendorRow } from '@vanguard/db';

import { VendorsService } from './vendors.service';
import type { VendorsRepository } from './vendors.repository';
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

const vendor: VendorRow = {
  id: 1,
  acronym: 'PAY',
  title: 'Mr',
  name: 'Paper House',
  address: 'Paper Market, Lahore',
  balance: '0.0000',
  term_days: 30,
  rate: '0.0000',
  company_id: 1,
  status_id: 10,
  version: 1,
  created_at: new Date(),
  updated_at: new Date(),
};

const params: PaginationParams = { page: 1, pageSize: 20, offset: 0 };

function makeService(repo: Partial<VendorsRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new VendorsService(repo as VendorsRepository, audit, db),
    audit,
  };
}

describe('VendorsService', () => {
  it('passes pagination params through to the repository', async () => {
    const page = { data: [vendor], total: 1, page: 1, pageSize: 20 };
    const listByCompany = vi.fn(async () => page);
    const { service } = makeService({ listByCompany });
    await expect(service.listForUser(1, params)).resolves.toEqual(page);
    expect(listByCompany).toHaveBeenCalledWith(1, params);
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...vendor, company_id: 2 })),
    });
    await expect(service.getForUser(1, 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects create without a name or with a float rate', async () => {
    const { service, audit } = makeService({});
    await expect(service.createForUser(user, { name: '  ' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.createForUser(user, { name: 'X', rate: '12.5.3' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates and writes add-audit with object 90', async () => {
    const created = { ...vendor, id: 7, name: 'New Vendor', rate: '1250.00' };
    const repo = { create: vi.fn(async () => created) };
    const { service, audit } = makeService(repo);
    const result = await service.createForUser(user, { name: 'New Vendor', rate: '1250.00' });
    expect(result).toMatchObject({ id: 7, rate: '1250.00' });
    expect(repo.create).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ name: 'New Vendor', rate: '1250.00' }),
      expect.anything(),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 10,
        companyId: 1,
        objectId: 90,
        operationId: 2,
        entityKey: 7,
        after: created,
      }),
      expect.anything(),
    );
  });

  it('denies cross-company updates and discards as not found', async () => {
    const foreign = { ...vendor, company_id: 2 };
    const repo = {
      findById: vi.fn(async () => foreign),
      update: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(service.updateForUser(user, 1, { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.discardForUser(user, 1)).rejects.toBeInstanceOf(NotFoundException);
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('updates with optimistic lock and writes before/after audit', async () => {
    const after = { ...vendor, name: 'Renamed', version: 2 };
    const repo = {
      findById: vi.fn(async () => vendor),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    await service.updateForUser(user, 1, { name: 'Renamed' });
    expect(repo.update).toHaveBeenCalledWith(1, { name: 'Renamed' }, 1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 90, operationId: 3, before: vendor, after }),
      expect.anything(),
    );
  });

  it('rejects on version conflict', async () => {
    const repo = {
      findById: vi.fn(async () => vendor),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 1, { name: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('discards via status_id 40 with discard-audit', async () => {
    const after = { ...vendor, status_id: 40, version: 2 };
    const repo = {
      findById: vi.fn(async () => vendor),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    await service.discardForUser(user, 1);
    expect(repo.update).toHaveBeenCalledWith(1, { status_id: 40 }, 1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 90, operationId: 5, entityKey: 1 }),
      expect.anything(),
    );
  });
});
