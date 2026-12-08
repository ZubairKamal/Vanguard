import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { checkDatabaseHealth, createDb } from '@vanguard/db';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';

@Injectable()
export class HealthService implements OnModuleInit, OnModuleDestroy {
  private db!: Kysely<Database>;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    const databaseUrl = this.config.get<string>('DATABASE_URL');
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is not configured');
    }
    this.db = createDb({ databaseUrl });
  }

  async onModuleDestroy(): Promise<void> {
    await this.db?.destroy();
  }

  async checkDatabase(): Promise<boolean> {
    try {
      return await checkDatabaseHealth(this.db);
    } catch {
      return false;
    }
  }
}
