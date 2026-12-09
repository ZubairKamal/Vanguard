import { Inject, Injectable } from '@nestjs/common';
import type { Kysely, Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';

type Executor = Kysely<Database> | Transaction<Database>;

export interface IdempotencyRecord {
  entity_type: string;
  entity_id: number;
}

/**
 * Double-submit protection for POST endpoints. The client sends an
 * `Idempotency-Key` (header or body field); a repeated key returns the
 * originally created entity instead of creating a duplicate.
 * Unique (company_id, key) makes concurrent duplicates fail safe — the
 * loser re-reads and returns the winner's entity.
 */
@Injectable()
export class IdempotencyService {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async find(companyId: number, key: string): Promise<IdempotencyRecord | undefined> {
    return this.db
      .selectFrom('idempotency_keys')
      .select(['entity_type', 'entity_id'])
      .where('company_id', '=', companyId)
      .where('key', '=', key)
      .executeTakeFirst();
  }

  async record(
    companyId: number,
    key: string,
    entityType: string,
    entityId: number,
    trx: Executor,
  ): Promise<void> {
    await trx
      .insertInto('idempotency_keys')
      .values({ company_id: companyId, key, entity_type: entityType, entity_id: entityId })
      .execute();
  }

  /** True when err is a unique-violation on idempotency_keys. */
  static isKeyConflict(err: unknown): boolean {
    const e = err as { code?: string };
    return e?.code === '23505';
  }
}

/** Extracts the idempotency key from header or body (body wins if both). */
export function idempotencyKey(
  header: string | undefined,
  body: { idempotency_key?: string } | undefined,
): string | undefined {
  const k = body?.idempotency_key?.trim() || header?.trim();
  return k && k.length <= 200 ? k : undefined;
}
