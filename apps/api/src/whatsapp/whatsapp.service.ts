import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Queue, Worker, type Job } from 'bullmq';
import { sql, type Kysely } from 'kysely';
import type { Database, WhatsAppMessageRow, WhatsAppTemplateRow } from '@vanguard/db';
import { DB } from '../db/database.module';
import type { PaginationParams, Paginated } from '../common/pagination';
import {
  CloudApiWhatsAppProvider,
  SandboxWhatsAppProvider,
  WHATSAPP_PROVIDER,
  type WhatsAppProvider,
} from './whatsapp.provider';

const QUEUE_NAME = 'whatsapp-outbox';
const SCAN_JOB = 'scan';
const SEND_JOB = 'send';
const DEFAULT_SCAN_MS = 3_600_000;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_MS = 60_000;
const REMINDER_WINDOW_DAYS = 3;

const KIND_PAYMENT = 'payment_reminder';
const KIND_DELIVERY = 'delivery_reminder';
type ReminderKind = 'payment_reminder' | 'delivery_reminder';

const DEFAULT_BODIES: Record<ReminderKind, string> = {
  [KIND_PAYMENT]:
    'Dear {{customer_name}}, this is a reminder that invoice {{document}} for {{amount}} was due on {{due_date}}. Please arrange payment at your earliest convenience. Thank you.',
  [KIND_DELIVERY]:
    'Dear {{customer_name}}, your order {{order_number}} is scheduled for delivery on {{delivery_date}}. Please contact us if you have any questions. Thank you.',
};

interface PaymentCandidate {
  id: number;
  company_id: number;
  customer_id: number;
  customer_name: string | null;
  phone: string;
  document: string;
  amount: number;
  outstanding: number;
  due_date: Date;
}

interface DeliveryCandidate {
  id: number;
  company_id: number;
  customer_id: number;
  customer_name: string | null;
  phone: string;
  order_number: string | null;
  delivery_date: Date;
}

/**
 * WhatsApp payment/delivery reminders.
 *
 * Guarantees:
 *  - OPT-IN: candidates require customers.whatsapp_opt_in = true and a phone;
 *    the send path re-checks opt-in immediately before calling the provider,
 *    so a revoked opt-in can never result in a message.
 *  - NEVER TWICE: whatsapp_messages (company_id, dedupe_key) is unique and the
 *    insert uses ON CONFLICT DO NOTHING — only newly inserted rows are queued.
 *    The send claim only accepts status 'queued', so a message is sent at most
 *    once per queued row; retries reuse the same row.
 */
@Injectable()
export class WhatsAppService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(WhatsAppService.name);
  private queue?: Queue;
  private worker?: Worker;
  private readonly provider: WhatsAppProvider;

  constructor(
    private readonly config: ConfigService,
    @Inject(DB) private readonly db: Kysely<Database>,
    @Inject(WHATSAPP_PROVIDER) provider: WhatsAppProvider | undefined,
  ) {
    this.provider =
      provider ??
      (config.get<string>('WHATSAPP_PROVIDER') === 'cloud' &&
      config.get<string>('WHATSAPP_ACCESS_TOKEN') &&
      config.get<string>('WHATSAPP_PHONE_NUMBER_ID')
        ? new CloudApiWhatsAppProvider(
            config.get<string>('WHATSAPP_ACCESS_TOKEN')!,
            config.get<string>('WHATSAPP_PHONE_NUMBER_ID')!,
            config.get<string>('WHATSAPP_API_VERSION') ?? 'v21.0',
          )
        : new SandboxWhatsAppProvider());
  }

  async onModuleInit(): Promise<void> {
    const url = this.config.get<string>('REDIS_URL');
    if (!url) {
      this.logger.warn('REDIS_URL not set — WhatsApp reminder scheduler disabled');
      return;
    }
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
        `Redis unreachable (${(err as Error).message}) — WhatsApp scheduler disabled`,
      );
      return;
    }
    probe.disconnect();
    const connection = { ...redisOptions(url), maxRetriesPerRequest: null as null };
    this.queue = new Queue(QUEUE_NAME, { connection });
    this.worker = new Worker(
      QUEUE_NAME,
      async (job: Job) => {
        if (job.name === SCAN_JOB) await this.scanAndQueue();
        else if (job.name === SEND_JOB) await this.deliver(Number(job.data.messageId));
      },
      { connection, concurrency: 1 },
    );
    this.worker.on('failed', (job, err) =>
      this.logger.error(`whatsapp job ${job?.id} failed: ${err.message}`),
    );
    const every =
      Number(this.config.get<string>('WHATSAPP_SCAN_INTERVAL_MS')) || DEFAULT_SCAN_MS;
    await this.queue.add(SCAN_JOB, {}, { repeat: { every }, jobId: `${QUEUE_NAME}-${SCAN_JOB}` });
    this.logger.log(`whatsapp scheduler started (every ${every}ms, provider=${this.provider.name})`);
  }

  async onModuleDestroy(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
  }

  // -------------------------------------------------------------------------
  // Scan: collect reminder candidates and queue deduped messages.
  // -------------------------------------------------------------------------

  /** One scan pass. Returns the message rows actually inserted (deduped). */
  async scanAndQueue(): Promise<WhatsAppMessageRow[]> {
    const inserted: WhatsAppMessageRow[] = [];
    for (const c of await this.paymentCandidates()) {
      const row = await this.enqueue(c.company_id, c.customer_id, KIND_PAYMENT, 'special_journal', c.id, {
        phone: c.phone,
        dedupeKey: `pay:${c.id}:${isoDate(c.due_date)}`,
        vars: {
          customer_name: c.customer_name ?? '',
          document: c.document,
          amount: money(c.outstanding),
          due_date: isoDate(c.due_date),
        },
      });
      if (row) inserted.push(row);
    }
    for (const c of await this.deliveryCandidates()) {
      const row = await this.enqueue(c.company_id, c.customer_id, KIND_DELIVERY, 'sales_order', c.id, {
        phone: c.phone,
        dedupeKey: `del:${c.id}:${isoDate(c.delivery_date)}`,
        vars: {
          customer_name: c.customer_name ?? '',
          order_number: c.order_number ?? `#${c.id}`,
          delivery_date: isoDate(c.delivery_date),
        },
      });
      if (row) inserted.push(row);
    }
    return inserted;
  }

  private async paymentCandidates(): Promise<PaymentCandidate[]> {
    const res = await sql<{
      id: number;
      company_id: number;
      customer_id: number;
      customer_name: string | null;
      phone: string;
      invoice_number: string | null;
      amount: string | null;
      paid_amount: string | null;
      due_date: Date;
    }>`
      select sj.id, sj.company_id, sj.customer_id, c.name as customer_name,
             c.whatsapp_phone as phone, sj.invoice_number, sj.amount, sj.paid_amount, sj.due_date
        from special_journals sj
        join customers c on c.id = sj.customer_id
       where sj.voucher_type_id = 12
         and sj.status_id = 90
         and sj.due_date is not null
         and sj.due_date::date <= current_date + make_interval(days => ${REMINDER_WINDOW_DAYS})
         and coalesce(sj.paid_amount, 0) < coalesce(sj.amount, 0)
         and c.whatsapp_opt_in = true
         and c.whatsapp_phone is not null
         and c.status_id is distinct from 40
    `.execute(this.db);
    return res.rows.map((r) => ({
      id: r.id,
      company_id: r.company_id,
      customer_id: r.customer_id,
      customer_name: r.customer_name,
      phone: r.phone,
      document: r.invoice_number ?? `SJ-${r.id}`,
      amount: Number(r.amount ?? 0),
      outstanding: Number(r.amount ?? 0) - Number(r.paid_amount ?? 0),
      due_date: r.due_date,
    }));
  }

  private async deliveryCandidates(): Promise<DeliveryCandidate[]> {
    const res = await sql<{
      id: number;
      company_id: number;
      customer_id: number;
      customer_name: string | null;
      phone: string;
      number: string | null;
      delivery_date: Date;
    }>`
      select so.id, so.company_id, so.customer_id, c.name as customer_name,
             c.whatsapp_phone as phone, so.number, so.delivery_date
        from sales_orders so
        join customers c on c.id = so.customer_id
       where so.delivery_date is not null
         and so.delivery_date::date between current_date and current_date + make_interval(days => ${REMINDER_WINDOW_DAYS})
         and so.status_id is distinct from 40
         and c.whatsapp_opt_in = true
         and c.whatsapp_phone is not null
         and c.status_id is distinct from 40
    `.execute(this.db);
    return res.rows.map((r) => ({
      id: r.id,
      company_id: r.company_id,
      customer_id: r.customer_id,
      customer_name: r.customer_name,
      phone: r.phone,
      order_number: r.number,
      delivery_date: r.delivery_date,
    }));
  }

  /** Render + insert the outbox row (dedupe) and schedule the send. */
  private async enqueue(
    companyId: number,
    customerId: number,
    kind: ReminderKind,
    entityType: string,
    entityId: number,
    msg: { phone: string; dedupeKey: string; vars: Record<string, string> },
  ): Promise<WhatsAppMessageRow | null> {
    const template = await this.activeTemplate(companyId, kind);
    if (!template) return null;
    const body = renderTemplate(template.body, msg.vars);
    const inserted = (await this.db
      .insertInto('whatsapp_messages')
      .values({
        company_id: companyId,
        customer_id: customerId,
        template_id: template.id,
        kind,
        entity_type: entityType,
        entity_id: entityId,
        phone: msg.phone,
        body,
        dedupe_key: msg.dedupeKey,
        status: 'queued',
      })
      .onConflict((oc) => oc.columns(['company_id', 'dedupe_key']).doNothing())
      .returningAll()
      .execute()) as WhatsAppMessageRow[];
    const row = inserted[0];
    if (!row || !this.queue) return row ?? null;
    await this.queue.add(SEND_JOB, { messageId: row.id }, { jobId: `wa-send-${row.id}-1` });
    return row;
  }

  private async activeTemplate(companyId: number, kind: ReminderKind): Promise<WhatsAppTemplateRow | null> {
    const existing = await this.db
      .selectFrom('whatsapp_templates')
      .selectAll()
      .where('company_id', '=', companyId)
      .where('kind', '=', kind)
      .executeTakeFirst();
    if (existing) return existing.is_active ? existing : null;
    // Auto-provision the default body for companies created after migration.
    const created = (await this.db
      .insertInto('whatsapp_templates')
      .values({ company_id: companyId, kind, name: kind, body: DEFAULT_BODIES[kind] })
      .onConflict((oc) => oc.columns(['company_id', 'kind']).doNothing())
      .returningAll()
      .execute()) as WhatsAppTemplateRow[];
    return created[0] ?? null;
  }

  // -------------------------------------------------------------------------
  // Outbox delivery with retry.
  // -------------------------------------------------------------------------

  /** Deliver one queued message. Safe to call directly (tests) or via BullMQ. */
  async deliver(messageId: number): Promise<void> {
    const msg = await this.db
      .selectFrom('whatsapp_messages')
      .selectAll()
      .where('id', '=', messageId)
      .executeTakeFirst();
    if (!msg || msg.status === 'sent' || msg.status === 'skipped') return;

    // Claim: only a 'queued' row can be sent — a sent/skipped/failed row is
    // never picked up again, so nothing goes out twice.
    const claimed = await this.db
      .updateTable('whatsapp_messages')
      .set({ status: 'sending', attempts: sql`attempts + 1`, updated_at: sql`now()` })
      .where('id', '=', messageId)
      .where('status', '=', 'queued')
      .returning(['id', 'attempts'])
      .executeTakeFirst();
    if (!claimed) return;

    try {
      // Re-check opt-in at send time: a revoked opt-in must not send.
      const customer = await this.db
        .selectFrom('customers')
        .select(['whatsapp_opt_in', 'whatsapp_phone', 'status_id'])
        .where('id', '=', msg.customer_id)
        .executeTakeFirst();
      const phone = customer?.whatsapp_phone;
      if (
        !customer ||
        customer.status_id === 40 ||
        customer.whatsapp_opt_in !== true ||
        !phone
      ) {
        await this.markSkipped(msg.id, 'customer opt-in revoked or missing');
        return;
      }
      if (phone !== msg.phone) {
        await this.db
          .updateTable('whatsapp_messages')
          .set({ phone, updated_at: sql`now()` })
          .where('id', '=', msg.id)
          .execute();
      }

      const result = await this.provider.send({ to: phone, body: msg.body });
      await this.db
        .updateTable('whatsapp_messages')
        .set({
          status: 'sent',
          provider_message_id: result.providerMessageId,
          sent_at: sql`now()`,
          updated_at: sql`now()`,
        })
        .where('id', '=', msg.id)
        .execute();
    } catch (err) {
      const attempts = claimed.attempts;
      const lastError = (err as Error).message.slice(0, 500);
      if (attempts < MAX_ATTEMPTS) {
        await this.db
          .updateTable('whatsapp_messages')
          .set({ status: 'queued', last_error: lastError, updated_at: sql`now()` })
          .where('id', '=', msg.id)
          .execute();
        if (this.queue) {
          await this.queue.add(
            SEND_JOB,
            { messageId: msg.id },
            {
              jobId: `wa-send-${msg.id}-r${attempts}`,
              delay: RETRY_BASE_MS * attempts,
            },
          );
        }
      } else {
        await this.db
          .updateTable('whatsapp_messages')
          .set({ status: 'failed', last_error: lastError, updated_at: sql`now()` })
          .where('id', '=', msg.id)
          .execute();
      }
    }
  }

  /** Requeue a failed/skipped message (opt-in is re-verified at send time). */
  async retryMessage(companyId: number, id: number): Promise<WhatsAppMessageRow> {
    const msg = await this.db
      .selectFrom('whatsapp_messages')
      .selectAll()
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .executeTakeFirst();
    if (!msg) throw new NotFoundException('message not found');
    if (msg.status !== 'failed' && msg.status !== 'skipped') {
      throw new BadRequestException(`cannot retry a message with status '${msg.status}'`);
    }
    const updated = (await this.db
      .updateTable('whatsapp_messages')
      .set({ status: 'queued', last_error: null, updated_at: sql`now()` })
      .where('id', '=', id)
      .returningAll()
      .execute()) as WhatsAppMessageRow[];
    if (this.queue) {
      await this.queue.add(
        SEND_JOB,
        { messageId: id },
        { jobId: `wa-send-${id}-m${Date.now()}` },
      );
    } else {
      // No Redis: deliver inline so the endpoint still works.
      await this.deliver(id);
    }
    return updated[0]!;
  }

  /** Stale 'sending' rows (crash between provider call and status write). */
  async failStaleSending(): Promise<number> {
    const res = await this.db
      .updateTable('whatsapp_messages')
      .set({
        status: 'failed',
        last_error: 'send outcome unknown (worker interrupted)',
        updated_at: sql`now()`,
      })
      .where('status', '=', 'sending')
      .where('updated_at', '<', sql<Date>`now() - interval '15 minutes'`)
      .executeTakeFirst();
    return Number(res.numUpdatedRows ?? 0);
  }

  private async markSkipped(id: number, reason: string): Promise<void> {
    await this.db
      .updateTable('whatsapp_messages')
      .set({ status: 'skipped', last_error: reason, updated_at: sql`now()` })
      .where('id', '=', id)
      .execute();
  }

  // -------------------------------------------------------------------------
  // Templates & opt-ins & log (REST surface).
  // -------------------------------------------------------------------------

  listTemplates(companyId: number): Promise<WhatsAppTemplateRow[]> {
    return this.db
      .selectFrom('whatsapp_templates')
      .selectAll()
      .where('company_id', '=', companyId)
      .orderBy('kind')
      .execute() as Promise<WhatsAppTemplateRow[]>;
  }

  async updateTemplate(
    companyId: number,
    id: number,
    input: { name?: string; body?: string; is_active?: boolean },
  ): Promise<WhatsAppTemplateRow> {
    const patch: Record<string, unknown> = { updated_at: sql`now()` };
    if (input.name !== undefined) {
      if (typeof input.name !== 'string' || input.name.trim().length === 0 || input.name.length > 120) {
        throw new BadRequestException('name is required (max 120 characters)');
      }
      patch.name = input.name.trim();
    }
    if (input.body !== undefined) {
      if (typeof input.body !== 'string' || input.body.trim().length === 0 || input.body.length > 2000) {
        throw new BadRequestException('body is required (max 2000 characters)');
      }
      patch.body = input.body;
    }
    if (input.is_active !== undefined) patch.is_active = Boolean(input.is_active);
    const row = (await this.db
      .updateTable('whatsapp_templates')
      .set(patch)
      .where('id', '=', id)
      .where('company_id', '=', companyId)
      .returningAll()
      .executeTakeFirst()) as WhatsAppTemplateRow | undefined;
    if (!row) throw new NotFoundException('template not found');
    return row;
  }

  /** Customers eligible for opt-in management (id, name, phone, flag). */
  listOptIns(companyId: number, params: PaginationParams) {
    const q = this.db
      .selectFrom('customers')
      .select(['id', 'name', 'acronym', 'contact', 'whatsapp_phone', 'whatsapp_opt_in', 'status_id'])
      .where('company_id', '=', companyId)
      .where('status_id', 'is distinct from', 40)
      .orderBy('name')
      .$if(Boolean(params.q), (qb) =>
        qb.where((eb) =>
          eb.or([
            eb('name', 'ilike', `%${params.q}%`),
            eb('acronym', 'ilike', `%${params.q}%`),
            eb('whatsapp_phone', 'ilike', `%${params.q}%`),
          ]),
        ),
      );
    const pageSize = Math.min(params.pageSize, 200);
    const offset = (params.page - 1) * pageSize;
    return Promise.all([
      q.limit(pageSize).offset(offset).execute(),
      this.db
        .selectFrom('customers')
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .where('company_id', '=', companyId)
        .where('status_id', 'is distinct from', 40)
        .executeTakeFirstOrThrow(),
    ]).then(([data, cnt]) => ({
      data,
      total: Number(cnt.c),
      page: params.page,
      pageSize,
    }) satisfies Paginated<(typeof data)[number]>);
  }

  async setOptIn(
    companyId: number,
    customerId: number,
    input: { opt_in?: boolean; phone?: string | null },
  ) {
    const customer = await this.db
      .selectFrom('customers')
      .select(['id'])
      .where('id', '=', customerId)
      .where('company_id', '=', companyId)
      .where('status_id', 'is distinct from', 40)
      .executeTakeFirst();
    if (!customer) throw new NotFoundException('customer not found');
    if (input.phone !== undefined && input.phone !== null && input.phone.length > 40) {
      throw new BadRequestException('phone must be at most 40 characters');
    }
    const patch: Record<string, unknown> = { updated_at: sql`now()` };
    if (input.opt_in !== undefined) patch.whatsapp_opt_in = Boolean(input.opt_in);
    if (input.phone !== undefined) patch.whatsapp_phone = input.phone;
    await this.db.updateTable('customers').set(patch).where('id', '=', customerId).execute();
    return this.db
      .selectFrom('customers')
      .select(['id', 'name', 'whatsapp_phone', 'whatsapp_opt_in'])
      .where('id', '=', customerId)
      .executeTakeFirstOrThrow();
  }

  listMessages(
    companyId: number,
    params: PaginationParams & {
      kind?: string | undefined;
      status?: string | undefined;
      customerId?: number | undefined;
    },
  ) {
    const pageSize = Math.min(params.pageSize, 200);
    const offset = params.offset ?? (params.page - 1) * pageSize;
    const base = () =>
      this.db
        .selectFrom('whatsapp_messages')
        .selectAll()
        .where('company_id', '=', companyId)
        .$if(Boolean(params.kind), (qb) => qb.where('kind', '=', params.kind!))
        .$if(Boolean(params.status), (qb) => qb.where('status', '=', params.status as WhatsAppMessageRow['status']))
        .$if(params.customerId !== undefined, (qb) =>
          qb.where('customer_id', '=', params.customerId!),
        )
        .orderBy('id', 'desc');
    const countBase = () =>
      this.db
        .selectFrom('whatsapp_messages')
        .select((eb) => eb.fn.countAll<number>().as('c'))
        .where('company_id', '=', companyId)
        .$if(Boolean(params.kind), (qb) => qb.where('kind', '=', params.kind!))
        .$if(Boolean(params.status), (qb) => qb.where('status', '=', params.status as WhatsAppMessageRow['status']))
        .$if(params.customerId !== undefined, (qb) =>
          qb.where('customer_id', '=', params.customerId!),
        );
    return Promise.all([
      base().limit(pageSize).offset(offset).execute(),
      countBase().executeTakeFirstOrThrow(),
    ]).then(([data, cnt]) => ({
      data,
      total: Number(cnt.c),
      page: params.page,
      pageSize,
    }) satisfies Paginated<WhatsAppMessageRow>);
  }
}

// ---------------------------------------------------------------------------

function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function money(n: number): string {
  return n.toFixed(2);
}

/** {{key}} substitution from a fixed var map; unknown placeholders are blanked. */
export function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z_]+)\s*\}\}/g, (_m, key: string) => vars[key] ?? '');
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
