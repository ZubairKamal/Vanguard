'use client';

import Link from 'next/link';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Banknote, ClipboardList, Factory, TrendingUp, Wallet } from 'lucide-react';

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { KPIS, MONTHLY, QUICK_ACTIONS, RECENT_ACTIVITY } from '@/lib/dashboard-data';
import { cn } from '@/lib/utils';

const KPI_ICONS = [TrendingUp, ClipboardList, Factory, Wallet];

const CHART_TOOLTIP_STYLE = {
  borderRadius: 'var(--radius)',
  border: '1px solid var(--border)',
  background: 'var(--popover)',
  color: 'var(--popover-foreground)',
  fontSize: '12px',
};

export default function DashboardPage() {
  const reduceMotion = useReducedMotion();
  const anim = (delay: number) =>
    reduceMotion
      ? {}
      : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.3 } };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">
          Business overview for the current company
        </p>
      </div>

      {/* KPI row */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {KPIS.map((kpi, i) => {
          const Icon = KPI_ICONS[i % KPI_ICONS.length];
          return (
            <motion.div key={kpi.label} {...anim(i * 0.05)}>
              <Card className="h-full">
                <CardContent className="flex items-start justify-between p-5">
                  <div>
                    <p className="text-sm text-muted-foreground">{kpi.label}</p>
                    <p className="mt-1 text-2xl font-semibold tracking-tight">{kpi.value}</p>
                    <p
                      className={cn(
                        'mt-1 text-xs font-medium',
                        kpi.tone === 'success' && 'text-emerald-600 dark:text-emerald-400',
                        kpi.tone === 'warning' && 'text-amber-600 dark:text-amber-400',
                        kpi.tone === 'info' && 'text-muted-foreground',
                      )}
                    >
                      {kpi.delta}
                    </p>
                  </div>
                  <div className="rounded-lg bg-primary/10 p-2.5 text-primary">
                    <Icon className="h-5 w-5" aria-hidden />
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </div>

      {/* Bento grid */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <motion.div className="lg:col-span-2" {...anim(0.2)}>
          <Card className="h-full">
            <CardHeader className="flex-row items-start justify-between space-y-0">
              <div>
                <CardTitle>Revenue trend</CardTitle>
                <CardDescription>Last 6 months (sample data)</CardDescription>
              </div>
              <Badge variant="secondary">PKR</Badge>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full" role="img" aria-label="Revenue area chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={MONTHLY} margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="revFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity={0.35} />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `${v / 1000}k`} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} formatter={(v) => [`PKR ${Number(v).toLocaleString()}`, 'Revenue']} />
                    <Area type="monotone" dataKey="revenue" stroke="var(--primary)" strokeWidth={2} fill="url(#revFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div {...anim(0.25)}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle>Orders &amp; jobs</CardTitle>
              <CardDescription>Monthly volume</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full" role="img" aria-label="Orders bar chart">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={MONTHLY} margin={{ top: 4, right: 8, left: -16, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} fontSize={12} />
                    <YAxis tickLine={false} axisLine={false} fontSize={12} />
                    <Tooltip contentStyle={CHART_TOOLTIP_STYLE} cursor={{ fill: 'var(--muted)' }} />
                    <Bar dataKey="orders" fill="var(--primary)" radius={[4, 4, 0, 0]} name="Orders" />
                    <Bar dataKey="jobs" fill="var(--muted-foreground)" radius={[4, 4, 0, 0]} name="Jobs" opacity={0.5} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div className="lg:col-span-2" {...anim(0.3)}>
          <Card className="h-full">
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <div>
                <CardTitle>Recent activity</CardTitle>
                <CardDescription>Latest audited actions</CardDescription>
              </div>
              <Link href="/users" className="text-xs font-medium text-primary hover:underline">
                View all
              </Link>
            </CardHeader>
            <CardContent>
              <ul className="divide-y">
                {RECENT_ACTIVITY.map((item) => (
                  <li key={item.id} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        item.tone === 'success' && 'bg-emerald-500',
                        item.tone === 'warning' && 'bg-amber-500',
                        item.tone === 'info' && 'bg-primary',
                      )}
                      aria-hidden
                    />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">
                        <span className="font-medium">{item.actor}</span>{' '}
                        <span className="text-muted-foreground">{item.action}</span>{' '}
                        {item.target}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground">{item.time}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        </motion.div>

        <motion.div {...anim(0.35)}>
          <Card className="h-full">
            <CardHeader>
              <CardTitle>Quick actions</CardTitle>
              <CardDescription>Common tasks</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {QUICK_ACTIONS.map((action) => (
                <Button key={action.href} variant="outline" className="w-full justify-between" asChild>
                  <Link href={action.href}>
                    {action.label}
                    <ArrowRight className="h-4 w-4" aria-hidden />
                  </Link>
                </Button>
              ))}
              <div className="mt-4 flex items-center gap-2 rounded-lg bg-muted/60 p-3 text-xs text-muted-foreground">
                <Banknote className="h-4 w-4 shrink-0" aria-hidden />
                Sample data — wire to API as modules ship.
              </div>
            </CardContent>
          </Card>
        </motion.div>
      </div>
    </div>
  );
}
