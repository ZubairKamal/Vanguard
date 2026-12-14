'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Pencil,
  Plus,
  Search,
  UserCheck,
  UserMinus,
  UserX,
  Users as UsersIcon,
} from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { Role, UserListItem } from '@/lib/types';
import { useCan, usePermissions } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const ACCOUNT_STATUS: Record<string, { label: string; variant: 'success' | 'secondary' | 'destructive' | 'outline' }> = {
  active: { label: 'Active', variant: 'success' },
  inactive: { label: 'Inactive', variant: 'secondary' },
  suspended: { label: 'Suspended', variant: 'destructive' },
  pending: { label: 'Pending', variant: 'outline' },
};

interface UserPage {
  items: UserListItem[];
  total: number;
}

export default function UsersPage() {
  const queryClient = useQueryClient();
  const { data: summary } = usePermissions();
  const canView = useCan('users', 'VIEW');
  const canAdd = useCan('users', 'ADD');
  const canEdit = useCan('users', 'EDIT');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ username: '', name: '', email: '', roleIds: [] as number[] });
  const [tempPassword, setTempPassword] = useState<string | null>(null);

  const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
  if (search.trim()) params.set('search', search.trim());
  if (statusFilter) params.set('accountStatus', statusFilter);

  const { data, isPending, isError, error } = useQuery({
    queryKey: ['users', 'paged', params.toString()],
    queryFn: () => apiFetch<UserPage | UserListItem[]>(`/users?${params.toString()}`),
    enabled: canView,
  });

  const paged = Array.isArray(data) ? null : data;
  const rows = Array.isArray(data) ? data : (data?.items ?? []);
  const total = paged?.total ?? rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const { data: roles } = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<Role[]>('/roles'),
    enabled: canView,
  });

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    setSelected(new Set());
  };

  const create = useMutation({
    mutationFn: () =>
      apiFetch<{ user: UserListItem; temporaryPassword: string }>('/users', {
        method: 'POST',
        body: form,
      }),
    onSuccess: (res) => {
      setTempPassword(res.temporaryPassword);
      toast.success(`User ${res.user.username} created`);
      invalidate();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Create failed'),
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      apiFetch(`/users/${id}/status`, { method: 'POST', body: { status } }),
    onSuccess: invalidate,
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Status change failed'),
  });

  const resetPw = useMutation({
    mutationFn: (id: number) => apiFetch<{ temporaryPassword: string }>(`/users/${id}/reset-password`, { method: 'POST' }),
    onSuccess: (res) => {
      setTempPassword(res.temporaryPassword);
      toast.success('Password reset — share the temporary password securely');
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Reset failed'),
  });

  const bulk = useMutation({
    mutationFn: (action: string) =>
      apiFetch<{ results: { ok: boolean; error?: string }[] }>('/users/bulk', {
        method: 'POST',
        body: { ids: [...selected], action },
      }),
    onSuccess: (res: { results: { ok: boolean; error?: string }[] }) => {
      const failed = res.results.filter((r) => !r.ok).length;
      toast.success(failed ? `Done with ${failed} failure(s)` : 'Bulk action completed');
      invalidate();
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Bulk action failed'),
  });

  if (summary && !canView) {
    return (
      <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-6 text-sm">
        You do not have permission to view users.
      </div>
    );
  }

  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.id));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
          <p className="text-sm text-muted-foreground">User administration for your company</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Search name, username, email…"
              className="pl-9"
              aria-label="Search users"
            />
          </div>
          <Select value={statusFilter || 'all'} onValueChange={(v) => { setStatusFilter(v === 'all' ? '' : v); setPage(1); }}>
            <SelectTrigger className="w-36"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All statuses</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="inactive">Inactive</SelectItem>
              <SelectItem value="suspended">Suspended</SelectItem>
              <SelectItem value="pending">Pending</SelectItem>
            </SelectContent>
          </Select>
          {canAdd && (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus /> New user
            </Button>
          )}
        </div>
      </div>

      {selected.size > 0 && canEdit && (
        <Card>
          <CardContent className="flex flex-wrap items-center gap-2 p-3">
            <span className="text-sm font-medium">{selected.size} selected</span>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate('activate')} disabled={bulk.isPending}>
              <UserCheck /> Activate
            </Button>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate('deactivate')} disabled={bulk.isPending}>
              <UserMinus /> Deactivate
            </Button>
            <Button size="sm" variant="outline" onClick={() => bulk.mutate('suspend')} disabled={bulk.isPending}>
              <UserX /> Suspend
            </Button>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <UsersIcon className="h-4 w-4" aria-hidden />
            {isPending ? 'Loading…' : `${total} user${total === 1 ? '' : 's'}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isPending ? (
            <div className="space-y-2 p-5">{Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}</div>
          ) : isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Failed to load users'}</p>
          ) : rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No users found.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allChecked}
                      onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.id)) : new Set())}
                    />
                  </TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Username</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Roles</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Last login</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((u) => {
                  const st = ACCOUNT_STATUS[u.account_status] ?? ACCOUNT_STATUS.active!;
                  return (
                    <TableRow key={u.id}>
                      <TableCell>
                        <input
                          type="checkbox"
                          aria-label={`Select ${u.username}`}
                          checked={selected.has(u.id)}
                          onChange={(e) => {
                            const next = new Set(selected);
                            if (e.target.checked) next.add(u.id); else next.delete(u.id);
                            setSelected(next);
                          }}
                        />
                      </TableCell>
                      <TableCell className="font-medium">{u.name ?? '—'}</TableCell>
                      <TableCell className="text-muted-foreground">{u.username ?? '—'}</TableCell>
                      <TableCell className="text-muted-foreground">{u.email ?? '—'}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {(u.roles ?? []).map((r) => r.name).join(', ') || '—'}
                      </TableCell>
                      <TableCell>
                        <Badge variant={st.variant}>{st.label}</Badge>
                        {u.force_password_reset && <Badge variant="outline" className="ml-1">reset</Badge>}
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        {u.last_login_at ? new Date(u.last_login_at).toLocaleDateString() : '—'}
                      </TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          {canEdit && u.account_status !== 'suspended' && (
                            <Button variant="ghost" size="sm" title="Suspend" onClick={() => setStatus.mutate({ id: u.id, status: 'suspended' })}>
                              <UserX />
                            </Button>
                          )}
                          {canEdit && u.account_status === 'suspended' && (
                            <Button variant="ghost" size="sm" title="Activate" onClick={() => setStatus.mutate({ id: u.id, status: 'active' })}>
                              <UserCheck />
                            </Button>
                          )}
                          {canEdit && (
                            <Button variant="ghost" size="sm" title="Reset password" onClick={() => { if (confirm(`Reset password for ${u.username}? Their sessions will be revoked.`)) resetPw.mutate(u.id); }}>
                              <KeyRound />
                            </Button>
                          )}
                          <Button variant="ghost" size="sm" asChild>
                            <Link href={`/users/${u.id}`} aria-label={`Manage ${u.username}`}>
                              <Pencil /> Manage
                            </Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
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

      <Dialog open={createOpen} onOpenChange={(o) => { setCreateOpen(o); if (!o) setTempPassword(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New user</DialogTitle>
            <DialogDescription>
              A temporary password is generated — the user must change it on first login.
            </DialogDescription>
          </DialogHeader>
          {tempPassword ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p className="font-medium">Temporary password (shown once):</p>
              <code className="mt-1 block select-all rounded bg-background px-2 py-1 font-mono">{tempPassword}</code>
              <p className="mt-2 text-xs text-muted-foreground">Share it securely — it cannot be retrieved later.</p>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="text-sm font-medium" htmlFor="nu-username">Username</label>
                <Input id="nu-username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium" htmlFor="nu-name">Full name</label>
                <Input id="nu-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium" htmlFor="nu-email">Email</label>
                <Input id="nu-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              </div>
              <div>
                <label className="text-sm font-medium" htmlFor="nu-roles">Roles</label>
                <Select
                  value=""
                  onValueChange={(v) => setForm({ ...form, roleIds: [...form.roleIds, Number(v)] })}
                >
                  <SelectTrigger id="nu-roles"><SelectValue placeholder="Add a role…" /></SelectTrigger>
                  <SelectContent>
                    {(roles ?? []).filter((r) => !form.roleIds.includes(r.id)).map((r) => (
                      <SelectItem key={r.id} value={String(r.id)}>{r.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {form.roleIds.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {form.roleIds.map((rid) => (
                      <Badge key={rid} variant="secondary" className="cursor-pointer" onClick={() => setForm({ ...form, roleIds: form.roleIds.filter((x) => x !== rid) })}>
                        {roles?.find((r) => r.id === rid)?.name ?? rid} ×
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
          <DialogFooter>
            {tempPassword ? (
              <Button onClick={() => { setCreateOpen(false); setTempPassword(null); setForm({ username: '', name: '', email: '', roleIds: [] }); }}>Done</Button>
            ) : (
              <>
                <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button onClick={() => create.mutate()} disabled={!form.username.trim() || !form.name.trim() || create.isPending}>
                  Create user
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
