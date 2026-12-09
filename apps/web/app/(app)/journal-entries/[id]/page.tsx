'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowLeft } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { JournalEntryItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { WorkflowButtons, allowedActions } from '@/components/accounting/workflow-buttons';
import { formatAmount } from '@/components/master/master-list';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export default function JournalEntryDetailPage() {
  const { id } = useParams<{ id: string }>();
  const recordId = Number(id);
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: legs, isPending, isError, error } = useQuery({
    queryKey: ['journal-entries', 'detail', recordId],
    queryFn: () => apiFetch<JournalEntryItem[]>(`/journal-entries/${recordId}`),
    enabled: Number.isInteger(recordId),
  });

  if (!Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid journal entry id.</p>;
  }
  if (isPending) {
    return <div className="space-y-3"><Skeleton className="h-8 w-56" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (isError || !legs || legs.length === 0) {
    return <p className="text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Journal entry not found'}</p>;
  }

  const first = legs[0]!;
  const allDraft = legs.every((l) => l.status_id === 10);
  const pair = first.pair_number ?? `#${first.id}`;

  const saveMeta = async (form: HTMLFormElement) => {
    const fd = new FormData(form);
    setSaving(true);
    try {
      await apiFetch(`/journal-entries/${first.id}`, {
        method: 'PATCH',
        body: {
          title: String(fd.get('title') ?? '') || null,
          description: String(fd.get('description') ?? '') || null,
          entry_date: String(fd.get('entry_date') ?? ''),
          month: String(fd.get('month') ?? '') || null,
        },
      });
      toast.success('Journal updated');
      setEditing(false);
      await queryClient.invalidateQueries({ queryKey: ['journal-entries'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to journals">
            <Link href="/journal-entries"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="font-mono text-2xl font-semibold tracking-tight">{pair}</h1>
            <p className="text-sm text-muted-foreground">{first.title ?? 'Journal document'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <DocStatusBadge statusId={first.status_id} />
          {allDraft && !editing && (
            <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
          )}
          <WorkflowButtons
            endpoint="/journal-entries"
            id={first.id}
            queryKeys={['journal-entries']}
            allowed={allowedActions(first.status_id)}
            onDone={() => void queryClient.invalidateQueries({ queryKey: ['journal-entries'] })}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Legs</CardTitle>
          <CardDescription>
            {legs.length} line{legs.length === 1 ? '' : 's'} · balanced at posting
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Leg</TableHead>
                <TableHead>Account</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Title</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {legs.map((l) => (
                <TableRow key={l.id}>
                  <TableCell className="font-mono text-xs">#{l.id}</TableCell>
                  <TableCell>{l.account_id !== null ? `#${l.account_id}` : '—'}</TableCell>
                  <TableCell>{l.voucher_type_id === 11 ? 'Debit' : 'Credit'}</TableCell>
                  <TableCell className="text-right font-mono">{formatAmount(l.amount)}</TableCell>
                  <TableCell className="text-muted-foreground">{l.title ?? '—'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Document details</CardTitle>
        </CardHeader>
        <CardContent>
          {editing ? (
            <form
              className="grid gap-4 sm:grid-cols-2"
              onSubmit={(e) => {
                e.preventDefault();
                void saveMeta(e.currentTarget);
              }}
            >
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Title</span>
                <Input name="title" defaultValue={first.title ?? ''} />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Entry date</span>
                <Input name="entry_date" type="date" defaultValue={first.entry_date?.slice(0, 10) ?? ''} required />
              </label>
              <label className="space-y-1.5 text-sm">
                <span className="font-medium">Month</span>
                <Input name="month" defaultValue={first.month ?? ''} placeholder="YYYY-MM" />
              </label>
              <label className="space-y-1.5 text-sm sm:col-span-2">
                <span className="font-medium">Description</span>
                <Textarea name="description" defaultValue={first.description ?? ''} />
              </label>
              <div className="flex items-center gap-2 sm:col-span-2">
                <Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </form>
          ) : (
            <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Entry date</dt>
                <dd className="mt-0.5">{first.entry_date ? new Date(first.entry_date).toLocaleDateString('en-GB') : '—'}</dd>
              </div>
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Month</dt>
                <dd className="mt-0.5">{first.month ?? '—'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Description</dt>
                <dd className="mt-0.5">{first.description ?? '—'}</dd>
              </div>
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
