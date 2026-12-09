'use client';

import { motion, useReducedMotion } from 'motion/react';
import { ArrowUpRight } from 'lucide-react';

import type { Kpi } from '@/lib/ofhms';
import { cn } from '@/lib/utils';
import { iconFor } from './icons';

const TINTS: Record<Kpi['tint'], { chip: string; spark: string }> = {
  blue: {
    chip: 'bg-gradient-to-br from-blue-400/30 to-blue-600/15 text-blue-600 dark:from-blue-400/25 dark:to-blue-700/20 dark:text-blue-300',
    spark: '#3b82f6',
  },
  orange: {
    chip: 'bg-gradient-to-br from-orange-400/30 to-orange-600/15 text-orange-600 dark:from-orange-400/25 dark:to-orange-700/20 dark:text-orange-300',
    spark: '#f97316',
  },
  green: {
    chip: 'bg-gradient-to-br from-emerald-400/30 to-emerald-600/15 text-emerald-600 dark:from-emerald-400/25 dark:to-emerald-700/20 dark:text-emerald-300',
    spark: '#10b981',
  },
  purple: {
    chip: 'bg-gradient-to-br from-violet-400/30 to-violet-600/15 text-violet-600 dark:from-violet-400/25 dark:to-violet-700/20 dark:text-violet-300',
    spark: '#8b5cf6',
  },
};

function Sparkline({ data, color }: { data: number[]; color: string }) {
  const w = 96;
  const h = 36;
  const max = Math.max(...data);
  const min = Math.min(...data);
  const span = max - min || 1;
  const points = data
    .map((v, i) => `${(i / (data.length - 1)) * w},${h - 4 - ((v - min) / span) * (h - 8)}`)
    .join(' ');
  const last = data[data.length - 1] ?? 0;
  const lastX = w;
  const lastY = h - 4 - ((last - min) / span) * (h - 8);
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden className="overflow-visible">
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={lastX} cy={lastY} r="2.5" fill={color} />
    </svg>
  );
}

export function KpiCard({ kpi, index = 0 }: { kpi: Kpi; index?: number }) {
  const reduceMotion = useReducedMotion();
  const Icon = iconFor(kpi.icon);
  const tint = TINTS[kpi.tint];

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.06, duration: 0.35, ease: 'easeOut' }}
      className="dash-card relative overflow-hidden p-5"
    >
      <div className="flex items-start justify-between gap-3">
        <div className={cn('flex h-11 w-11 items-center justify-center rounded-full', tint.chip)}>
          <Icon className="h-5 w-5" aria-hidden />
        </div>
        <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-500/12 px-2 py-0.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
          <ArrowUpRight className="h-3 w-3" aria-hidden />
          {kpi.growthPct}%
        </span>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">{kpi.label}</p>
      <div className="mt-1 flex items-end justify-between gap-2">
        <p className="text-2xl font-bold tracking-tight text-navy-deep">{kpi.value}</p>
        <Sparkline data={kpi.spark} color={tint.spark} />
      </div>
    </motion.div>
  );
}
