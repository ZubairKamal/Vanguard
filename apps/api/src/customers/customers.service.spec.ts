import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { CustomerRow, Database } from '@vanguard/db';

import { CustomersService } from './customers.service';
import type { CustomersRepository } from './customers.repository';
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

const customer: CustomerRow = {
  id: 1,
  acronym: 'REC',
  title: 'Mr',
  name: 'Al-Noor Traders',
  address: 'Main Market, Lahore',
  contact: '0300-1111111',
  balance: '0.0000',
  term_days: 30,
  gst_number: null,
  ntn_number: null,
  credit_limit: null,
  whatsapp_opt_in: false,
  whatsapp_phone: null,
  company_id: 1,
  status_id: 10,
  version: 1,
  created_at: new Date(),
  updated_at: new Date(),
};

function makeService(repo: Partial<CustomersRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new CustomersService(repo as CustomersRepository, audit, db),
    audit,
  };
}

describe('CustomersService', () => {
  it('passes pagination params through to the repository', async () => {
    const page = { data: [customer], total: 1, page: 2, pageSize: 10 };
    const listByCompany = vi.fn(async () => page);
    const { service } = makeService({ listByCompany });
    const p: PaginationParams = { page: 2, pageSize: 10, offset: 10, q: 'noor' };
    await expect(service.listForUser(1, p)).resolves.toEqual(page);
    expect(listByCompany).toHaveBeenCalledWith(1, p);
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...customer, company_id: 2 })),
    });
    await expect(service.getForUser(1, 1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects create without a name or with bad term_days', async () => {
    const { service, audit } = makeService({});
    await expect(service.createForUser(user, { name: '' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.createForUser(user, { name: 'X', term_days: -5 }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('creates and writes add-audit with object 80', async () => {
    const created = { ...customer, id: 42, name: 'New Customer' };
    const repo = { create: vi.fn(async () => created) };
    const { service, audit } = makeService(repo);
    const result = await service.createForUser(user, { name: 'New Customer', term_days: 15 });
    expect(result).toMatchObject({ id: 42 });
    expect(repo.create).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ name: 'New Customer', term_days: 15 }),
      expect.anything(),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 10,
        companyId: 1,
        objectId: 80,
        operationId: 2,
        entityKey: 42,
        after: created,
      }),
      expect.anything(),
    );
  });

  it('denies cross-company updates and discards as not found', async () => {
    const foreign = { ...customer, company_id: 2 };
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
    const after = { ...customer, name: 'Renamed', version: 2 };
    const repo = {
      findById: vi.fn(async () => customer),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    await service.updateForUser(user, 1, { name: 'Renamed' });
    expect(repo.update).toHaveBeenCalledWith(1, { name: 'Renamed' }, 1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 80, operationId: 3, before: customer, after }),
      expect.anything(),
    );
  });

  it('rejects on version conflict', async () => {
    const repo = {
      findById: vi.fn(async () => customer),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 1, { name: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('discards via status_id 40 with discard-audit', async () => {
    const after = { ...customer, status_id: 40, version: 2 };
    const repo = {
      findById: vi.fn(async () => customer),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    await service.discardForUser(user, 1);
    expect(repo.update).toHaveBeenCalledWith(1, { status_id: 40 }, 1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 80, operationId: 5, entityKey: 1 }),
      expect.anything(),
    );
  });
});
