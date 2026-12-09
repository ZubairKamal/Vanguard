// Read-only assistant intent catalog. Questions are normalized to lowercase
// ASCII tokens, then matched against fixed patterns — there is no free-form
// SQL and no path from user input to a query other than the bound parameters
// each handler extracts here (a job-card id or an order number).

export type AssistantIntentId =
  | 'job_lookup'
  | 'stage_jobs'
  | 'delayed_jobs'
  | 'due_soon'
  | 'alerts'
  | 'board_summary';

export interface AssistantIntent {
  id: AssistantIntentId;
  label: string;
  examples: string[];
}

export const INTENTS: AssistantIntent[] = [
  {
    id: 'job_lookup',
    label: 'Job card / order status',
    examples: ['job card 5 ka status kya hai?', 'order PO-3 kahan hai?'],
  },
  {
    id: 'stage_jobs',
    label: 'Jobs in a stage',
    examples: ['printing stage mein kaunse jobs hain?', 'finishing mein kitne kaam pending hain?'],
  },
  {
    id: 'delayed_jobs',
    label: 'Delayed jobs',
    examples: ['kaunse jobs delay ho rahe hain?', 'kitne jobs late hain?'],
  },
  {
    id: 'due_soon',
    label: 'Upcoming deliveries',
    examples: ['is hafte kaunsi deliveries honi hain?', 'aaj deliver hone wale jobs batao'],
  },
  {
    id: 'alerts',
    label: 'Unread alerts',
    examples: ['koi naya alert hai?', 'kitne notifications unread hain?'],
  },
  {
    id: 'board_summary',
    label: 'Board summary',
    examples: ['job board par kitne jobs chal rahe hain?', 'production status batao'],
  },
];

export interface IntentMatch {
  id: AssistantIntentId;
  jobCardId?: number;
  orderNumber?: string;
  stage?: string;
}

/** lowercase + strip everything except a-z 0-9, collapse whitespace. */
export function normalizeQuestion(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const STAGE_WORDS: Record<string, string> = {
  design: 'design',
  printing: 'printing',
  print: 'printing',
  finishing: 'finishing',
  finish: 'finishing',
  delivery: 'delivery',
  dispatch: 'delivery',
};

const JOB_WORD = /\b(jobs?|kaam|orders?|cards?|board|production|deliver\w*|dispatch\w*)\b/;
const TIME_WORD =
  /\b(aaj|aj|kal|parso|is\s+din|is\s+hafte|is\s+hafte|this\s+week|next\s+week|week|deadline|due|qareeb|upcoming|soon)\b/;
const DEADLINE_WORD = /\b(deadlines?|due\s*date|deliver\w*|dispatch\w*|qareeb)\b/;
const QUESTION_WORD = /\b(kaunse|konse|kitne|kitna|kaunsi|konsi|batao|batana|list|show|kya|hai|hain)\b/;

function stageIn(q: string): string | undefined {
  const m = q.match(/\b(design|printing|print|finishing|finish|delivery|dispatch)\b/);
  const word = m?.[1];
  return word ? STAGE_WORDS[word] : undefined;
}

/** Ordered most-specific first; first match wins. */
export function matchIntent(q: string): IntentMatch | null {
  if (!q) return null;

  // 1. Explicit job card / order lookup: "job card 5", "jc 12", "order PO-3".
  const jc = q.match(/\b(?:job|card|jc)\s*(?:card|no|number)?\s*(\d{1,10})\b/);
  if (jc?.[1]) return { id: 'job_lookup', jobCardId: Number(jc[1]) };
  const ord = q.match(/\b(?:order|po|so|ord)\s*(\d{1,10})\b/);
  if (ord?.[1]) return { id: 'job_lookup', orderNumber: ord[1] };

  // 2. Stage listing: a stage word plus a locative/context marker.
  const stage = stageIn(q);
  if (
    stage &&
    (/\b(stage|marhal)\b/.test(q) ||
      /\b(design|printing|print|finishing|finish|delivery|dispatch)\s+(mein|men|par|pe|in|into)\b/.test(q) ||
      /\b(jobs?|kaam|orders?)\s+(design|printing|print|finishing|finish|delivery|dispatch)\b/.test(q) ||
      /\b(kaunse|konse|kitne|kaun|kon)\s+(jobs?|kaam|orders?)\b.*\b(design|printing|print|finishing|finish|delivery|dispatch)\b/.test(q))
  ) {
    return { id: 'stage_jobs', stage };
  }

  // 3. Delayed / overdue jobs.
  if (/\b(delayed?|delays?|late|overdue|deri?|der)\b/.test(q) && JOB_WORD.test(q)) {
    return { id: 'delayed_jobs' };
  }
  if (/\b(der|deri|late|delay\w*|overdue)\b/.test(q) && /\bjobs?\b/.test(q)) {
    return { id: 'delayed_jobs' };
  }

  // 4. Due soon: a time/deadline word plus a job word, or deadline + question.
  if ((TIME_WORD.test(q) && JOB_WORD.test(q)) || (DEADLINE_WORD.test(q) && QUESTION_WORD.test(q))) {
    return { id: 'due_soon' };
  }

  // 5. Alerts / notifications.
  if (/\b(alerts?|notifications?|khabar|news|updates?)\b/.test(q)) {
    return { id: 'alerts' };
  }

  // 6. Board summary: "kitne jobs", "job board status", etc.
  if (
    /\bkitne\s+(jobs?|kaam|orders?|cards?)\b/.test(q) ||
    /\b(job\s*board|board\s+(status|ka\s+status|pe|par|mein)|production\s+(status|summary)|board\s+batao)\b/.test(q) ||
    (/\b(total|summary|overview|status|batao|batana)\b/.test(q) && /\b(jobs?|board|production|kaam)\b/.test(q)) ||
    (/\bkitne\b/.test(q) && /\b(jobs?|kaam|orders?)\b/.test(q))
  ) {
    return { id: 'board_summary' };
  }

  return null;
}
