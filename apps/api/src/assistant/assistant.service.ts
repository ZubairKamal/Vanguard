import { Injectable } from '@nestjs/common';
import type { AuthPrincipal } from '../common/decorators';
import { PermissionService } from '../auth/permission.service';
import { JobBoardRepository, type BoardCard } from '../job-board/job-board.repository';
import { AssistantRepository } from './assistant.repository';
import { INTENTS, matchIntent, normalizeQuestion, type AssistantIntentId, type IntentMatch } from './intents';

export interface AssistantAnswer {
  answer: string;
  intent: AssistantIntentId | null;
  /** false when the user lacks the permission the intent requires. */
  allowed: boolean;
  /** The rows the answer was built from (already company-scoped). */
  data?: unknown;
}

const MAX_LIST = 10;
const DUE_SOON_DAYS = 7;
const STAGE_LABELS: Record<string, string> = {
  design: 'Design',
  printing: 'Printing',
  finishing: 'Finishing',
  delivery: 'Delivery',
};

const FALLBACK =
  'Maaf kijiye, ye sawal samajh nahi aaya. Main job board ke sawalon ke jawab de sakta hoon, maslan: ' +
  INTENTS.map((i) => `'${i.examples[0]}'`).join(', ') +
  '.';
const NO_PERMISSION =
  'Maaf kijiye, aapko is sawal ka jawab dene ki ijazat (permission) nahi hai.';

function cardLabel(c: BoardCard): string {
  return c.job_name ?? c.order_number ?? `Job card #${c.id}`;
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  return new Date(d).toISOString().slice(0, 10);
}

function daysBetween(from: Date, to: Date): number {
  return Math.floor((to.getTime() - from.getTime()) / 86_400_000);
}

/**
 * Read-only Q&A over the job board. It only understands the fixed intents in
 * intents.ts, checks the caller's production:view permission before running
 * anything, and every query is scoped to principal.companyId. There is no
 * write path in this module at all.
 */
@Injectable()
export class AssistantService {
  constructor(
    private readonly board: JobBoardRepository,
    private readonly repo: AssistantRepository,
    private readonly permissions: PermissionService,
  ) {}

  capabilities() {
    return { intents: INTENTS };
  }

  async ask(principal: AuthPrincipal, question: string): Promise<AssistantAnswer> {
    const q = normalizeQuestion(question);
    const match = matchIntent(q);
    if (!match) {
      return { answer: FALLBACK, intent: null, allowed: true };
    }
    // Fail closed: no permission -> no data is even queried.
    const allowed = await this.permissions.hasAll(principal, 'production', ['view']);
    if (!allowed) {
      return { answer: NO_PERMISSION, intent: match.id, allowed: false };
    }
    switch (match.id) {
      case 'board_summary':
        return this.summary(principal.companyId, match);
      case 'stage_jobs':
        return this.stageJobs(principal.companyId, match);
      case 'delayed_jobs':
        return this.delayed(principal.companyId, match);
      case 'due_soon':
        return this.dueSoon(principal.companyId, match);
      case 'alerts':
        return this.alerts(principal.companyId, match);
      case 'job_lookup':
        return this.lookup(principal.companyId, match);
    }
  }

  private async cards(companyId: number): Promise<BoardCard[]> {
    return this.board.boardCards(companyId);
  }

  private async summary(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const all = await this.cards(companyId);
    const now = new Date();
    const counts: Record<string, number> = { design: 0, printing: 0, finishing: 0, delivery: 0 };
    let overdue = 0;
    let value = 0;
    for (const c of all) {
      counts[c.stage] = (counts[c.stage] ?? 0) + 1;
      if (c.end_date && new Date(c.end_date) <= now && c.stage !== 'delivery') overdue++;
      value += Number(c.total_amount ?? 0);
    }
    const answer =
      `Job board par total ${all.length} jobs hain — ` +
      `Design: ${counts.design}, Printing: ${counts.printing}, ` +
      `Finishing: ${counts.finishing}, Delivery: ${counts.delivery}. ` +
      (overdue > 0
        ? `${overdue} jobs ki deadline guzar chuki hai.`
        : `Koi job delay nahi hai.`) +
      ` Total value: ${value.toLocaleString('en-US', { maximumFractionDigits: 2 })}.`;
    return { answer, intent: match.id, allowed: true, data: { total: all.length, counts, overdue, value } };
  }

  private async stageJobs(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const stage = match.stage ?? 'design';
    const all = (await this.cards(companyId)).filter((c) => c.stage === stage);
    const label = STAGE_LABELS[stage] ?? stage;
    if (all.length === 0) {
      return { answer: `${label} stage mein koi job nahi hai.`, intent: match.id, allowed: true, data: [] };
    }
    const lines = all.slice(0, MAX_LIST).map(
      (c) =>
        `• ${cardLabel(c)}${c.customer_name ? ` — ${c.customer_name}` : ''}` +
        `${c.order_number ? ` (${c.order_number})` : ''} — deadline ${fmtDate(c.end_date)}`,
    );
    const more = all.length > MAX_LIST ? `\n...aur ${all.length - MAX_LIST} jobs.` : '';
    return {
      answer: `${label} stage mein ${all.length} jobs hain:\n${lines.join('\n')}${more}`,
      intent: match.id,
      allowed: true,
      data: all.slice(0, MAX_LIST),
    };
  }

  private async delayed(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const now = new Date();
    const reasons = await this.repo.latestDelayReasons(companyId);
    const all = (await this.cards(companyId)).filter(
      (c) => c.end_date && new Date(c.end_date) <= now && c.stage !== 'delivery',
    );
    all.sort((a, b) => new Date(a.end_date!).getTime() - new Date(b.end_date!).getTime());
    if (all.length === 0) {
      return { answer: 'Koi job delay nahi hai — sab ki deadline par hai.', intent: match.id, allowed: true, data: [] };
    }
    const lines = all.slice(0, MAX_LIST).map((c) => {
      const late = daysBetween(new Date(c.end_date!), now);
      const reason = reasons.get(c.id);
      return (
        `• ${cardLabel(c)}${c.customer_name ? ` — ${c.customer_name}` : ''} — ` +
        `${late} din late (stage: ${c.stage})${reason ? ` — wajah: ${reason}` : ''}`
      );
    });
    const more = all.length > MAX_LIST ? `\n...aur ${all.length - MAX_LIST} jobs.` : '';
    return {
      answer: `${all.length} jobs delay ho rahe hain:\n${lines.join('\n')}${more}`,
      intent: match.id,
      allowed: true,
      data: all.slice(0, MAX_LIST),
    };
  }

  private async dueSoon(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const now = new Date();
    const horizon = new Date(now.getTime() + DUE_SOON_DAYS * 86_400_000);
    const all = (await this.cards(companyId))
      .filter((c) => c.end_date && new Date(c.end_date) <= horizon)
      .sort((a, b) => new Date(a.end_date!).getTime() - new Date(b.end_date!).getTime());
    if (all.length === 0) {
      return {
        answer: `Agle ${DUE_SOON_DAYS} din mein koi delivery due nahi hai.`,
        intent: match.id,
        allowed: true,
        data: [],
      };
    }
    const lines = all.slice(0, MAX_LIST).map((c) => {
      const end = new Date(c.end_date!);
      const diff = daysBetween(now, end);
      const when = diff < 0 ? `${-diff} din late` : diff === 0 ? 'aaj' : `${diff} din baqi`;
      return (
        `• ${cardLabel(c)}${c.customer_name ? ` — ${c.customer_name}` : ''} — ` +
        `${fmtDate(end)} (${when}, stage: ${c.stage})`
      );
    });
    const more = all.length > MAX_LIST ? `\n...aur ${all.length - MAX_LIST} jobs.` : '';
    return {
      answer: `Agle ${DUE_SOON_DAYS} din mein ${all.length} deliveries/jobs due hain:\n${lines.join('\n')}${more}`,
      intent: match.id,
      allowed: true,
      data: all.slice(0, MAX_LIST),
    };
  }

  private async alerts(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const rows = await this.board.listNotifications(companyId, 50);
    const unread = rows.filter((n) => n.read_at == null).slice(0, MAX_LIST);
    if (unread.length === 0) {
      return { answer: 'Koi unread alert nahi hai.', intent: match.id, allowed: true, data: [] };
    }
    const lines = unread.map((n) => `• ${n.title}${n.body ? ` — ${n.body}` : ''}`);
    return {
      answer: `${unread.length} unread alerts hain:\n${lines.join('\n')}`,
      intent: match.id,
      allowed: true,
      data: unread,
    };
  }

  private async lookup(companyId: number, match: IntentMatch): Promise<AssistantAnswer> {
    const all = await this.cards(companyId);
    const reasons = await this.repo.latestDelayReasons(companyId);
    let card: BoardCard | undefined;
    if (match.jobCardId != null) {
      card = all.find((c) => c.id === match.jobCardId);
    } else if (match.orderNumber != null) {
      const digits = match.orderNumber;
      const candidates = [`PO-${digits}`, `SO-${digits}`, `ORD-${digits}`, digits].map((s) =>
        s.toLowerCase(),
      );
      card = all.find((c) => c.order_number && candidates.includes(c.order_number.toLowerCase()));
    }
    if (!card) {
      const what = match.jobCardId != null ? `job card #${match.jobCardId}` : `order ${match.orderNumber}`;
      return {
        answer: `Mujhe ${what} nahi mila — shayad woh discard ho chuka hai ya number ghalat hai.`,
        intent: match.id,
        allowed: true,
        data: null,
      };
    }
    const reason = reasons.get(card.id);
    const amount = card.total_amount != null ? Number(card.total_amount).toLocaleString('en-US') : null;
    const answer =
      `${cardLabel(card)} — ` +
      `customer: ${card.customer_name ?? '—'}, order: ${card.order_number ?? '—'}, ` +
      `stage: ${card.stage}, machine: ${card.machine ?? '—'}, ` +
      `start: ${fmtDate(card.start_date)}, deadline: ${fmtDate(card.end_date)}` +
      (amount != null ? `, amount: ${amount}` : '') +
      (reason ? `, last delay: ${reason}` : '') +
      '.';
    return { answer, intent: match.id, allowed: true, data: card };
  }
}
