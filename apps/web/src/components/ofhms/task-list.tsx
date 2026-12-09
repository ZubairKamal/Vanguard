'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { getTasks, type Task } from '@/lib/ofhms';
import { cn } from '@/lib/utils';

const PRIORITY: Record<Task['priority'], string> = {
  high: 'bg-red-500/12 text-red-600 dark:text-red-400',
  medium: 'bg-amber-500/12 text-amber-600 dark:text-amber-400',
  low: 'bg-sky-500/12 text-sky-600 dark:text-sky-400',
};

export function TaskList() {
  const { data } = useQuery({ queryKey: ['ofhms', 'tasks'], queryFn: getTasks });
  const [done, setDone] = useState<Record<number, boolean>>({});
  const items = data ?? [];

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-navy-deep">Upcoming Tasks</h3>
        <Link href="#" className="text-xs font-semibold text-primary hover:underline">
          View All
        </Link>
      </div>
      <ul className="mt-4 flex-1 space-y-3">
        {items.map((t) => {
          const checked = done[t.id] ?? t.done;
          return (
            <li key={t.id} className="flex items-center gap-3">
              <button
                type="button"
                role="checkbox"
                aria-checked={checked}
                aria-label={`Mark "${t.title}" as ${checked ? 'not done' : 'done'}`}
                onClick={() => setDone((d) => ({ ...d, [t.id]: !checked }))}
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-md border-2 transition-colors',
                  checked
                    ? 'border-emerald-500 bg-emerald-500 text-white'
                    : 'border-border bg-card hover:border-primary/50',
                )}
              >
                {checked && (
                  <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
                    <path d="M2 6.5 4.8 9 10 3.5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
              <div className="min-w-0 flex-1">
                <p className={cn('truncate text-sm', checked && 'text-muted-foreground line-through')}>
                  {t.title}
                </p>
                <p className="text-xs text-muted-foreground">{t.time}</p>
              </div>
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize',
                  PRIORITY[t.priority],
                )}
              >
                {t.priority}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
