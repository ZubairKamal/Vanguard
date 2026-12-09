import { Inject, Injectable } from '@nestjs/common';
import { sql, type Kysely, type Transaction } from 'kysely';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';

type Executor = Kysely<Database> | Transaction<Database>;

export interface AuditEntry {
  userId: number;
  companyId: number;
  objectId: number;
  operationId: number;
  entityKey: number;
  description: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Audit trail -> user_logs (who, when, what, before, after).
 * `record` accepts an optional transaction so entity writes and their
 * audit row commit or roll back together.
 */
@Injectable()
export class AuditService {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async record(entry: AuditEntry, executor: Executor = this.db): Promise<void> {
    await executor
      .insertInto('user_logs')
      .values({
        user_id: entry.userId,
        company_id: entry.companyId,
        object_id: entry.objectId,
        operation_id: entry.operationId,
        occurred_at: new Date(),
        entity_key: entry.entityKey,
        description: entry.description,
        before_state: entry.before === undefined ? null : sql`${JSON.stringify(entry.before)}::jsonb`,
        after_state: entry.after === undefined ? null : sql`${JSON.stringify(entry.after)}::jsonb`,
      })
      .execute();
  }
}
