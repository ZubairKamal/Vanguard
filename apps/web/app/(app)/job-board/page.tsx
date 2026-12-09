'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight, Timer } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { BoardCard, DelayReason, JobStage } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';

const STAGES: { id: JobStage; label: string; accent: string }[] = [
  { id: 'design', label: 'Design', accent: 'border-t-sky-500' },
  { id: 'printing', label: 'Printing', accent: 'border-t-amber-500' },
  { id: 'finishing', label: 'Finishing', accent: 'border-t-violet-500' },
  { id: 'delivery', label: 'Delivery', accent: 'border-t-emerald-500' },
];

const NEXT: Partial<Record<JobStage, JobStage>> = {
  design: 'printing',
  printing: 'finishing',
  finishing: 'delivery',
};

function isOverdue(card: BoardCard): boolean {
  return Boolean(card.end_date && new Date(card.end_date).getTime() < Date.now());
}

function BoardCardView({
  card,
  onDelay,
  onMove,
  pending,
}: {
  card: BoardCard;
  onDelay: () => void;
  onMove: () => void;
  pending: boolean;
}) {
  const overdue = isOverdue(card);
  return (
    <Card className="border shadow-sm">
      <CardContent className="space-y-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <Link href={`/job-cards/${card.id}`} className="font-medium text-primary hover:underline">
            {card.job_name ?? `Job card #${card.id}`}
          </Link>
          {overdue && card.stage !== 'delivery' && (
            <Badge variant="destructive" className="shrink-0">Overdue</Badge>
          )}
        </div>
        <div className="text-xs text-muted-foreground">
          {card.customer_name ?? '—'}
          {card.order_number ? ` · PO ${card.order_number}` : ''}
          {card.machine ? ` · ${card.machine}` : ''}
        </div>
        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          {card.end_date && <span>Due {new Date(card.end_date).toLocaleDateString()}</span>}
          {card.bulk_quantity && <span>Bulk {card.bulk_quantity}</span>}
          {card.total_amount && <span className="font-mono">{card.total_amount}</span>}
        </div>
        <div className="flex items-center gap-1.5 pt-1">
          {NEXT[card.stage] && (
            <Button size="sm" variant="outline" disabled={pending} onClick={onMove}>
              {STAGES.find((s) => s.id === NEXT[card.stage])?.label}
              <ArrowRight className="ml-1 h-3.5 w-3.5" />
            </Button>
          )}
          {card.stage !== 'delivery' && (
            <Button size="sm" variant="ghost" disabled={pending} onClick={onDelay}>
              <Timer className="mr-1 h-3.5 w-3.5" /> Delay
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export default function JobBoardPage() {
  const qc = useQueryClient();
  const [delayTarget, setDelayTarget] = useState<BoardCard | null>(null);
  const [reasonId, setReasonId] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [remarks, setRemarks] = useState('');

  const board = useQuery({
    queryKey: ['job-board'],
    queryFn: () => apiFetch<BoardCard[]>('/job-board'),
  });
  const reasons = useQuery({
    queryKey: ['delay-reasons'],
    queryFn: () => apiFetch<DelayReason[]>('/delay-reasons'),
  });

  const move = useMutation({
    mutationFn: ({ id, stage }: { id: number; stage: JobStage }) =>
      apiFetch<BoardCard>(`/job-cards/${id}/stage`, {
        method: 'PATCH',
        body: { stage },
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['job-board'] }),
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Move failed'),
  });

  const addDelay = useMutation({
    mutationFn: () =>
      apiFetch(`/job-cards/${delayTarget!.id}/delays`, {
        method: 'POST',
        body: {
          delay_reason_id: Number(reasonId),
          start_date: startDate || null,
          end_date: endDate || null,
          remarks: remarks || null,
        },
      }),
    onSuccess: () => {
      toast.success('Delay recorded');
      setDelayTarget(null);
      setReasonId('');
      setStartDate('');
      setEndDate('');
      setRemarks('');
      qc.invalidateQueries({ queryKey: ['job-board'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed to record delay'),
  });

  const cards = board.data ?? [];

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold">Job Board</h1>
        <p className="text-sm text-muted-foreground">
          Live production pipeline — updates appear in real time.
        </p>
      </div>

      {board.isPending ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STAGES.map((s) => (
            <Skeleton key={s.id} className="h-64" />
          ))}
        </div>
      ) : board.isError ? (
        <Card>
          <CardContent className="p-6 text-sm text-destructive">
            Failed to load the board. {board.error instanceof Error ? board.error.message : ''}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {STAGES.map((stage) => {
            const inStage = cards.filter((c) => c.stage === stage.id);
            return (
              <div key={stage.id} className="space-y-2">
                <div className={`rounded-t-lg border-t-4 ${stage.accent} px-1`}>
                  <h2 className="flex items-center justify-between px-1 py-2 text-sm font-semibold">
                    {stage.label}
                    <Badge variant="secondary">{inStage.length}</Badge>
                  </h2>
                </div>
                <div className="space-y-2">
                  {inStage.length === 0 && (
                    <p className="rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
                      No jobs
                    </p>
                  )}
                  {inStage.map((card) => (
                    <BoardCardView
                      key={card.id}
                      card={card}
                      pending={move.isPending}
                      onMove={() => move.mutate({ id: card.id, stage: NEXT[card.stage]! })}
                      onDelay={() => setDelayTarget(card)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={delayTarget !== null} onOpenChange={(o) => !o && setDelayTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record delay</DialogTitle>
            <DialogDescription>
              {delayTarget?.job_name ?? `Job card #${delayTarget?.id}`} — why is this job delayed?
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="delay-reason">Reason</Label>
              <Select value={reasonId} onValueChange={setReasonId}>
                <SelectTrigger id="delay-reason">
                  <SelectValue placeholder="Select a reason" />
                </SelectTrigger>
                <SelectContent>
                  {(reasons.data ?? []).map((r) => (
                    <SelectItem key={r.id} value={String(r.id)}>
                      {r.description}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="delay-start">From</Label>
                <Input
                  id="delay-start"
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="delay-end">To</Label>
                <Input
                  id="delay-end"
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="delay-remarks">Remarks</Label>
              <Textarea
                id="delay-remarks"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                rows={2}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDelayTarget(null)}>
              Cancel
            </Button>
            <Button
              disabled={!reasonId || addDelay.isPending}
              onClick={() => addDelay.mutate()}
            >
              Record delay
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
