'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Plus, Save, Trash2 } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { CustomerItem, ItemItem, Paginated, Quotation } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const NONE = '__none';

interface Line {
  item_id: string;
  quantity: string;
  rate: string;
  description: string;
}

const EMPTY_LINE: Line = { item_id: '', quantity: '', rate: '', description: '' };

export default function NewQuotationPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());

  const [customerId, setCustomerId] = useState('');
  const [paymentTermDays, setPaymentTermDays] = useState('');
  const [lines, setLines] = useState<Line[]>([{ ...EMPTY_LINE }]);
  const [submitting, setSubmitting] = useState(false);

  const customers = useQuery({
    queryKey: ['customers', 'options'],
    queryFn: () => apiFetch<Paginated<CustomerItem>>('/customers?pageSize=200'),
  });
  const items = useQuery({
    queryKey: ['items', 'options'],
    queryFn: () => apiFetch<Paginated<ItemItem>>('/items?pageSize=200'),
  });

  const setLine = (i: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  const valid =
    customerId !== '' &&
    lines.every((l) => l.item_id !== '' && Number(l.quantity) > 0 && Number(l.rate) > 0);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      toast.error('Select a customer and fill every line (item, qty, rate)');
      return;
    }
    setSubmitting(true);
    try {
      const created = await apiFetch<Quotation>('/quotations', {
        method: 'POST',
        body: {
          customer_id: Number(customerId),
          payment_term_days: paymentTermDays ? Number(paymentTermDays) : null,
          items: lines.map((l) => ({
            item_id: Number(l.item_id),
            quantity: Number(l.quantity),
            rate: l.rate,
            description: l.description || null,
          })),
          idempotency_key: idemKey.current,
        },
      });
      toast.success(`Quotation #${created.id} created`);
      await queryClient.invalidateQueries({ queryKey: ['quotations'] });
      router.push(`/quotations/${created.id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to quotations">
          <Link href="/quotations"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New quotation</h1>
          <p className="text-sm text-muted-foreground">
            Amount is computed as Σ(qty × rate). Convert to a sales order when the customer accepts.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Header</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Customer</span>
                <Select value={customerId || NONE} onValueChange={(v) => setCustomerId(v === NONE ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder="Select customer…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>— Select —</SelectItem>
                    {(customers.data?.data ?? []).map((c) => (
                      <SelectItem key={c.id} value={String(c.id)}>
                        #{c.id} — {c.name ?? c.acronym ?? 'Customer'}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Payment terms (days)</span>
                <Input inputMode="numeric" value={paymentTermDays} onChange={(e) => setPaymentTermDays(e.target.value)} placeholder="e.g. 30" />
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Lines</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setLines((ls) => [...ls, { ...EMPTY_LINE }])}
                >
                  <Plus /> Add line
                </Button>
              </div>
              <div className="space-y-2">
                {lines.map((l, i) => (
                  <div key={i} className="grid grid-cols-[1fr_90px_110px_1fr_36px] items-end gap-2">
                    <label className="space-y-1 text-xs">
                      <span className="text-muted-foreground">Item</span>
                      <Select value={l.item_id || NONE} onValueChange={(v) => setLine(i, { item_id: v === NONE ? '' : v })}>
                        <SelectTrigger><SelectValue placeholder="Item…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>—</SelectItem>
                          {(items.data?.data ?? []).map((it) => (
                            <SelectItem key={it.id} value={String(it.id)}>
                              #{it.id} {it.type ?? ''} {it.size ?? ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="text-muted-foreground">Qty</span>
                      <Input inputMode="numeric" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="text-muted-foreground">Rate</span>
                      <Input inputMode="decimal" value={l.rate} onChange={(e) => setLine(i, { rate: e.target.value })} />
                    </label>
                    <label className="space-y-1 text-xs">
                      <span className="text-muted-foreground">Description</span>
                      <Input value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} />
                    </label>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove line"
                      disabled={lines.length === 1}
                      onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2 border-t pt-4">
              <Button type="submit" disabled={submitting || !valid}>
                <Save /> {submitting ? 'Creating…' : 'Create quotation'}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/quotations">Cancel</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
