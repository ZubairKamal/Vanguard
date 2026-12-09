import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Inject } from '@nestjs/common';
import { DB } from '../db/database.module';
import type { Database } from '@vanguard/db';
import type { Kysely } from 'kysely';
import { CurrentUser, RequirePermissions } from '../common/decorators';
import type { AuthUser } from '@vanguard/shared';

/** Minimal machine lookup for pickers (id, acronym, name). */
@ApiTags('machines')
@Controller('machines')
export class MachinesController {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  @Get()
  @RequirePermissions('production', 'view')
  async list(@CurrentUser() user: AuthUser) {
    const rows = await this.db
      .selectFrom('machines')
      .select(['id', 'acronym', 'name'])
      .where('company_id', '=', user.companyId)
      .orderBy('id')
      .execute();
    return { data: rows };
  }
}
