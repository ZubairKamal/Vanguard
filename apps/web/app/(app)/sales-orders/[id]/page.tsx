'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Paginated, SalesOrder, VendorItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { DocLines } from '@/components/pipeline/doc-lines';
import { ConvertButton } from '@/components/pipeline/convert-button';

interface MachineOption {
  id: number;
  acronym: string | null;
  name: string | null;
}

const NONE = '__none';

export default function SalesOrderDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [machineId, setMachineId] = useState('');
  const [vendorId, setVendorId] = useState('');
  const [colors, setColors] = useState('');
  const [sides, setSides] = useState('');
  const [rate, setRate] = useState('');

  const order = useQuery({
    queryKey: ['sales-orders', id],
    queryFn: () => apiFetch<SalesOrder>(`/sales-orders/${id}`),
  });
  const machines = useQuery({
    queryKey: ['machines'],
    queryFn: () => apiFetch<{ data: MachineOption[] }>('/machines'),
    enabled: !order.data?.job_card_id,
  });
  const vendors = useQuery({
    queryKey: ['vendors', 'options'],
    queryFn: () => apiFetch<Paginated<VendorItem>>('/vendors?pageSize=200'),
    enabled: !order.data?.job_card_id,
  });

  if (order.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!order.data) return <p className="text-sm text-destructive">Sales order not found.</p>;
  const doc = order.data;

  const jobBody = {
    machine_id: Number(machineId),
    vendor_id: Number(vendorId),
    job: {
      colors: colors ? Number(colors) : null,
      sides: sides ? Number(sides) : null,
      rate: rate || null,
    },
  };
  const canCreateJob = machineId !== '' && vendorId !== '' && doc.status_id !== 40;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to sales orders">
            <Link href="/sales-orders"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{doc.number ?? `Order #${doc.id}`}</h1>
            <p className="text-sm text-muted-foreground">
              From quotation #{doc.quotation_id} · Customer #{doc.customer_id}
            </p>
          </div>
          <DocStatusBadge statusId={doc.status_id} />
        </div>
        {doc.job_card_id ? (
          <Button variant="outline" asChild>
            <Link href={`/job-cards/${doc.job_card_id}`}>View Job Card #{doc.job_card_id}</Link>
          </Button>
        ) : null}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Amount:</span> <span className="font-mono">{doc.amount ?? '—'}</span></div>
          <div><span className="text-muted-foreground">Delivery date:</span> {doc.delivery_date ? new Date(doc.delivery_date).toLocaleDateString('en-GB') : '—'}</div>
          <div className="sm:col-span-2"><span className="text-muted-foreground">Address:</span> {doc.address ?? '—'}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Lines</CardTitle></CardHeader>
        <CardContent><DocLines items={doc.items ?? []} /></CardContent>
      </Card>

      {!doc.job_card_id && doc.status_id !== 40 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Create job card</CardTitle>
            <CardDescription>
              Checks stock for every ordered item — fails if on-hand is insufficient.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Machine</span>
                <Select value={machineId || NONE} onValueChange={(v) => setMachineId(v === NONE ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {(machines.data?.data ?? []).map((m) => (
                      <SelectItem key={m.id} value={String(m.id)}>{m.acronym ?? `#${m.id}`} — {m.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Vendor</span>
                <Select value={vendorId || NONE} onValueChange={(v) => setVendorId(v === NONE ? '' : v)}>
                  <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>—</SelectItem>
                    {(vendors.data?.data ?? []).map((v) => (
                      <SelectItem key={v.id} value={String(v.id)}>#{v.id} — {v.name ?? v.acronym}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Colors</span>
                  <Input inputMode="numeric" value={colors} onChange={(e) => setColors(e.target.value)} placeholder="4" />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Sides</span>
                  <Input inputMode="numeric" value={sides} onChange={(e) => setSides(e.target.value)} placeholder="2" />
                </label>
                <label className="space-y-1.5 text-sm">
                  <span className="font-medium">Rate</span>
                  <Input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Optional" />
                </label>
              </div>
            </div>
            <ConvertButton
              endpoint={`/sales-orders/${doc.id}/job-cards`}
              label="Create Job Card"
              invalidate={['sales-orders', 'job-cards']}
              disabled={!canCreateJob}
              body={jobBody}
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
}
