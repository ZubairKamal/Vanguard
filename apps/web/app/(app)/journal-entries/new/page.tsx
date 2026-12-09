'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { JournalEntryItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { AccountSelect } from '@/components/accounting/account-select';
import { formatAmount } from '@/components/master/master-list';

interface LegForm {
  account_id: string;
  direction: 'debit' | 'credit';
  amount: string;
}

const EMPTY_LEG: LegForm = { account_id: '', direction: 'debit', amount: '' };

/** Client-side balance check with BigInt micro-units — never float math. */
function legMicros(amount: string): bigint {
  const s = amount.trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return 0n;
  const neg = s.startsWith('-');
  const [i, f = ''] = (neg ? s.slice(1) : s).split('.');
  const micros = BigInt(i || '0') * 1_000_000n + BigInt((f + '000000').slice(0, 6));
  return neg ? -micros : micros;
}

export default function NewJournalPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());

  const [entryDate, setEntryDate] = useState(new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [month, setMonth] = useState('');
  const [legs, setLegs] = useState<LegForm[]>([{ ...EMPTY_LEG }, { ...EMPTY_LEG }]);
  const [submitting, setSubmitting] = useState(false);

  const totals = legs.reduce(
    (acc, l) => {
      const m = legMicros(l.amount);
      if (l.direction === 'debit') acc.dr += m;
      else acc.cr += m;
      return acc;
    },
    { dr: 0n, cr: 0n },
  );
  const balanced = totals.dr === totals.cr && totals.dr > 0n;
  const fmt = (m: bigint) =>
    `${m < 0n ? '-' : ''}${(m < 0n ? -m : m) / 1_000_000n}.${String((m < 0n ? -m : m) % 1_000_000n).padStart(6, '0').slice(0, 4)}`;

  const setLeg = (i: number, patch: Partial<LegForm>) =>
    setLegs((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!balanced) {
      toast.error('Journal is not balanced: debits must equal credits');
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch<JournalEntryItem[]>('/journal-entries', {
        method: 'POST',
        body: {
          entry_date: entryDate,
          title: title || null,
          description: description || null,
          month: month || null,
          idempotency_key: idemKey.current,
          legs: legs.map((l) => ({
            account_id: Number(l.account_id),
            direction: l.direction,
            amount: l.amount.trim(),
          })),
        },
      });
      toast.success(`Journal ${created[0]?.pair_number ?? ''} created`);
      await queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
      router.push('/journal-entries');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to journals">
          <Link href="/journal-entries"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New journal entry</h1>
          <p className="text-sm text-muted-foreground">Draft — debits must equal credits</p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Document</CardTitle>
          <CardDescription>All legs are created together as one balanced document.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Date</span>
                <Input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} required />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Title</span>
                <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Office rent" />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Month</span>
                <Input value={month} onChange={(e) => setMonth(e.target.value)} placeholder="YYYY-MM" />
              </label>
            </div>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Description</span>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} />
            </label>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">Legs</h2>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLegs((ls) => [...ls, { ...EMPTY_LEG }])}
                >
                  <Plus /> Add leg
                </Button>
              </div>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2">Account</th>
                      <th className="px-3 py-2">Direction</th>
                      <th className="px-3 py-2">Amount</th>
                      <th className="px-3 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {legs.map((leg, i) => (
                      <tr key={i} className="border-t">
                        <td className="px-3 py-2">
                          <AccountSelect
                            value={leg.account_id}
                            onChange={(v) => setLeg(i, { account_id: v })}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Select
                            value={leg.direction}
                            onValueChange={(v) => setLeg(i, { direction: v as 'debit' | 'credit' })}
                          >
                            <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="debit">Debit</SelectItem>
                              <SelectItem value="credit">Credit</SelectItem>
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            inputMode="decimal"
                            className="w-36"
                            value={leg.amount}
                            onChange={(e) => setLeg(i, { amount: e.target.value })}
                            placeholder="0.00"
                            aria-label={`Leg ${i + 1} amount`}
                          />
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={legs.length <= 2}
                            onClick={() => setLegs((ls) => ls.filter((_, j) => j !== i))}
                            aria-label={`Remove leg ${i + 1}`}
                          >
                            <Trash2 />
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                <span className="text-muted-foreground">
                  Debits {formatAmount(fmt(totals.dr))} · Credits {formatAmount(fmt(totals.cr))}
                </span>
                <span className={balanced ? 'font-medium text-green-600' : 'font-medium text-destructive'}>
                  {balanced ? 'Balanced' : 'Not balanced'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 border-t pt-4">
              <Button type="submit" disabled={submitting || !balanced}>
                <Save /> {submitting ? 'Saving…' : 'Create draft'}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/journal-entries">Cancel</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
