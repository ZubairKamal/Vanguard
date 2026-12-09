'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import type { AgingReport, OverdueRow } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Button } from '@/components/ui/button';

const fmt = (v: string | number | null | undefined) =>
  v === null || v === undefined ? '—' : Number(v).toLocaleString('en-PK', { minimumFractionDigits: 2 });

function AgingTable({ report, isPending, isError }: { report?: AgingReport; isPending: boolean; isError: boolean }) {
  if (isPending) return <Skeleton className="h-56 w-full" />;
  if (isError || !report) return <p className="text-sm text-destructive">Failed to load aging.</p>;
  const t = report.totals;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Party</TableHead>
          <TableHead className="text-right">Current</TableHead>
          <TableHead className="text-right">1–30</TableHead>
          <TableHead className="text-right">31–60</TableHead>
          <TableHead className="text-right">61–90</TableHead>
          <TableHead className="text-right">90+</TableHead>
          <TableHead className="text-right">Total</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {report.parties.length === 0 && (
          <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No open balances</TableCell></TableRow>
        )}
        {report.parties.map((p) => (
          <TableRow key={p.party_id ?? 'none'}>
            <TableCell className="font-medium">{p.party_name ?? `#${p.party_id}`}</TableCell>
            <TableCell className="text-right font-mono">{fmt(p.current)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(p.days_1_30)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(p.days_31_60)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(p.days_61_90)}</TableCell>
            <TableCell className="text-right font-mono text-red-600">{fmt(p.days_90_plus)}</TableCell>
            <TableCell className="text-right font-mono font-semibold">{fmt(p.total)}</TableCell>
          </TableRow>
        ))}
        {report.parties.length > 0 && (
          <TableRow className="bg-muted/50 font-semibold">
            <TableCell>Total</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.current)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.days_1_30)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.days_31_60)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.days_61_90)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.days_90_plus)}</TableCell>
            <TableCell className="text-right font-mono">{fmt(t.total)}</TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}

function OverdueTable({ rows, isPending }: { rows?: OverdueRow[]; isPending: boolean }) {
  if (isPending) return <Skeleton className="h-40 w-full" />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Doc</TableHead>
          <TableHead>Party</TableHead>
          <TableHead>Due date</TableHead>
          <TableHead className="text-right">Amount</TableHead>
          <TableHead className="text-right">Outstanding</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {(rows ?? []).length === 0 && (
          <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">Nothing overdue</TableCell></TableRow>
        )}
        {(rows ?? []).map((r) => (
          <TableRow key={r.id}>
            <TableCell>
              <Link href={`/special-journals/${r.id}`} className="font-mono text-primary hover:underline">
                #{r.id}
              </Link>
              {r.invoice_number && <span className="ml-1 text-xs text-muted-foreground">{r.invoice_number}</span>}
            </TableCell>
            <TableCell>{r.party_name ?? '—'}</TableCell>
            <TableCell>
              <span className="text-red-600">{new Date(r.due_date).toLocaleDateString('en-GB')}</span>
            </TableCell>
            <TableCell className="text-right font-mono">{fmt(r.amount)}</TableCell>
            <TableCell className="text-right font-mono font-semibold">{fmt(r.outstanding)}</TableCell>
            <TableCell className="text-right">
              <Badge variant="destructive">Overdue</Badge>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export default function ReceivablesPage() {
  const [tab, setTab] = useState<11 | 12>(12);
  const label = tab === 12 ? 'Receivables' : 'Payables';

  const aging = useQuery({
    queryKey: ['aging', tab],
    queryFn: () => apiFetch<AgingReport>(`/special-journals/aging?voucher_type_id=${tab}`),
  });
  const overdue = useQuery({
    queryKey: ['overdue', tab],
    queryFn: () => apiFetch<OverdueRow[]>(`/special-journals/overdue?voucher_type_id=${tab}`),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{label}</h1>
          <p className="text-sm text-muted-foreground">
            Aging as of {aging.data?.as_of ?? '…'} — open balances from posted special journals.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant={tab === 12 ? 'default' : 'outline'} size="sm" onClick={() => setTab(12)}>
            Receivables
          </Button>
          <Button variant={tab === 11 ? 'default' : 'outline'} size="sm" onClick={() => setTab(11)}>
            Payables
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Aging</CardTitle>
          <CardDescription>Bucketed by days past due date.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <AgingTable report={aging.data} isPending={aging.isPending} isError={aging.isError} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Overdue</CardTitle>
          <CardDescription>Posted documents past their due date with an open balance.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <OverdueTable rows={overdue.data} isPending={overdue.isPending} />
        </CardContent>
      </Card>
    </div>
  );
}
