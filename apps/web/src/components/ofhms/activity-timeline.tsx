'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

import { getActivities, type Activity } from '@/lib/ofhms';
import { cn } from '@/lib/utils';
import { iconFor } from './icons';

const TINTS: Record<Activity['tint'], string> = {
  green: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  blue: 'bg-blue-500/12 text-blue-600 dark:text-blue-400',
  purple: 'bg-violet-500/12 text-violet-600 dark:text-violet-400',
  orange: 'bg-orange-500/12 text-orange-600 dark:text-orange-400',
  red: 'bg-red-500/12 text-red-600 dark:text-red-400',
};

export function ActivityTimeline() {
  const { data } = useQuery({ queryKey: ['ofhms', 'activities'], queryFn: getActivities });
  const items = data ?? [];

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-navy-deep">Recent Activities</h3>
        <Link href="#" className="text-xs font-semibold text-primary hover:underline">
          View All
        </Link>
      </div>
      <ol className="mt-4 flex-1 space-y-0">
        {items.map((a, i) => {
          const Icon = iconFor(a.icon);
          const last = i === items.length - 1;
          return (
            <li key={a.id} className="relative flex gap-3 pb-5 last:pb-0">
              {!last && (
                <span
                  className="absolute left-[15px] top-8 h-[calc(100%-24px)] w-px bg-border"
                  aria-hidden
                />
              )}
              <span
                className={cn(
                  'z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full',
                  TINTS[a.tint],
                )}
              >
                <Icon className="h-4 w-4" aria-hidden />
              </span>
              <div className="min-w-0 pt-1">
                <p className="text-sm leading-snug text-foreground">{a.text}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{a.time}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
