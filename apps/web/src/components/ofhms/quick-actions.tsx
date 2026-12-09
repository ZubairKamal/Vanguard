'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { motion, useReducedMotion } from 'motion/react';

import { getQuickActions } from '@/lib/ofhms';
import { cn } from '@/lib/utils';
import { iconFor } from './icons';

const TINTS: Record<string, string> = {
  blue: 'bg-blue-500/12 text-blue-600 dark:text-blue-400',
  orange: 'bg-orange-500/12 text-orange-600 dark:text-orange-400',
  green: 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400',
  purple: 'bg-violet-500/12 text-violet-600 dark:text-violet-400',
};

const HREFS: Record<string, string> = {
  invoice: '/invoices/new',
  purchase: '/purchases/new',
  employee: '/users',
  report: '/reports',
};

export function QuickActions() {
  const { data } = useQuery({ queryKey: ['ofhms', 'quick-actions'], queryFn: getQuickActions });
  const reduceMotion = useReducedMotion();

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <h3 className="text-base font-bold text-navy-deep">Quick Actions</h3>
      <div className="mt-4 grid flex-1 grid-cols-2 gap-3">
        {(data ?? []).map((action, i) => {
          const Icon = iconFor(action.icon);
          const inner = (
            <>
              <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', TINTS[action.tint])}>
                <Icon className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span className="text-center text-xs font-semibold leading-tight text-foreground">
                {action.label}
              </span>
            </>
          );
          const cls =
            'flex flex-col items-center justify-center gap-2 rounded-xl border border-border/60 bg-card/80 p-3 text-center transition-colors hover:border-primary/40 hover:bg-accent/50';
          return reduceMotion ? (
            <Link key={action.id} href={HREFS[action.id] ?? '#'} className={cls}>
              {inner}
            </Link>
          ) : (
            <motion.div
              key={action.id}
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.3 + i * 0.05, duration: 0.3 }}
              className={cls}
            >
              <Link href={HREFS[action.id] ?? '#'} className="flex flex-col items-center gap-2">
                {inner}
              </Link>
            </motion.div>
          );
        })}
      </div>
    </div>
  );
}
