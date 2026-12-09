'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import type { AttendanceItem, EmployeeItem, Paginated } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

const PUNCH_TYPES = [
  { value: '1', label: 'Sign in' },
  { value: '2', label: 'Sign out' },
  { value: '3', label: 'Night shift' },
  { value: '4', label: 'Off-day in' },
  { value: '5', label: 'Off-day out' },
];

const punchLabel = (t: number | null) => PUNCH_TYPES.find((p) => p.value === String(t))?.label ?? String(t ?? '—');

export default function AttendancePage() {
  const [employeeId, setEmployeeId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [punchEmp, setPunchEmp] = useState('');
  const [punchTime, setPunchTime] = useState('');
  const [punchType, setPunchType] = useState('1');
  const qc = useQueryClient();

  const params = new URLSearchParams({ pageSize: '200' });
  if (employeeId) params.set('employee_id', employeeId);
  if (from) params.set('from', from);
  if (to) params.set('to', to);

  const { data: punches, isPending } = useQuery({
    queryKey: ['attendance', employeeId, from, to],
    queryFn: () => apiFetch<Paginated<AttendanceItem>>(`/attendance?${params}`),
  });
  const { data: employees } = useQuery({
    queryKey: ['employees', 'options'],
    queryFn: () => apiFetch<Paginated<EmployeeItem>>('/employees?pageSize=500'),
    staleTime: 60_000,
  });

  const punch = useMutation({
    mutationFn: () =>
      apiFetch('/attendance', {
        method: 'POST',
        body: { employee_id: Number(punchEmp), punch_time: new Date(punchTime).toISOString(), punch_type: Number(punchType) },
      }),
    onSuccess: () => {
      toast.success('Punch recorded');
      setPunchTime('');
      qc.invalidateQueries({ queryKey: ['attendance'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Punch failed'),
  });

  const empOptions = employees?.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Attendance</h1>
        <p className="text-sm text-muted-foreground">Employee punch records (ATTND)</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Record punch</CardTitle>
          <CardDescription>One row per punch — types map to legacy ATTND.TIATTYPE</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Employee</span>
            <Select value={punchEmp} onValueChange={setPunchEmp}>
              <SelectTrigger className="w-56"><SelectValue placeholder="Select employee" /></SelectTrigger>
              <SelectContent>
                {empOptions.map((e) => (
                  <SelectItem key={e.id} value={String(e.id)}>{e.name} ({e.acronym})</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Punch time</span>
            <Input type="datetime-local" value={punchTime} onChange={(e) => setPunchTime(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Type</span>
            <Select value={punchType} onValueChange={setPunchType}>
              <SelectTrigger className="w-40"><SelectValue /></SelectTrigger>
              <SelectContent>
                {PUNCH_TYPES.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </label>
          <Button onClick={() => punch.mutate()} disabled={!punchEmp || !punchTime || punch.isPending}>
            Punch
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-end justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Punches</CardTitle>
            <CardDescription>Filtered by employee and date range</CardDescription>
          </div>
          <div className="flex items-end gap-2">
            <Select value={employeeId || '__all'} onValueChange={(v) => setEmployeeId(v === '__all' ? '' : v)}>
              <SelectTrigger className="w-48"><SelectValue placeholder="All employees" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__all">All employees</SelectItem>
                {empOptions.map((e) => <SelectItem key={e.id} value={String(e.id)}>{e.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
            <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
          </div>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !punches || punches.data.length === 0 ? (
            <p className="text-sm text-muted-foreground">No punches found.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Employee</TableHead>
                  <TableHead>Punch time</TableHead>
                  <TableHead>Type</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {punches.data.map((p, i) => (
                  <TableRow key={`${p.employee_id}-${p.punch_time}-${i}`}>
                    <TableCell>{String(p.attendance_date).slice(0, 10)}</TableCell>
                    <TableCell>{p.employee_name ?? `#${p.employee_id}`}</TableCell>
                    <TableCell>{new Date(p.punch_time).toLocaleString()}</TableCell>
                    <TableCell>{punchLabel(p.punch_type)}</TableCell>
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
