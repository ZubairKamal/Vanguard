import { Inject, Injectable } from '@nestjs/common';
import type { Database, JobCardRow, JobDelayRow, NotificationRow } from '@vanguard/db';
import { DB } from '../db/database.module';
import type { Kysely, Transaction } from 'kysely';

type Executor = Kysely<Database> | Transaction<Database>;

export interface BoardCard {
  id: number;
  stage: string;
  status_id: number | null;
  job_name: string | null;
  order_number: string | null;
  customer_name: string | null;
  machine: string | null;
  start_date: Date | null;
  end_date: Date | null;
  bulk_quantity: string | null;
  impressions: string | null;
  total_amount: string | null;
  remarks: string | null;
  version: number;
}

@Injectable()
export class JobBoardRepository {
  constructor(@Inject(DB) private readonly db: Kysely<Database>) {}

  /** Live (non-discarded) job cards with display joins, for one company. */
  async boardCards(
    companyId: number,
    executor: Executor = this.db,
  ): Promise<BoardCard[]> {
    return executor
      .selectFrom('job_cards as jc')
      .leftJoin('print_jobs as pj', 'pj.id', 'jc.print_job_id')
      .leftJoin('sales_orders as so', 'so.id', 'jc.sales_order_id')
      .leftJoin('customers as cu', 'cu.id', 'so.customer_id')
      .leftJoin('machines as m', 'm.id', 'jc.machine_id')
      .select([
        'jc.id',
        'jc.stage',
        'jc.status_id',
        'jc.start_date',
        'jc.end_date',
        'jc.bulk_quantity',
        'jc.impressions',
        'jc.total_amount',
        'jc.remarks',
        'jc.version',
        'pj.description as job_name',
        'so.number as order_number',
        'cu.name as customer_name',
        'm.acronym as machine',
      ])
      .where('jc.company_id', '=', companyId)
      .where('jc.status_id', 'is distinct from', 40)
      .orderBy('jc.end_date', 'asc')
      .execute() as Promise<BoardCard[]>;
  }

  async findJobCard(id: number, executor?: Executor): Promise<JobCardRow | undefined> {
    const q = (executor ?? this.db).selectFrom('job_cards').selectAll().where('id', '=', id);
    return q.executeTakeFirst() as Promise<JobCardRow | undefined>;
  }

  async updateStage(id: number, stage: string, expectedVersion: number, executor?: Executor) {
    const res = await (executor ?? this.db)
      .updateTable('job_cards')
      .set({ stage: stage as JobCardRow['stage'], version: expectedVersion + 1, updated_at: new Date() })
      .where('id', '=', id)
      .where('version', '=', expectedVersion)
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  async listDelayReasons() {
    return this.db.selectFrom('delay_reasons').selectAll().orderBy('description').execute();
  }

  async createDelayReason(description: string) {
    return this.db
      .insertInto('delay_reasons')
      .values({ description })
      .returningAll()
      .executeTakeFirstOrThrow();
  }

  async updateDelayReason(id: number, description: string) {
    const res = await this.db
      .updateTable('delay_reasons')
      .set({ description, updated_at: new Date() })
      .where('id', '=', id)
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0 ? this.db.selectFrom('delay_reasons').selectAll().where('id', '=', id).executeTakeFirstOrThrow() : undefined;
  }

  async listDelaysForJobCard(jobCardId: number, companyId: number): Promise<JobDelayRow[]> {
    return this.db
      .selectFrom('job_delays')
      .selectAll()
      .where('job_card_id', '=', jobCardId)
      .where('company_id', '=', companyId)
      .orderBy('delay_date', 'desc')
      .execute() as Promise<JobDelayRow[]>;
  }

  async findDelay(id: number, companyId: number, executor: Executor = this.db): Promise<JobDelayRow | undefined> {
    return executor
      .selectFrom('job_delays')
      .selectAll()
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst() as Promise<JobDelayRow | undefined>;
  }

  async createDelay(
    values: {
      delay_reason_id: number;
      job_card_id: number;
      machine_id: number;
      start_date?: Date | null;
      end_date?: Date | null;
      remarks?: string | null;
      company_id: number;
    },
    executor: Executor = this.db,
  ): Promise<JobDelayRow> {
    return executor
      .insertInto('job_delays')
      .values({ ...values, delay_date: new Date(), status_id: 10 })
      .returningAll()
      .executeTakeFirstOrThrow() as Promise<JobDelayRow>;
  }

  async listNotifications(companyId: number, limit = 50): Promise<NotificationRow[]> {
    return this.db
      .selectFrom('notifications')
      .selectAll()
      .where('company_id', '=', companyId)
      .orderBy('created_at', 'desc')
      .limit(limit)
      .execute() as Promise<NotificationRow[]>;
  }

  async unreadCount(companyId: number): Promise<number> {
    const r = await this.db
      .selectFrom('notifications')
      .select((eb) => eb.fn.countAll<number>().as('c'))
      .where('company_id', '=', companyId)
      .where('read_at', 'is', null)
      .executeTakeFirstOrThrow();
    return Number(r.c);
  }

  async markRead(id: number, companyId: number): Promise<boolean> {
    const res = await this.db
      .updateTable('notifications')
      .set({ read_at: new Date() })
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .where('read_at', 'is', null)
      .executeTakeFirst();
    return Number(res.numUpdatedRows) > 0;
  }

  async markAllRead(companyId: number): Promise<number> {
    const res = await this.db
      .updateTable('notifications')
      .set({ read_at: new Date() })
      .where('company_id', '=', companyId)
      .where('read_at', 'is', null)
      .executeTakeFirst();
    return Number(res.numUpdatedRows);
  }
}
