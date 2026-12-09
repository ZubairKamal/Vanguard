import { Inject, Injectable } from '@nestjs/common';
import { checkDatabaseHealth } from '@vanguard/db';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';

import { DB } from '../db/database.module';

@Injectable()
export class HealthService {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  async checkDatabase(): Promise<boolean> {
    try {
      return await checkDatabaseHealth(this.db);
    } catch {
      return false;
    }
  }
}
