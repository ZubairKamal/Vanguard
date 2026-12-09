'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft, Save } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { ItemItem, Paginated, StockMovement, SupplyItem } from '@/lib/types';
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

const NONE = '__none';

/** Movement form: exactly one of item/supply, direction in|out, qty > 0. */
export default function NewMovementPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());

  const [kind, setKind] = useState<'item' | 'supply'>('item');
  const [targetId, setTargetId] = useState('');
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [quantity, setQuantity] = useState('');
  const [movementDate, setMovementDate] = useState(new Date().toISOString().slice(0, 10));
  const [referenceType, setReferenceType] = useState('');
  const [referenceId, setReferenceId] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const items = useQuery({
    queryKey: ['items', 'options'],
    queryFn: () => apiFetch<Paginated<ItemItem>>('/items?pageSize=200'),
    enabled: kind === 'item',
  });
  const supplies = useQuery({
    queryKey: ['supplies', 'options'],
    queryFn: () => apiFetch<Paginated<SupplyItem>>('/supplies?pageSize=200'),
    enabled: kind === 'supply',
  });

  const options =
    kind === 'item'
      ? (items.data?.data ?? []).map((i) => ({
          value: String(i.id),
          label: `#${i.id} — ${[i.type, i.size, i.material].filter(Boolean).join(' / ') || 'Item'} (on hand ${i.quantity})`,
        }))
      : (supplies.data?.data ?? []).map((s) => ({
          value: String(s.id),
          label: `#${s.id} — ${s.description ?? 'Supply'} (on hand ${s.quantity ?? 0})`,
        }));

  const qty = Number(quantity);
  const valid = targetId !== '' && Number.isInteger(qty) && qty > 0 && movementDate !== '';

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) {
      toast.error('Choose a target and enter a positive whole-number quantity');
      return;
    }
    setSubmitting(true);
    try {
      const body: Record<string, unknown> = {
        direction,
        quantity: qty,
        movement_date: movementDate,
        notes: notes || null,
        reference_type: referenceType || null,
        reference_id: referenceId ? Number(referenceId) : null,
        idempotency_key: idemKey.current,
      };
      if (kind === 'item') body.item_id = Number(targetId);
      else body.supply_id = Number(targetId);

      const created = await apiFetch<StockMovement>('/stock/movements', {
        method: 'POST',
        body,
      });
      toast.success(`Movement #${created.id} posted`);
      await queryClient.invalidateQueries({ queryKey: ['stock'] });
      await queryClient.invalidateQueries({ queryKey: [kind === 'item' ? 'items' : 'supplies'] });
      router.push('/stock-movements');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Movement failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to movements">
          <Link href="/stock-movements"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">New stock movement</h1>
          <p className="text-sm text-muted-foreground">
            Stock changes only through movement records — issues are rejected if they would go negative.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Movement</CardTitle>
          <CardDescription>Receipt adds stock; issue removes it.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Stock type</span>
                <Select value={kind} onValueChange={(v) => { setKind(v as 'item' | 'supply'); setTargetId(''); }}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="item">Item</SelectItem>
                    <SelectItem value="supply">Supply</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">{kind === 'item' ? 'Item' : 'Supply'}</span>
                <Select value={targetId || NONE} onValueChange={(v) => setTargetId(v === NONE ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>— Select —</SelectItem>
                    {options.map((o) => (
                      <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Direction</span>
                <Select value={direction} onValueChange={(v) => setDirection(v as 'in' | 'out')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="in">In (receipt)</SelectItem>
                    <SelectItem value="out">Out (issue)</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Quantity</span>
                <Input inputMode="numeric" value={quantity} onChange={(e) => setQuantity(e.target.value)} placeholder="Whole number" required />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Date</span>
                <Input type="date" value={movementDate} onChange={(e) => setMovementDate(e.target.value)} required />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Reference type</span>
                <Input value={referenceType} onChange={(e) => setReferenceType(e.target.value)} placeholder="e.g. job_card, purchase" />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Reference ID</span>
                <Input inputMode="numeric" value={referenceId} onChange={(e) => setReferenceId(e.target.value)} placeholder="Optional" />
              </label>
            </div>
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium">Notes</span>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
            </label>
            <div className="flex items-center gap-2 border-t pt-4">
              <Button type="submit" disabled={submitting || !valid}>
                <Save /> {submitting ? 'Posting…' : 'Post movement'}
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link href="/stock-movements">Cancel</Link>
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
