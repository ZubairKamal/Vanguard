import { Inject, Injectable } from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Kysely } from 'kysely';
import type { Database } from '@vanguard/db';

/**
 * Read-only queries used by the assistant. Every method takes companyId and
 * scopes by it — the assistant never accepts a company id from the user.
 */
@Injectable()
export class AssistantRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  /** Latest recorded delay reason per job card, for one company. */
  async latestDelayReasons(companyId: number): Promise<Map<number, string>> {
    const rows = await this.db
      .selectFrom('job_delays as jd')
      .innerJoin('delay_reasons as dr', 'dr.id', 'jd.delay_reason_id')
      .select(['jd.job_card_id', 'dr.description', 'jd.delay_date'])
      .where('jd.company_id', '=', companyId)
      .orderBy('jd.delay_date', 'desc')
      .execute();
    const map = new Map<number, string>();
    for (const r of rows) {
      if (r.job_card_id != null && r.description != null && !map.has(r.job_card_id)) {
        map.set(r.job_card_id, r.description);
      }
    }
    return map;
  }
}
