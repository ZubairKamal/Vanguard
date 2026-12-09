'use client';

import { useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import type { AccountItem, Paginated, PayrollDetail } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

const STATUS_LABEL: Record<number, string> = { 10: 'Draft', 20: 'Approved', 90: 'Posted', 70: 'Reversed', 40: 'Discarded' };

export default function PayrollDetailPage() {
  const { id } = useParams<{ id: string }>();
  const runId = Number(id);
  const qc = useQueryClient();
  const [accountId, setAccountId] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));

  const { data, isPending, isError } = useQuery({
    queryKey: ['payroll', 'detail', runId],
    queryFn: () => apiFetch<PayrollDetail>(`/payroll/${runId}`),
    enabled: Number.isInteger(runId),
  });
  const { data: accounts } = useQuery({
    queryKey: ['accounts', 'cashbank'],
    queryFn: () => apiFetch<Paginated<AccountItem>>('/accounts?pageSize=500'),
    staleTime: 60_000,
  });

  const act = useMutation({
    mutationFn: ({ action, body }: { action: string; body?: Record<string, unknown> }) =>
      action === 'post'
        ? apiFetch(`/payroll/${runId}/post`, { method: 'POST', body })
        : apiFetch(`/payroll/${runId}/${action}`, { method: 'POST' }),
    onSuccess: (_r, v) => {
      toast.success(`Payroll ${v.action}d`);
      qc.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Action failed'),
  });

  const discard = useMutation({
    mutationFn: () => apiFetch(`/payroll/${runId}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Payroll discarded');
      qc.invalidateQueries({ queryKey: ['payroll'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Discard failed'),
  });

  if (!Number.isInteger(runId)) return <p className="text-sm text-destructive">Invalid payroll id.</p>;
  if (isPending) return <p className="text-sm text-muted-foreground">Loading…</p>;
  if (isError || !data) return <p className="text-sm text-destructive">Payroll run not found.</p>;

  const { run, entries, account_name } = data;
  const status = run.status_id;
  const cashAccounts = (accounts?.data ?? []).filter((a) => a.is_debit_nature);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">
            Payroll — {String(run.period_month).slice(0, 7)}{' '}
            <Badge variant="secondary">{STATUS_LABEL[status] ?? status}</Badge>
          </h1>
          <p className="text-sm text-muted-foreground">
            {String(run.period_start).slice(0, 10)} → {String(run.period_end).slice(0, 10)}
            {account_name ? ` · paid from ${account_name}` : ''}
          </p>
        </div>
        <div className="flex gap-2">
          {status === 10 && (
            <>
              <Button size="sm" onClick={() => act.mutate({ action: 'approve' })} disabled={act.isPending}>Approve</Button>
              <Button size="sm" variant="outline" onClick={() => discard.mutate()} disabled={discard.isPending}>Discard</Button>
            </>
          )}
          {status === 20 && (
            <Button size="sm" variant="outline" onClick={() => discard.mutate()} disabled={discard.isPending}>Discard</Button>
          )}
          {status === 90 && (
            <Button size="sm" variant="destructive" onClick={() => act.mutate({ action: 'reverse' })} disabled={act.isPending}>Reverse</Button>
          )}
        </div>
      </div>

      {status === 20 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Post to accounts</CardTitle>
            <CardDescription>
              DR Salaries Expense / CR the selected cash-or-bank account — one balanced journal.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap items-end gap-3">
            <label className="space-y-1 text-sm">
              <span className="text-muted-foreground">Pay from account</span>
              <Select value={accountId} onValueChange={setAccountId}>
                <SelectTrigger className="w-56"><SelectValue placeholder="Cash / bank…" /></SelectTrigger>
                <SelectContent>
                  {cashAccounts.map((a) => (
                    <SelectItem key={a.id} value={String(a.id)}>{a.name} ({a.id})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="space-y-1 text-sm">
              <span className="text-muted-foreground">Pay date</span>
              <Input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="w-40" />
            </label>
            <Button
              disabled={!accountId || !payDate || act.isPending}
              onClick={() => act.mutate({ action: 'post', body: { account_id: Number(accountId), pay_date: payDate } })}
            >
              Post payroll
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Entries</CardTitle>
          <CardDescription>
            basic = monthly salary · allowance monthly · OT = mins/60 × salary/30/9 × 1.5
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Employee</TableHead>
                <TableHead className="text-right">Basic</TableHead>
                <TableHead className="text-right">Allowance</TableHead>
                <TableHead className="text-right">OT mins</TableHead>
                <TableHead className="text-right">OT pay</TableHead>
                <TableHead className="text-right">Gross</TableHead>
                <TableHead className="text-right">Net</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((e) => (
                <TableRow key={e.id}>
                  <TableCell>{e.employee_name ?? `#${e.employee_id}`}</TableCell>
                  <TableCell className="text-right">{e.basic}</TableCell>
                  <TableCell className="text-right">{e.allowance}</TableCell>
                  <TableCell className="text-right">{e.overtime_minutes}</TableCell>
                  <TableCell className="text-right">{e.overtime_pay}</TableCell>
                  <TableCell className="text-right font-medium">{e.gross}</TableCell>
                  <TableCell className="text-right font-medium">{e.net}</TableCell>
                </TableRow>
              ))}
              <TableRow className="font-semibold">
                <TableCell>Total</TableCell>
                <TableCell />
                <TableCell />
                <TableCell />
                <TableCell />
                <TableCell className="text-right">{run.total_gross}</TableCell>
                <TableCell className="text-right">{run.total_net}</TableCell>
              </TableRow>
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
