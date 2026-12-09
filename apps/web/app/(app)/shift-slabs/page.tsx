'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Trash2 } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { ShiftSlabItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table';

function monthRange(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number);
  const from = `${month}-01`;
  const last = new Date(y, m, 0).getDate();
  return { from, to: `${month}-${String(last).padStart(2, '0')}` };
}

const today = new Date();
const THIS_MONTH = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

export default function ShiftSlabsPage() {
  const [month, setMonth] = useState(THIS_MONTH);
  const [date, setDate] = useState('');
  const [shiftIn, setShiftIn] = useState('09:00');
  const [shiftOut, setShiftOut] = useState('18:00');
  const [offDay, setOffDay] = useState(false);
  const qc = useQueryClient();
  const { from, to } = monthRange(month);

  const { data: slabs = [], isPending } = useQuery({
    queryKey: ['shift-slabs', from, to],
    queryFn: () => apiFetch<ShiftSlabItem[]>(`/shift-slabs?from=${from}&to=${to}`),
  });

  const save = useMutation({
    mutationFn: () =>
      apiFetch('/shift-slabs', {
        method: 'POST',
        body: {
          slab_date: date,
          shift_in: shiftIn || null,
          shift_out: shiftOut || null,
          is_off_day: offDay,
        },
      }),
    onSuccess: () => {
      toast.success('Shift slab saved');
      qc.invalidateQueries({ queryKey: ['shift-slabs'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Save failed'),
  });

  const remove = useMutation({
    mutationFn: (d: string) => apiFetch(`/shift-slabs?date=${d}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Slab removed');
      qc.invalidateQueries({ queryKey: ['shift-slabs'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Delete failed'),
  });

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-semibold">Shift Slabs</h1>
        <p className="text-sm text-muted-foreground">
          Daily shift calendar — drives overtime calculation (EMSLB)
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Set slab</CardTitle>
          <CardDescription>
            weekly_hours is computed from shift in/out; off-day slabs pay the full span as overtime
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Date</span>
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Shift in</span>
            <Input type="time" value={shiftIn} onChange={(e) => setShiftIn(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm">
            <span className="text-muted-foreground">Shift out</span>
            <Input type="time" value={shiftOut} onChange={(e) => setShiftOut(e.target.value)} />
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={offDay} onChange={(e) => setOffDay(e.target.checked)} />
            Off day
          </label>
          <Button onClick={() => save.mutate()} disabled={!date || save.isPending}>
            Save slab
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">{month}</CardTitle>
            <CardDescription>Slabs defined for this month</CardDescription>
          </div>
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-40" />
        </CardHeader>
        <CardContent>
          {isPending ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : slabs.length === 0 ? (
            <p className="text-sm text-muted-foreground">No slabs for this month.</p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Shift in</TableHead>
                  <TableHead>Shift out</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {slabs.map((s) => (
                  <TableRow key={s.slab_date}>
                    <TableCell>{String(s.slab_date).slice(0, 10)}</TableCell>
                    <TableCell>{s.shift_in ? String(s.shift_in).slice(11, 16) : '—'}</TableCell>
                    <TableCell>{s.shift_out ? String(s.shift_out).slice(11, 16) : '—'}</TableCell>
                    <TableCell>{s.weekly_hours ?? '—'}</TableCell>
                    <TableCell>
                      {s.is_off_day ? <Badge variant="secondary">Off day</Badge> : <Badge>Regular</Badge>}
                    </TableCell>
                    <TableCell>
                      <Button variant="ghost" size="sm" onClick={() => remove.mutate(String(s.slab_date).slice(0, 10))}>
                        <Trash2 className="h-4 w-4" />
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
