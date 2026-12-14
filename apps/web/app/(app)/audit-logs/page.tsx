'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ScrollText } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { AuditLogPage } from '@/lib/types';
import { useCan, usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

const OP_COLORS: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  Add: 'default',
  Edit: 'secondary',
  Delete: 'destructive',
  Login: 'outline',
  Logout: 'outline',
};

export default function AuditLogsPage() {
  const { data: summary } = usePermissions();
  const canView = useCan('audit-logs', 'VIEW') || useCan('auditlogs', 'VIEW');

  const [userId, setUserId] = useState('');
  const [action, setAction] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (userId.trim()) params.set('userId', userId.trim());
  if (action.trim()) params.set('action', action.trim());
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['audit-logs', params.toString()],
    queryFn: () => apiFetch<AuditLogPage>(`/audit-logs?${params.toString()}`),
    enabled: canView,
  });

  if (summary && !canView) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm">
        You do not have permission to view audit logs.
      </div>
    );
  }

  const totalPages = data ? Math.max(1, Math.ceil(data.total / pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Audit Logs</h1>
        <p className="text-sm text-muted-foreground">
          Security and administrative event trail for your company
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor="f-user">User ID</label>
            <Input id="f-user" className="w-28" value={userId} onChange={(e) => { setUserId(e.target.value); setPage(1); }} placeholder="any" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor="f-action">Action</label>
            <Input id="f-action" className="w-36" value={action} onChange={(e) => { setAction(e.target.value); setPage(1); }} placeholder="e.g. Edit" />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor="f-from">From</label>
            <Input id="f-from" type="date" className="w-40" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground" htmlFor="f-to">To</label>
            <Input id="f-to" type="date" className="w-40" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} />
          </div>
          <p className="self-end text-xs text-muted-foreground">Filters apply automatically</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText className="h-4 w-4" aria-hidden />
            {isPending ? 'Loading…' : `${data?.total ?? 0} event${(data?.total ?? 0) === 1 ? '' : 's'}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isPending ? (
            <div className="space-y-2 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
          ) : isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Failed to load audit logs'}</p>
          ) : (data?.items.length ?? 0) === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No audit events match the filters.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>When</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Object</TableHead>
                  <TableHead>Record</TableHead>
                  <TableHead>Description</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data!.items.map((l) => (
                  <TableRow key={l.id}>
                    <TableCell className="whitespace-nowrap text-muted-foreground">
                      {new Date(l.occurred_at ?? l.created_at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
                    </TableCell>
                    <TableCell>{l.user_name ?? l.username ?? `#${l.user_id ?? '—'}`}</TableCell>
                    <TableCell>
                      <Badge variant={OP_COLORS[l.operation_name ?? ''] ?? 'outline'}>{l.operation_name ?? '—'}</Badge>
                    </TableCell>
                    <TableCell>{l.object_name ?? '—'}</TableCell>
                    <TableCell className="text-muted-foreground">{l.entity_key ?? '—'}</TableCell>
                    <TableCell className="max-w-md truncate text-sm">{l.description ?? '—'}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>Page {page} of {totalPages}</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            <ChevronLeft /> Prev
          </Button>
          <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next <ChevronRight />
          </Button>
        </div>
      </div>
    </div>
  );
}
