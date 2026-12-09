import { Badge } from '@/components/ui/badge';

/** Document workflow statuses shared by vouchers, journals and special journals. */
const STATUS_META: Record<number, { label: string; variant: 'secondary' | 'success' | 'destructive' | 'outline' }> = {
  10: { label: 'Draft', variant: 'secondary' },
  20: { label: 'Approved', variant: 'outline' },
  90: { label: 'Posted', variant: 'success' },
  70: { label: 'Reversed', variant: 'destructive' },
  40: { label: 'Discarded', variant: 'destructive' },
};

export function DocStatusBadge({ statusId }: { statusId: number | null }) {
  const meta = statusId !== null ? STATUS_META[statusId] : undefined;
  if (!meta) return <Badge variant="secondary">{statusId ?? '—'}</Badge>;
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

export const VOUCHER_TYPE_LABELS: Record<number, string> = {
  1: 'Cash Payment',
  2: 'Cash Receipt',
  3: 'Bank Payment',
  4: 'Bank Receipt',
};

export const JOURNAL_TYPE_LABELS: Record<number, string> = {
  11: 'Payable',
  12: 'Receivable',
};
