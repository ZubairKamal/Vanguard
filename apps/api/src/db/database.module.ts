import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createDb } from '@vanguard/db';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';

export const DB = 'VANGUARD_DB';

@Global()
@Module({
  providers: [
    {
      provide: DB,
      inject: [ConfigService],
      useFactory: (config: ConfigService): Kysely<Database> => {
        const databaseUrl = config.get<string>('DATABASE_URL');
        if (!databaseUrl) {
          throw new Error('DATABASE_URL is not configured');
        }
        return createDb({ databaseUrl });
      },
    },
    {
      // destroys the pg pool on shutdown
      provide: 'DB_LIFECYCLE',
      inject: [DB],
      useFactory: (db: Kysely<Database>) => ({
        onApplicationShutdown: () => db.destroy(),
      }),
    },
  ],
  exports: [DB],
})
export class DatabaseModule {}
