'use client';

import { useQuery } from '@tanstack/react-query';
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';
import { TrendingUp } from 'lucide-react';

import { getGauge } from '@/lib/ofhms';

const NAVY = 'var(--navy)';
const GOLD = 'var(--gold-2)';
const TRACK = 'var(--muted)';

export function GaugeCard() {
  const { data } = useQuery({ queryKey: ['ofhms', 'gauge'], queryFn: getGauge });
  const percent = data?.percent ?? 0;

  const gaugeData = [
    { name: 'done', value: percent },
    { name: 'rest', value: 100 - percent },
  ];

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <h3 className="text-base font-bold text-navy-deep">{data?.label ?? 'Business Performance'}</h3>
      <div className="relative mx-auto mt-2 h-44 w-44">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={gaugeData}
              dataKey="value"
              innerRadius="72%"
              outerRadius="96%"
              startAngle={90}
              endAngle={-270}
              stroke="none"
              isAnimationActive={false}
            >
              <Cell fill={GOLD} />
              <Cell fill={TRACK} />
            </Pie>
            <Tooltip
              formatter={(v) => [`${v}%`, 'Performance']}
              contentStyle={{
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
                background: 'var(--popover)',
                color: 'var(--popover-foreground)',
                fontSize: 12,
              }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-3xl font-bold text-navy-deep">{percent}%</span>
          <span className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="h-3 w-3" aria-hidden />
            {data?.growth ?? ''}
          </span>
        </div>
        {/* navy arc accent overlay for the "growth line" look */}
        <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden>
          <circle
            cx="50"
            cy="50"
            r="42"
            fill="none"
            stroke={NAVY}
            strokeWidth="1.5"
            strokeDasharray="4 6"
            opacity="0.35"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <p className="mt-auto pt-3 text-center text-xs text-muted-foreground">
        Overall business health this period
      </p>
    </div>
  );
}
