'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { toast } from 'sonner';
import { ArrowLeft, KeyRound, MonitorSmartphone, ShieldCheck, UserCheck, UserX } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Role, UserListItem, UserOverride, UserSession } from '@/lib/types';
import { useCan } from '@/lib/permissions';
import { Badge } from '@/components/ui/badge';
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const ACCOUNT_STATUSES = [
  { id: 'active', label: 'Active' },
  { id: 'inactive', label: 'Inactive' },
  { id: 'suspended', label: 'Suspended' },
  { id: 'pending', label: 'Pending' },
];

const OVERRIDE_FLAGS = [
  { key: 'can_view', label: 'View' },
  { key: 'can_add', label: 'Add' },
  { key: 'can_edit', label: 'Edit' },
  { key: 'can_delete', label: 'Delete' },
  { key: 'can_export', label: 'Export' },
  { key: 'can_approve', label: 'Approve' },
] as const;

export default function EditUserPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const userId = Number(id);
  const canEdit = useCan('users', 'EDIT');

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [roleIds, setRoleIds] = useState<number[]>([]);
  const [loaded, setLoaded] = useState(false);

  const { data: user, isPending, isError, error } = useQuery({
    queryKey: ['users', userId],
    queryFn: () => apiFetch<UserListItem>(`/users/${userId}`),
    enabled: Number.isInteger(userId),
  });

  const { data: allRoles } = useQuery({
    queryKey: ['roles'],
    queryFn: () => apiFetch<Role[]>('/roles'),
  });

  const { data: sessions } = useQuery({
    queryKey: ['users', userId, 'sessions'],
    queryFn: () => apiFetch<UserSession[]>(`/users/${userId}/sessions`),
    enabled: Number.isInteger(userId) && canEdit,
  });

  // hydrate local form once
  if (user && !loaded) {
    setName(user.name ?? '');
    setEmail(user.email ?? '');
    setPhone(user.phone ?? '');
    setRoleIds((user.roles ?? []).map((r) => r.id));
    setLoaded(true);
  }

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['users'] });
    void queryClient.invalidateQueries({ queryKey: ['permissions'] });
  };

  const saveProfile = async () => {
    try {
      await apiFetch(`/users/${userId}`, {
        method: 'PATCH',
        body: { name, email: email || null, phone: phone || null },
      });
      toast.success('Profile saved');
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const saveRoles = async () => {
    try {
      await apiFetch(`/users/${userId}/roles`, { method: 'PUT', body: { roleIds } });
      toast.success('Roles updated');
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Role update failed');
    }
  };

  const setStatus = async (status: string) => {
    try {
      await apiFetch(`/users/${userId}/status`, { method: 'POST', body: { status } });
      toast.success(`Account ${status}`);
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Status change failed');
    }
  };

  const resetPassword = async () => {
    if (!confirm('Reset this user\'s password? All their sessions will be revoked.')) return;
    try {
      const res = await apiFetch<{ temporaryPassword: string }>(`/users/${userId}/reset-password`, { method: 'POST' });
      toast.success(`Temporary password: ${res.temporaryPassword}`, { duration: 15000 });
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reset failed');
    }
  };

  const revokeSessions = async () => {
    try {
      const res = await apiFetch<{ revoked: number }>(`/users/${userId}/sessions/revoke`, { method: 'POST' });
      toast.success(`${res.revoked} session(s) revoked`);
      void queryClient.invalidateQueries({ queryKey: ['users', userId, 'sessions'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Revoke failed');
    }
  };

  const removeOverride = async (objectId: number) => {
    const kept = (user?.overrides ?? []).filter((o) => o.object_id !== objectId);
    try {
      await apiFetch(`/users/${userId}/overrides`, { method: 'PUT', body: { overrides: kept } });
      toast.success('Override removed');
      invalidate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Override update failed');
    }
  };

  if (!Number.isInteger(userId)) {
    return <p className="text-sm text-destructive">Invalid user id.</p>;
  }

  const status = user?.account_status ?? 'active';

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to users">
          <Link href="/users"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Manage user</h1>
          <p className="text-sm text-muted-foreground">
            {user ? `${user.username ?? `#${user.id}`} — company ${user.company_id}` : 'Loading…'}
          </p>
        </div>
        {user && <Badge variant={status === 'active' ? 'success' : status === 'suspended' ? 'destructive' : 'secondary'} className="ml-auto">{status}</Badge>}
      </div>

      {isPending ? (
        <Card><CardContent className="space-y-3 p-5"><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /><Skeleton className="h-9 w-full" /></CardContent></Card>
      ) : isError ? (
        <p className="text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Failed to load user'}</p>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Profile</CardTitle>
              <CardDescription>Account details — changes are audited</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-sm font-medium" htmlFor="pu-name">Full name</label>
                  <Input id="pu-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="pu-email">Email</label>
                  <Input id="pu-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!canEdit} />
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="pu-phone">Phone</label>
                  <Input id="pu-phone" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={!canEdit} />
                </div>
                <div>
                  <label className="text-sm font-medium" htmlFor="pu-status">Account status</label>
                  <Select value={status} onValueChange={(v) => void setStatus(v)} disabled={!canEdit || userId === user?.id}>
                    <SelectTrigger id="pu-status"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_STATUSES.map((s) => <SelectItem key={s.id} value={s.id}>{s.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 border-t pt-4">
                <Button onClick={() => void saveProfile()} disabled={!canEdit}>Save profile</Button>
                <Button variant="outline" onClick={() => void resetPassword()} disabled={!canEdit}>
                  <KeyRound /> Reset password
                </Button>
                {status !== 'active' && canEdit && userId !== user?.id && (
                  <Button variant="outline" onClick={() => void setStatus('active')}>
                    <UserCheck /> Reactivate
                  </Button>
                )}
                {status === 'active' && canEdit && userId !== user?.id && (
                  <Button variant="outline" onClick={() => void setStatus('suspended')}>
                    <UserX /> Suspend
                  </Button>
                )}
              </div>
              {user?.force_password_reset && (
                <p className="text-xs text-amber-600">This user must change their password at next login.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ShieldCheck className="h-4 w-4" aria-hidden /> Roles
              </CardTitle>
              <CardDescription>Permissions come from direct grants + assigned roles + overrides</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <Select
                value=""
                onValueChange={(v) => setRoleIds([...roleIds, Number(v)])}
                disabled={!canEdit}
              >
                <SelectTrigger aria-label="Add role"><SelectValue placeholder="Add a role…" /></SelectTrigger>
                <SelectContent>
                  {(allRoles ?? []).filter((r) => !roleIds.includes(r.id)).map((r) => (
                    <SelectItem key={r.id} value={String(r.id)}>{r.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {roleIds.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {roleIds.map((rid) => (
                    <Badge key={rid} variant="secondary" className={canEdit ? 'cursor-pointer' : ''}
                      onClick={() => canEdit && setRoleIds(roleIds.filter((x) => x !== rid))}>
                      {allRoles?.find((r) => r.id === rid)?.name ?? rid} ×
                    </Badge>
                  ))}
                </div>
              )}
              {canEdit && <Button variant="outline" size="sm" onClick={() => void saveRoles()}>Save roles</Button>}
            </CardContent>
          </Card>

          {(user?.overrides?.length ?? 0) > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Permission overrides</CardTitle>
                <CardDescription>Per-user exceptions on top of roles — null inherits</CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Object</TableHead>
                      {OVERRIDE_FLAGS.map((f) => <TableHead key={f.key} className="text-center">{f.label}</TableHead>)}
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(user?.overrides ?? []).map((o: UserOverride) => (
                      <TableRow key={o.object_id}>
                        <TableCell className="font-medium">#{o.object_id}</TableCell>
                        {OVERRIDE_FLAGS.map((f) => (
                          <TableCell key={f.key} className="text-center">
                            {o[f.key] === null ? '·' : o[f.key] ? '✓' : '✗'}
                          </TableCell>
                        ))}
                        <TableCell>
                          {canEdit && (
                            <Button variant="ghost" size="sm" onClick={() => void removeOverride(o.object_id)}>Remove</Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}

          {canEdit && (
            <Card>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <div>
                  <CardTitle className="flex items-center gap-2 text-base">
                    <MonitorSmartphone className="h-4 w-4" aria-hidden /> Active sessions
                  </CardTitle>
                  <CardDescription>Devices currently logged in</CardDescription>
                </div>
                <Button variant="outline" size="sm" onClick={() => void revokeSessions()} disabled={(sessions?.length ?? 0) === 0}>
                  Revoke all
                </Button>
              </CardHeader>
              <CardContent className="p-0">
                {(sessions?.length ?? 0) === 0 ? (
                  <p className="p-5 text-sm text-muted-foreground">No active sessions.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>IP</TableHead>
                        <TableHead>Device</TableHead>
                        <TableHead>Since</TableHead>
                        <TableHead>Expires</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sessions!.map((s) => (
                        <TableRow key={s.id}>
                          <TableCell className="font-mono text-sm">{s.ip ?? '—'}</TableCell>
                          <TableCell className="max-w-64 truncate text-sm">{s.user_agent ?? '—'}</TableCell>
                          <TableCell className="text-muted-foreground">{new Date(s.created_at).toLocaleString()}</TableCell>
                          <TableCell className="text-muted-foreground">{new Date(s.expires_at).toLocaleDateString()}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
