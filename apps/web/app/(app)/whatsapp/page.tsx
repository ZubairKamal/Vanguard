'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { RefreshCw, Save } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Paginated, WhatsAppMessage, WhatsAppOptIn, WhatsAppTemplate } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const KIND_LABEL: Record<string, string> = {
  payment_reminder: 'Payment',
  delivery_reminder: 'Delivery',
};

const STATUS_VARIANT: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  queued: 'secondary',
  sending: 'secondary',
  sent: 'default',
  failed: 'destructive',
  skipped: 'outline',
};

function TemplatesCard() {
  const qc = useQueryClient();
  const { data, isPending } = useQuery({
    queryKey: ['whatsapp-templates'],
    queryFn: () => apiFetch<WhatsAppTemplate[]>('/whatsapp/templates'),
  });
  const [drafts, setDrafts] = useState<Record<number, { name: string; body: string; is_active: boolean }>>({});

  const save = useMutation({
    mutationFn: (t: WhatsAppTemplate) =>
      apiFetch<WhatsAppTemplate>(`/whatsapp/templates/${t.id}`, {
        method: 'PUT',
        body: JSON.stringify(drafts[t.id] ?? { name: t.name, body: t.body, is_active: t.is_active }),
      }),
    onSuccess: () => {
      toast.success('Template saved');
      qc.invalidateQueries({ queryKey: ['whatsapp-templates'] });
    },
    onError: () => toast.error('Failed to save template'),
  });

  if (isPending) return <Skeleton className="h-48 w-full" />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Reminder templates</CardTitle>
        <CardDescription>
          Use {'{{customer_name}'}, {'{{document}}'}, {'{{amount}}'}, {'{{due_date}}'}, {'{{order_number}}'} and {'{{delivery_date}}'} placeholders.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {(data ?? []).map((t) => {
          const d = drafts[t.id] ?? { name: t.name, body: t.body, is_active: t.is_active };
          return (
            <div key={t.id} className="space-y-2">
              <div className="flex items-center gap-3">
                <Badge variant="outline">{KIND_LABEL[t.kind] ?? t.kind}</Badge>
                <Input
                  className="max-w-xs"
                  value={d.name}
                  onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, name: e.target.value } }))}
                  aria-label="Template name"
                />
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={d.is_active}
                    onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, is_active: e.target.checked } }))}
                  />
                  Active
                </label>
                <Button size="sm" variant="outline" onClick={() => save.mutate(t)} disabled={save.isPending}>
                  <Save /> Save
                </Button>
              </div>
              <Textarea
                rows={3}
                value={d.body}
                onChange={(e) => setDrafts((p) => ({ ...p, [t.id]: { ...d, body: e.target.value } }))}
                aria-label="Template body"
              />
            </div>
          );
        })}
        {(data ?? []).length === 0 && <p className="text-sm text-muted-foreground">No templates.</p>}
      </CardContent>
    </Card>
  );
}

function OptInsCard() {
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const { data, isPending } = useQuery({
    queryKey: ['whatsapp-optins', q, page],
    queryFn: () =>
      apiFetch<Paginated<WhatsAppOptIn>>(
        `/whatsapp/customers?page=${page}&pageSize=20${q ? `&q=${encodeURIComponent(q)}` : ''}`,
      ),
  });

  const setOptIn = useMutation({
    mutationFn: ({ id, opt_in, phone }: { id: number; opt_in?: boolean; phone?: string | null }) =>
      apiFetch(`/whatsapp/customers/${id}/opt-in`, {
        method: 'PUT',
        body: JSON.stringify({ opt_in, phone }),
      }),
    onSuccess: () => {
      toast.success('Opt-in updated');
      qc.invalidateQueries({ queryKey: ['whatsapp-optins'] });
    },
    onError: () => toast.error('Failed to update opt-in'),
  });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Customer opt-ins</CardTitle>
        <CardDescription>Messages are only sent to customers who opt in with a phone number.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          placeholder="Search customers…"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
          className="max-w-sm"
        />
        {isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Customer</TableHead>
                <TableHead>WhatsApp phone</TableHead>
                <TableHead>Opted in</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.data ?? []).map((c) => (
                <TableRow key={c.id}>
                  <TableCell className="font-medium">{c.name ?? `#${c.id}`}</TableCell>
                  <TableCell>
                    <Input
                      className="h-8 w-44"
                      defaultValue={c.whatsapp_phone ?? ''}
                      placeholder="+92…"
                      onBlur={(e) => {
                        if (e.target.value !== (c.whatsapp_phone ?? '')) {
                          setOptIn.mutate({ id: c.id, phone: e.target.value || null });
                        }
                      }}
                      aria-label={`WhatsApp phone for ${c.name ?? c.id}`}
                    />
                  </TableCell>
                  <TableCell>
                    <input
                      type="checkbox"
                      checked={c.whatsapp_opt_in}
                      onChange={(e) => setOptIn.mutate({ id: c.id, opt_in: e.target.checked })}
                      aria-label={`Opt in ${c.name ?? c.id}`}
                    />
                  </TableCell>
                </TableRow>
              ))}
              {(data?.data ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    No customers found.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center gap-2 text-sm">
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Prev
            </Button>
            <span className="text-muted-foreground">
              Page {page} of {Math.ceil(data.total / data.pageSize)}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={page * data.pageSize >= data.total}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function MessagesCard() {
  const qc = useQueryClient();
  const [status, setStatus] = useState('');
  const { data, isPending, refetch, isFetching } = useQuery({
    queryKey: ['whatsapp-messages', status],
    queryFn: () =>
      apiFetch<Paginated<WhatsAppMessage>>(
        `/whatsapp/messages?page=1&pageSize=50${status ? `&status=${status}` : ''}`,
      ),
  });

  const retry = useMutation({
    mutationFn: (id: number) => apiFetch(`/whatsapp/messages/${id}/retry`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Message requeued');
      qc.invalidateQueries({ queryKey: ['whatsapp-messages'] });
    },
    onError: () => toast.error('Retry failed'),
  });

  const scan = useMutation({
    mutationFn: () => apiFetch<WhatsAppMessage[]>('/whatsapp/scan', { method: 'POST' }),
    onSuccess: (rows) => {
      toast.success(`Queued ${rows.length} reminder${rows.length === 1 ? '' : 's'}`);
      qc.invalidateQueries({ queryKey: ['whatsapp-messages'] });
    },
    onError: () => toast.error('Scan failed'),
  });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div>
          <CardTitle>Message log</CardTitle>
          <CardDescription>Every reminder ever queued — deduplicated per document and date.</CardDescription>
        </div>
        <div className="flex items-center gap-2">
          <select
            className="h-9 rounded-md border bg-background px-2 text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
          >
            <option value="">All statuses</option>
            {['queued', 'sending', 'sent', 'failed', 'skipped'].map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <Button variant="outline" size="sm" onClick={() => refetch()} disabled={isFetching}>
            <RefreshCw className={isFetching ? 'animate-spin' : ''} /> Refresh
          </Button>
          <Button size="sm" onClick={() => scan.mutate()} disabled={scan.isPending}>
            Run scan now
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isPending ? (
          <Skeleton className="h-48 w-full" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>To</TableHead>
                <TableHead>Message</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Attempts</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data?.data ?? []).map((m) => (
                <TableRow key={m.id}>
                  <TableCell className="font-mono text-xs">{m.id}</TableCell>
                  <TableCell>{KIND_LABEL[m.kind] ?? m.kind}</TableCell>
                  <TableCell className="font-mono text-xs">{m.phone}</TableCell>
                  <TableCell className="max-w-md truncate text-xs text-muted-foreground" title={m.body}>
                    {m.body}
                  </TableCell>
                  <TableCell>
                    <Badge variant={STATUS_VARIANT[m.status] ?? 'outline'}>{m.status}</Badge>
                    {m.last_error && (
                      <div className="text-xs text-destructive">{m.last_error}</div>
                    )}
                  </TableCell>
                  <TableCell>{m.attempts}</TableCell>
                  <TableCell className="text-xs">
                    {m.sent_at ? new Date(m.sent_at).toLocaleString() : '—'}
                  </TableCell>
                  <TableCell>
                    {(m.status === 'failed' || m.status === 'skipped') && (
                      <Button size="sm" variant="ghost" onClick={() => retry.mutate(m.id)} disabled={retry.isPending}>
                        Retry
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {(data?.data ?? []).length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground">
                    No messages yet.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function WhatsAppPage() {
  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">WhatsApp Reminders</h1>
        <p className="text-sm text-muted-foreground">
          Payment and delivery reminders via the WhatsApp Business API (sandbox provider by default).
        </p>
      </div>
      <TemplatesCard />
      <OptInsCard />
      <MessagesCard />
    </div>
  );
}
