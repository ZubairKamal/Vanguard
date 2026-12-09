'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { apiFetch, ApiError } from '@/lib/api';
import type { AccountingPeriod, AccountLedgerRow, TrialBalanceRow } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AccountSelect } from '@/components/accounting/account-select';
import { formatAmount } from '@/components/master/master-list';

function fmtDate(v: string | null) {
  return v ? new Date(v).toLocaleDateString('en-GB') : '—';
}

export default function LedgerPage() {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [ledgerAccount, setLedgerAccount] = useState('');

  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  const qs = params.toString();

  const tb = useQuery({
    queryKey: ['ledger', 'trial-balance', from, to],
    queryFn: () => apiFetch<TrialBalanceRow[]>(`/ledger/trial-balance${qs ? `?${qs}` : ''}`),
  });

  const ledger = useQuery({
    queryKey: ['ledger', 'account', ledgerAccount, from, to],
    queryFn: () =>
      apiFetch<AccountLedgerRow[]>(
        `/ledger/accounts/${ledgerAccount}${qs ? `?${qs}` : ''}`,
      ),
    enabled: ledgerAccount !== '',
  });

  const tbTotals = (tb.data ?? []).reduce(
    (acc, r) => ({ dr: acc.dr + Number(r.debit), cr: acc.cr + Number(r.credit) }),
    { dr: 0, cr: 0 },
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Ledger &amp; Trial Balance</h1>
        <p className="text-sm text-muted-foreground">
          Posted journal entries only — drafts and approved documents are excluded.
        </p>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-end justify-between gap-3 space-y-0">
          <div>
            <CardTitle className="text-base">Trial balance</CardTitle>
            <CardDescription>Debits and credits per account for the selected range.</CardDescription>
          </div>
          <div className="flex items-end gap-2">
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">From</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-medium text-muted-foreground">To</span>
              <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
            </label>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {tb.isPending ? (
            <div className="space-y-2 p-5">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : tb.isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">Failed to load trial balance</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Account</TableHead>
                  <TableHead className="text-right">Debit</TableHead>
                  <TableHead className="text-right">Credit</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(tb.data ?? []).map((r) => (
                  <TableRow key={r.account_id}>
                    <TableCell>
                      <span className="font-mono text-xs text-muted-foreground">#{r.account_id}</span>{' '}
                      {r.account_name}
                    </TableCell>
                    <TableCell className="text-right font-mono">{formatAmount(r.debit)}</TableCell>
                    <TableCell className="text-right font-mono">{formatAmount(r.credit)}</TableCell>
                    <TableCell className="text-right font-mono">{formatAmount(r.net)}</TableCell>
                  </TableRow>
                ))}
                {(tb.data ?? []).length === 0 && (
                  <TableRow><TableCell colSpan={4} className="py-8 text-center text-muted-foreground">No posted entries in range.</TableCell></TableRow>
                )}
                {(tb.data ?? []).length > 0 && (
                  <TableRow className="bg-muted/50 font-semibold">
                    <TableCell>Total</TableCell>
                    <TableCell className="text-right font-mono">{formatAmount(String(tbTotals.dr))}</TableCell>
                    <TableCell className="text-right font-mono">{formatAmount(String(tbTotals.cr))}</TableCell>
                    <TableCell className="text-right font-mono">
                      {formatAmount(String(tbTotals.dr - tbTotals.cr))}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Account ledger</CardTitle>
          <CardDescription>Running balance of posted entries for one account.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-sm">
            <AccountSelect value={ledgerAccount} onChange={setLedgerAccount} nullable />
          </div>
          {ledgerAccount !== '' &&
            (ledger.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : ledger.isError ? (
              <p className="text-sm text-destructive" role="alert">Failed to load ledger</p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Date</TableHead>
                    <TableHead>Document</TableHead>
                    <TableHead>Direction</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead className="text-right">Running balance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(ledger.data ?? []).map((r) => (
                    <TableRow key={r.entry_id}>
                      <TableCell>{fmtDate(r.entry_date)}</TableCell>
                      <TableCell className="font-mono text-xs">{r.pair_number ?? '—'}</TableCell>
                      <TableCell className="capitalize">{r.direction}</TableCell>
                      <TableCell className="text-right font-mono">{formatAmount(r.amount)}</TableCell>
                      <TableCell className="text-right font-mono">{formatAmount(r.running_balance)}</TableCell>
                    </TableRow>
                  ))}
                  {(ledger.data ?? []).length === 0 && (
                    <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">No posted entries.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            ))}
        </CardContent>
      </Card>

      <PeriodsCard />
    </div>
  );
}

function PeriodsCard() {
  const queryClient = useQueryClient();
  const [year, setYear] = useState(String(new Date().getFullYear()));
  const [month, setMonth] = useState(String(new Date().getMonth() + 1));
  const [closing, setClosing] = useState(false);

  const periods = useQuery({
    queryKey: ['ledger', 'periods'],
    queryFn: () => apiFetch<AccountingPeriod[]>('/ledger/periods'),
  });

  const close = async () => {
    setClosing(true);
    try {
      await apiFetch('/ledger/periods/close', {
        method: 'POST',
        body: { year: Number(year), month: Number(month) },
      });
      toast.success(`Period ${year}-${month.padStart(2, '0')} closed`);
      await queryClient.invalidateQueries({ queryKey: ['ledger', 'periods'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Close failed');
    } finally {
      setClosing(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Accounting periods</CardTitle>
        <CardDescription>
          Closing a period blocks all voucher and journal writes dated inside it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Year</span>
            <Input value={year} onChange={(e) => setYear(e.target.value)} className="w-28" inputMode="numeric" />
          </label>
          <label className="space-y-1 text-xs">
            <span className="font-medium text-muted-foreground">Month</span>
            <Input value={month} onChange={(e) => setMonth(e.target.value)} className="w-20" inputMode="numeric" placeholder="1-12" />
          </label>
          <Button size="sm" variant="destructive" disabled={closing} onClick={() => void close()}>
            {closing ? 'Closing…' : 'Close period'}
          </Button>
        </div>
        {periods.isPending ? (
          <Skeleton className="h-20 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Period</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Closed at</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(periods.data ?? []).map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="font-mono">{p.year}-{String(p.month).padStart(2, '0')}</TableCell>
                  <TableCell>
                    <Badge variant={p.status === 'closed' ? 'destructive' : 'secondary'}>
                      {p.status === 'closed' ? 'Closed' : 'Open'}
                    </Badge>
                  </TableCell>
                  <TableCell>{fmtDate(p.closed_at)}</TableCell>
                </TableRow>
              ))}
              {(periods.data ?? []).length === 0 && (
                <TableRow><TableCell colSpan={3} className="py-6 text-center text-muted-foreground">No periods closed yet — all periods are open.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
