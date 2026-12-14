'use client';

import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, MonitorSmartphone, ShieldCheck } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { UserSession } from '@/lib/types';
import { useMe } from '@/lib/auth';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export default function ProfilePage() {
  const { data } = useMe();
  const queryClient = useQueryClient();
  const userId = data?.user.id;

  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);

  const { data: sessions } = useQuery({
    queryKey: ['auth', 'sessions'],
    queryFn: () => apiFetch<UserSession[]>('/auth/sessions'),
    enabled: userId != null,
  });

  const changePassword = async () => {
    if (next !== confirm) {
      toast.error('New passwords do not match');
      return;
    }
    setBusy(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: { currentPassword: current, newPassword: next },
      });
      toast.success('Password changed');
      setCurrent(''); setNext(''); setConfirm('');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Change failed');
    } finally {
      setBusy(false);
    }
  };

  const setup2fa = async () => {
    setBusy(true);
    try {
      const res = await apiFetch<{ secret: string; otpauthUrl: string }>('/auth/2fa/setup', { method: 'POST' });
      setTotpSetup(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '2FA setup failed');
    } finally {
      setBusy(false);
    }
  };

  const confirm2fa = async (enable: boolean) => {
    setBusy(true);
    try {
      if (enable) {
        await apiFetch('/auth/2fa/enable', { method: 'POST', body: { code: totpCode } });
        toast.success('Two-factor authentication enabled');
      } else {
        await apiFetch('/auth/2fa/disable', { method: 'POST', body: { code: totpCode } });
        toast.success('Two-factor authentication disabled');
      }
      setTotpSetup(null);
      setTotpCode('');
      void queryClient.invalidateQueries({ queryKey: ['me'] });
      void queryClient.invalidateQueries({ queryKey: ['auth'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : '2FA update failed');
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    try {
      await apiFetch(`/auth/sessions/${id}`, { method: 'DELETE' });
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
      toast.success('Session revoked');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Revoke failed');
    }
  };

  const revokeAll = async () => {
    try {
      const res = await apiFetch<{ revoked: number }>('/auth/sessions/revoke-all', { method: 'POST' });
      toast.success(`${res.revoked} session(s) revoked — you will need to log in again`);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'sessions'] });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Revoke failed');
    }
  };

  const me = data?.user;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Security</h1>
        <p className="text-sm text-muted-foreground">
          {me?.username ?? ''} — password, two-factor authentication and sessions
        </p>
      </div>

      {me?.mustChangePassword && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
          Your password must be changed. Choose a new one below.
        </div>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="h-4 w-4" aria-hidden /> Change password
          </CardTitle>
          <CardDescription>Minimum 8 characters with upper case, lower case and a digit. The last 5 passwords cannot be reused.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Input type="password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" />
          <Input type="password" placeholder="New password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" />
          <Input type="password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="new-password" />
          <Button onClick={() => void changePassword()} disabled={busy || !current || !next || !confirm}>
            Change password
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldCheck className="h-4 w-4" aria-hidden /> Two-factor authentication
          </CardTitle>
          <CardDescription>Authenticator-app (TOTP) second factor at login</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {totpSetup ? (
            <div className="space-y-3 rounded-md border p-3">
              <p className="text-sm">Add this secret to your authenticator app:</p>
              <code className="block select-all rounded bg-muted px-2 py-1 font-mono text-sm">{totpSetup.secret}</code>
              <p className="text-xs text-muted-foreground break-all">{totpSetup.otpauthUrl}</p>
              <Input placeholder="6-digit code" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
              <div className="flex gap-2">
                <Button size="sm" onClick={() => void confirm2fa(true)} disabled={totpCode.length !== 6 || busy}>Enable</Button>
                <Button size="sm" variant="outline" onClick={() => { setTotpSetup(null); setTotpCode(''); }}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <Badge variant={me?.totpEnabled ? 'success' : 'secondary'}>{me?.totpEnabled ? 'Enabled' : 'Disabled'}</Badge>
              <Button variant="outline" size="sm" onClick={() => void setup2fa()} disabled={busy}>
                {me?.totpEnabled ? 'Reset 2FA' : 'Set up 2FA'}
              </Button>
              {me?.totpEnabled && (
                <>
                  <Input className="w-32" placeholder="Code" value={totpCode} onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} inputMode="numeric" />
                  <Button variant="destructive" size="sm" onClick={() => void confirm2fa(false)} disabled={totpCode.length !== 6 || busy}>Disable</Button>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <MonitorSmartphone className="h-4 w-4" aria-hidden /> Your sessions
            </CardTitle>
            <CardDescription>Devices where you are logged in</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void revokeAll()} disabled={(sessions?.length ?? 0) <= 1}>
            Sign out everywhere else
          </Button>
        </CardHeader>
        <CardContent className="p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>IP</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>Since</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(sessions ?? []).map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-mono text-sm">{s.ip ?? '—'}</TableCell>
                  <TableCell className="max-w-64 truncate text-sm">{s.user_agent ?? '—'}</TableCell>
                  <TableCell className="text-muted-foreground">{new Date(s.created_at).toLocaleString()}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" onClick={() => void revoke(s.id)}>Revoke</Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
