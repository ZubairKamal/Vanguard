'use client';

import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Check, RotateCcw, Send, Trash2 } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';

export type WorkflowAction = 'approve' | 'post' | 'reverse' | 'discard';

const ACTION_META: Record<
  WorkflowAction,
  { label: string; icon: typeof Check; variant: 'default' | 'outline' | 'destructive' | 'secondary'; confirm?: string }
> = {
  approve: { label: 'Approve', icon: Check, variant: 'default' },
  post: { label: 'Post', icon: Send, variant: 'default' },
  reverse: {
    label: 'Reverse',
    icon: RotateCcw,
    variant: 'outline',
    confirm: 'Reverse this posted document? A mirror entry will be created.',
  },
  discard: {
    label: 'Discard',
    icon: Trash2,
    variant: 'destructive',
    confirm: 'Discard this draft? This cannot be undone.',
  },
};

interface WorkflowButtonsProps {
  /** e.g. '/vouchers' */
  endpoint: string;
  id: number;
  /** React Query keys to invalidate after a transition. */
  queryKeys: string[];
  /** Which transitions are currently allowed (server state drives this). */
  allowed: WorkflowAction[];
  /** Called after a successful transition with the API response. */
  onDone?: () => void;
}

/** Draft -> Approved -> Posted -> Reversed action bar for accounting documents. */
export function WorkflowButtons({ endpoint, id, queryKeys, allowed, onDone }: WorkflowButtonsProps) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<WorkflowAction | null>(null);

  const run = async (action: WorkflowAction) => {
    const meta = ACTION_META[action];
    if (meta.confirm && !window.confirm(meta.confirm)) return;
    setBusy(action);
    try {
      await apiFetch(`${endpoint}/${id}/${action}`, { method: 'POST' });
      toast.success(`${meta.label} successful`);
      for (const key of queryKeys) {
        void queryClient.invalidateQueries({ queryKey: [key] });
      }
      onDone?.();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : `${meta.label} failed`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-wrap gap-2">
      {allowed.map((action) => {
        const meta = ACTION_META[action];
        const Icon = meta.icon;
        return (
          <Button
            key={action}
            variant={meta.variant}
            size="sm"
            disabled={busy !== null}
            onClick={() => void run(action)}
          >
            <Icon /> {busy === action ? 'Working…' : meta.label}
          </Button>
        );
      })}
    </div>
  );
}

/** Status -> allowed transitions, mirroring the API workflow rules. */
export function allowedActions(statusId: number | null): WorkflowAction[] {
  switch (statusId) {
    case 10:
      return ['approve', 'discard'];
    case 20:
      return ['post'];
    case 90:
      return ['reverse'];
    default:
      return [];
  }
}
