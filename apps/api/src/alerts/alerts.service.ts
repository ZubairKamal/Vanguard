import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type Job } from 'bullmq';
import { sql, type Kysely } from 'kysely';
import type { Database, NotificationRow } from '@vanguard/db';
import { DB } from '../db/database.module';
import { JobBoardGateway } from '../job-board/job-board.gateway';

const QUEUE_NAME = 'job-alerts';
const SCAN_JOB = 'scan';
const DEFAULT_INTERVAL_MS = 60_000;
const DEADLINE_WINDOW_HOURS = 24;

interface AlertCandidate {
  company_id: number;
  type: 'deadline' | 'delayed' | 'low_stock';
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: number | null;
  dedupe_key: string;
}

/**
 * BullMQ + Redis scheduler for job-board alerts. Every interval it scans for
 * upcoming deadlines, overdue jobs and low stock, then inserts a notification
 * per finding. Dedupe is enforced twice: BullMQ repeatables never stack, and
 * the notifications (company_id, dedupe_key) unique index makes a repeated
 * scan a no-op — alerts are never duplicated. Every row and every socket
 * emit carries company_id / a company room, so nothing crosses companies.
 *
 * Without REDIS_URL the scheduler stays off (scanAndNotify remains callable
 * directly, e.g. in tests).
 */
@Injectable()
export class AlertsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AlertsService.name);
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    private readonly config: ConfigService,
    @Inject(DB) private readonly db: Kysely<Database>,
    private readonly gateway: JobBoardGateway,
  ) {}

  async onModuleInit(): Promise<void> {
    const url = this.config.get<string>('REDIS_URL');
    if (!url) {
      this.logger.warn('REDIS_URL not set — job alert scheduler disabled');
      return;
    }
    // Fail fast when Redis is unreachable so the API still boots.
    const ioredis = await import('ioredis');
    const Redis = (ioredis.Redis ?? ioredis.default) as typeof ioredis.default;
    const probe = new Redis(url, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 2000,
    });
    try {
      await probe.connect();
      await probe.ping();
    } catch (err) {
      probe.disconnect();
      this.logger.warn(
        `Redis unreachable (${(err as Error).message}) — job alert scheduler disabled`,
      );
      return;
    }
    probe.disconnect();
    const connection = { ...redisOptions(url), maxRetriesPerRequest: null as null };
    this.queue = new Queue(QUEUE_NAME, { connection });
    this.worker = new Worker(
      QUEUE_NAME,
      async (job: Job) => {
        if (job.name === SCAN_JOB) await this.scanAndNotify();
      },
      { connection, concurrency: 1 },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`alert job ${job?.id} failed: ${err.message}`),
    );
    const every = Number(this.config.get<string>('ALERT_SCAN_INTERVAL_MS')) || DEFAULT_INTERVAL_MS;
    await this.queue.add(SCAN_JOB, {}, { repeat: { every }, jobId: `${QUEUE_NAME}-${SCAN_JOB}` });
    this.logger.log(`alert scheduler started (every ${every}ms)`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }

  /** One scan pass. Returns the notifications actually inserted (deduped). */
  async scanAndNotify(): Promise<NotificationRow[]> {
    const candidates = await this.collectCandidates();
    if (candidates.length === 0) return [];
    const inserted = await this.db
      .insertInto('notifications')
      .values(candidates)
      .onConflict((oc) => oc.columns(['company_id', 'dedupe_key']).doNothing())
      .returningAll()
      .execute() as NotificationRow[];
    for (const row of inserted) {
      this.gateway.emitToCompany(row.company_id, 'notification', row);
    }
    return inserted;
  }

  private async collectCandidates(): Promise<AlertCandidate[]> {
    const out: AlertCandidate[] = [];
    const now = new Date();
    const soon = new Date(now.getTime() + DEADLINE_WINDOW_HOURS * 3600_000);
    const today = now.toISOString().slice(0, 10);

    const jobs = await sql<{
      id: number;
      company_id: number;
      stage: string;
      end_date: Date;
      description: string | null;
    }>`
      select jc.id, jc.company_id, jc.stage, jc.end_date, pj.description
        from job_cards jc
        left join print_jobs pj on pj.id = jc.print_job_id
       where jc.status_id is distinct from 40
         and jc.end_date is not null
         and jc.stage <> 'delivery'
    `.execute(this.db);

    for (const j of jobs.rows) {
      const label = j.description ? `"${j.description}"` : `job card #${j.id}`;
      const end = j.end_date.toISOString().slice(0, 10);
      if (j.end_date <= now) {
        out.push({
          company_id: j.company_id,
          type: 'delayed',
          title: `Delayed job: ${label}`,
          body: `End date ${end} has passed (stage: ${j.stage}).`,
          entity_type: 'job_card',
          entity_id: j.id,
          dedupe_key: `delayed:${j.id}:${today}`,
        });
      } else if (j.end_date <= soon) {
        out.push({
          company_id: j.company_id,
          type: 'deadline',
          title: `Deadline approaching: ${label}`,
          body: `End date ${end} is within ${DEADLINE_WINDOW_HOURS}h (stage: ${j.stage}).`,
          entity_type: 'job_card',
          entity_id: j.id,
          dedupe_key: `deadline:${j.id}:${end}`,
        });
      }
    }

    const lowItems = await sql<{ id: number; company_id: number; material: string | null; size: string | null; quantity: number; reorder_level: number | null }>`
      select id, company_id, material, size, quantity, reorder_level from items
       where reorder_level is not null and quantity <= reorder_level
    `.execute(this.db);
    for (const it of lowItems.rows) {
      const label = [it.material, it.size].filter(Boolean).join(' ') || `item #${it.id}`;
      out.push({
        company_id: it.company_id,
        type: 'low_stock',
        title: `Low stock: ${label}`,
        body: `On hand ${it.quantity}, reorder level ${it.reorder_level}.`,
        entity_type: 'item',
        entity_id: it.id,
        dedupe_key: `lowstock:item:${it.id}:${today}`,
      });
    }

    const lowSupplies = await sql<{ id: number; company_id: number; description: string | null; quantity: number; reorder_level: number | null }>`
      select id, company_id, description, quantity, reorder_level from supplies
       where reorder_level is not null and quantity <= reorder_level
    `.execute(this.db);
    for (const s of lowSupplies.rows) {
      out.push({
        company_id: s.company_id,
        type: 'low_stock',
        title: `Low stock: ${s.description ?? `supply #${s.id}`}`,
        body: `On hand ${s.quantity}, reorder level ${s.reorder_level}.`,
        entity_type: 'supply',
        entity_id: s.id,
        dedupe_key: `lowstock:supply:${s.id}:${today}`,
      });
    }

    return out;
  }
}

function redisOptions(url: string) {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: Number(u.port) || 6379,
    username: u.username ? decodeURIComponent(u.username) : undefined,
    password: u.password ? decodeURIComponent(u.password) : undefined,
    db: u.pathname && u.pathname !== '/' ? Number(u.pathname.slice(1)) : undefined,
  };
}
