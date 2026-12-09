'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  CartesianGrid,
  ComposedChart,
  LabelList,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { MoreHorizontal } from 'lucide-react';

import {
  getSalesSeries,
  SALES_RANGES,
  type SalesRange,
} from '@/lib/ofhms';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const NAVY = 'var(--navy)';
const GOLD = 'var(--gold-2)';

export function SalesChart() {
  const [range, setRange] = useState<SalesRange>('This Month');
  const { data } = useQuery({ queryKey: ['ofhms', 'sales', range], queryFn: () => getSalesSeries(range) });

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold text-navy-deep">Sales Overview</h3>
          <div className="mt-2 inline-flex rounded-lg bg-muted/70 p-1">
            {SALES_RANGES.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRange(r)}
                className={cn(
                  'rounded-md px-3 py-1 text-xs font-medium transition-colors',
                  range === r
                    ? 'bg-navy text-white shadow-sm dark:bg-navy-deep dark:text-navy'
                    : 'text-muted-foreground hover:text-foreground',
                )}
                aria-pressed={range === r}
              >
                {r}
              </button>
            ))}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Chart options">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem>Export PNG</DropdownMenuItem>
            <DropdownMenuItem>Export CSV</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-4 h-64 w-full flex-1">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={data ?? []} margin={{ top: 8, right: 8, left: -14, bottom: 0 }} barCategoryGap="28%">
            <defs>
              <linearGradient id="goldLine" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={GOLD} stopOpacity={0.9} />
                <stop offset="100%" stopColor={GOLD} stopOpacity={0.15} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
            <YAxis
              yAxisId="rev"
              tickLine={false}
              axisLine={false}
              fontSize={11}
              tickFormatter={(v: number) => `${Math.round(v / 1000)}k`}
            />
            <YAxis yAxisId="ord" orientation="right" tickLine={false} axisLine={false} fontSize={11} hide />
            <Tooltip
              contentStyle={{
                borderRadius: 'var(--radius)',
                border: '1px solid var(--border)',
                background: 'var(--popover)',
                color: 'var(--popover-foreground)',
                fontSize: 12,
              }}
              formatter={(value, name) => [
                name === 'revenue' ? `PKR ${Number(value).toLocaleString()}` : value,
                name === 'revenue' ? 'Revenue' : 'Orders',
              ]}
            />
            <Bar yAxisId="rev" dataKey="revenue" fill={NAVY} radius={[6, 6, 0, 0]} maxBarSize={44} name="revenue">
              <LabelList
                dataKey="revenue"
                position="top"
                formatter={(v) => `${Math.round(Number(v) / 1000)}k`}
                style={{ fontSize: 10, fill: 'var(--muted-foreground)', fontWeight: 600 }}
              />
            </Bar>
            <Line
              yAxisId="ord"
              type="monotone"
              dataKey="orders"
              stroke={GOLD}
              strokeWidth={2.5}
              dot={{ r: 3, fill: GOLD, strokeWidth: 0 }}
              name="orders"
            />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
