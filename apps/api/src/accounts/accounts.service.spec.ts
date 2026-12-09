import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { AccountRow, Database } from '@vanguard/db';

import { AccountsService } from './accounts.service';
import type { AccountsRepository } from './accounts.repository';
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

const account: AccountRow = {
  id: 100,
  name: 'Cash in Hand',
  parent_type: 2,
  description: null,
  is_debit_nature: true,
  balance: '0.0000',
  company_id: 1,
  status_id: 10,
  version: 1,
  created_at: new Date(),
  updated_at: new Date(),
};

function makeService(repo: Partial<AccountsRepository>) {
  const audit = { record: vi.fn(async () => undefined) } as unknown as AuditService;
  const db = {
    transaction: () => ({ execute: (cb: (trx: unknown) => Promise<unknown>) => cb({}) }),
  } as unknown as Kysely<Database>;
  return {
    service: new AccountsService(repo as AccountsRepository, audit, db),
    audit,
  };
}

describe('AccountsService', () => {
  it('passes pagination params through to the repository', async () => {
    const page = { data: [account], total: 1, page: 2, pageSize: 10 };
    const listByCompany = vi.fn(async () => page);
    const { service } = makeService({ listByCompany });
    const p: PaginationParams = { page: 2, pageSize: 10, offset: 10, q: 'cash' };
    await expect(service.listForUser(1, p)).resolves.toEqual(page);
    expect(listByCompany).toHaveBeenCalledWith(1, p);
  });

  it('returns own-company account', async () => {
    const { service } = makeService({ findById: vi.fn(async () => account) });
    await expect(service.getForUser(1, 100)).resolves.toMatchObject({ id: 100 });
  });

  it('denies cross-company reads as not found', async () => {
    const { service } = makeService({
      findById: vi.fn(async () => ({ ...account, company_id: 2 })),
    });
    await expect(service.getForUser(1, 100)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects create without a name', async () => {
    const { service, audit } = makeService({});
    await expect(service.createForUser(user, { name: '  ' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('rejects invalid parent_type', async () => {
    const { service } = makeService({});
    await expect(
      service.createForUser(user, { name: 'X', parent_type: 9 }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('creates with auto-assigned id and writes add-audit', async () => {
    const created = { ...account, id: 999, name: 'New Head' };
    const repo = {
      nextId: vi.fn(async () => 999),
      findById: vi.fn(async () => undefined),
      create: vi.fn(async () => created),
    };
    const { service, audit } = makeService(repo);
    const result = await service.createForUser(user, { name: 'New Head' });
    expect(result).toMatchObject({ id: 999 });
    expect(repo.create).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ id: 999, name: 'New Head' }),
      expect.anything(),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 10,
        companyId: 1,
        objectId: 60,
        operationId: 2,
        entityKey: 999,
        after: created,
      }),
      expect.anything(),
    );
  });

  it('rejects duplicate account code', async () => {
    const repo = {
      nextId: vi.fn(async () => 100),
      findById: vi.fn(async () => account),
      create: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(
      service.createForUser(user, { id: 100, name: 'Dup' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(repo.create).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('denies cross-company updates as not found and writes no audit', async () => {
    const repo = {
      findById: vi.fn(async () => ({ ...account, company_id: 2 })),
      update: vi.fn(),
    };
    const { service, audit } = makeService(repo);
    await expect(service.updateForUser(user, 100, { name: 'X' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('updates with optimistic lock and writes before/after audit', async () => {
    const after = { ...account, name: 'Petty Cash', version: 2 };
    const repo = {
      findById: vi.fn(async () => account),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    const result = await service.updateForUser(user, 100, { name: 'Petty Cash' });
    expect(result).toMatchObject({ version: 2 });
    expect(repo.update).toHaveBeenCalledWith(100, { name: 'Petty Cash' }, 1, expect.anything());
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        objectId: 60,
        operationId: 3,
        entityKey: 100,
        before: account,
        after,
      }),
      expect.anything(),
    );
  });

  it('rejects on version conflict', async () => {
    const repo = {
      findById: vi.fn(async () => account),
      update: vi.fn(async () => undefined),
    };
    const { service } = makeService(repo);
    await expect(service.updateForUser(user, 100, { name: 'X' })).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('discards via status_id 40 with discard-audit', async () => {
    const after = { ...account, status_id: 40, version: 2 };
    const repo = {
      findById: vi.fn(async () => account),
      update: vi.fn(async () => after),
    };
    const { service, audit } = makeService(repo);
    const result = await service.discardForUser(user, 100);
    expect(result).toMatchObject({ status_id: 40 });
    expect(repo.update).toHaveBeenCalledWith(
      100,
      { status_id: 40 },
      1,
      expect.anything(),
    );
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ objectId: 60, operationId: 5, entityKey: 100 }),
      expect.anything(),
    );
  });

  it('discard is idempotent for already-discarded rows', async () => {
    const discarded = { ...account, status_id: 40 };
    const repo = { findById: vi.fn(async () => discarded), update: vi.fn() };
    const { service, audit } = makeService(repo);
    await expect(service.discardForUser(user, 100)).resolves.toMatchObject({ status_id: 40 });
    expect(repo.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });
});
