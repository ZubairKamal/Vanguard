'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import type { PayrollRunItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { formatAmount } from '@/components/master/master-list';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

const STATUS_LABEL: Record<number, string> = { 10: 'Draft', 20: 'Approved', 90: 'Posted', 70: 'Reversed', 40: 'Discarded' };

function GenerateCard() {
  const [month, setMonth] = useState('');
  const qc = useQueryClient();
  const generate = useMutation({
    mutationFn: (): Promise<PayrollRunItem> =>
      apiFetch('/payroll/generate', { method: 'POST', body: { month } }),
    onSuccess: (run: PayrollRunItem) => {
      toast.success(`Payroll run #${run.id} ready`);
      qc.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Generate failed'),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Generate payroll</CardTitle>
        <CardDescription>
          Builds a draft from salary master + attendance overtime for the month. Idempotent — an existing run is returned.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-end gap-3">
        <label className="space-y-1 text-sm">
          <span className="text-muted-foreground">Month</span>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />
        </label>
        <Button onClick={() => generate.mutate()} disabled={!month || generate.isPending}>
          Generate draft
        </Button>
      </CardContent>
    </Card>
  );
}

export default function PayrollPage() {
  const { data, isPending } = useQuery({
    queryKey: ['payroll'],
    queryFn: () => apiFetch<PayrollRunItem[]>('/payroll'),
  });
  const runs = data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Payroll</h1>
        <p className="text-sm text-muted-foreground">
          Monthly salary runs — draft → approved → posted to accounts
        </p>
      </div>
      <GenerateCard />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Runs</CardTitle>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : runs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No payroll runs yet.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Period</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Gross</TableHead>
                  <TableHead>Net</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell>{String(r.period_month).slice(0, 7)}</TableCell>
                    <TableCell>{STATUS_LABEL[r.status_id] ?? r.status_id}</TableCell>
                    <TableCell>{formatAmount(r.total_gross)}</TableCell>
                    <TableCell>{formatAmount(r.total_net)}</TableCell>
                    <TableCell>
                      <Button variant="ghost" size="sm" asChild>
                        <Link href={`/payroll/${r.id}`}>Open</Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
