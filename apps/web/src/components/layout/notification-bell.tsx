'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import { useJobBoardSocket } from '@/lib/job-board';
import type { AppNotification } from '@/lib/types';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const TYPE_DOT: Record<AppNotification['type'], string> = {
  deadline: 'bg-amber-500',
  delayed: 'bg-red-500',
  low_stock: 'bg-orange-500',
};

/** Bell + live notifications. Owns the job-board socket for the whole app. */
export function NotificationBell() {
  const qc = useQueryClient();

  useJobBoardSocket({
    onCard: () => qc.invalidateQueries({ queryKey: ['job-board'] }),
    onDelay: () => {
      qc.invalidateQueries({ queryKey: ['job-board'] });
      toast.info('A job delay was recorded');
    },
    onNotification: (n) => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      qc.invalidateQueries({ queryKey: ['notifications-unread'] });
      toast.warning(n.title, { description: n.body ?? undefined });
    },
  });

  const unread = useQuery({
    queryKey: ['notifications-unread'],
    queryFn: () => apiFetch<number>('/notifications/unread-count'),
    refetchInterval: 60_000,
  });
  const list = useQuery({
    queryKey: ['notifications'],
    queryFn: () => apiFetch<AppNotification[]>('/notifications'),
    enabled: false,
  });

  const count = unread.data ?? 0;
  const items = list.data ?? [];

  const markRead = async (n: AppNotification) => {
    if (n.read_at) return;
    await apiFetch(`/notifications/${n.id}/read`, { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['notifications'] });
    qc.invalidateQueries({ queryKey: ['notifications-unread'] });
  };

  const markAll = async () => {
    await apiFetch('/notifications/read-all', { method: 'POST' });
    qc.invalidateQueries({ queryKey: ['notifications'] });
    qc.invalidateQueries({ queryKey: ['notifications-unread'] });
  };

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open) void list.refetch();
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={`Notifications, ${count} unread`}
        >
          <Bell />
          {count > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80">
        <DropdownMenuLabel className="flex items-center justify-between">
          Notifications
          {count > 0 && (
            <button
              type="button"
              className="text-xs font-normal text-primary hover:underline"
              onClick={(e) => {
                e.preventDefault();
                void markAll();
              }}
            >
              Mark all read
            </button>
          )}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {items.length === 0 && (
          <div className="px-3 py-6 text-center text-sm text-muted-foreground">
            No notifications yet
          </div>
        )}
        {items.slice(0, 10).map((n) => (
          <DropdownMenuItem
            key={n.id}
            className="flex cursor-pointer items-start gap-2 py-2"
            onSelect={() => void markRead(n)}
          >
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${TYPE_DOT[n.type]}`} />
            <span className="min-w-0">
              <span className={`block truncate text-sm ${n.read_at ? 'text-muted-foreground' : 'font-medium'}`}>
                {n.title}
              </span>
              {n.body && (
                <span className="block truncate text-xs text-muted-foreground">{n.body}</span>
              )}
              <span className="block text-[10px] text-muted-foreground">
                {new Date(n.created_at).toLocaleString()}
              </span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
