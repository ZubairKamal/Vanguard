'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays } from 'lucide-react';

import { getKpis } from '@/lib/ofhms';
import { useMe } from '@/lib/auth';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { KpiCard } from '@/components/ofhms/kpi-card';
import { SalesChart } from '@/components/ofhms/sales-chart';
import { GaugeCard } from '@/components/ofhms/gauge-card';
import { QuickActions } from '@/components/ofhms/quick-actions';
import { ActivityTimeline } from '@/components/ofhms/activity-timeline';
import { InventoryStatus } from '@/components/ofhms/inventory-status';
import { TaskList } from '@/components/ofhms/task-list';

const RANGES = ['Last 7 Days', 'Last 30 Days', 'Last 90 Days'];

export default function DashboardPage() {
  const { data: me } = useMe();
  const { data: kpis } = useQuery({ queryKey: ['ofhms', 'kpis'], queryFn: getKpis });
  const [range, setRange] = useState('Last 30 Days');

  const USER_TYPE_NAMES: Record<number, string> = {
    1: 'Administrator',
    2: 'Accountant',
    3: 'Sales',
    4: 'Production',
    5: 'HR',
  };
  const displayName =
    (me?.user.userTypeId != null ? USER_TYPE_NAMES[me.user.userTypeId] : undefined) ??
    me?.user.name?.split(' ')[0] ??
    me?.user.username ??
    'there';

  return (
    <div className="mx-auto max-w-[1400px] space-y-5">
      {/* Welcome row */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-navy-deep md:text-[28px]">
            Welcome back, {displayName}!
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Here&apos;s what&apos;s happening across your business today.
          </p>
        </div>
        <Select value={range} onValueChange={setRange}>
          <SelectTrigger className="w-40" aria-label="Date range">
            <CalendarDays className="h-4 w-4 text-muted-foreground" aria-hidden />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {RANGES.map((r) => (
              <SelectItem key={r} value={r}>
                {r}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Row 1: KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {(kpis ?? []).map((k, i) => (
          <KpiCard key={k.id} kpi={k} index={i} />
        ))}
      </div>

      {/* Row 2: Sales Overview | Business Performance | Quick Actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-12 xl:col-span-6">
          <SalesChart />
        </div>
        <div className="lg:col-span-6 xl:col-span-3">
          <GaugeCard />
        </div>
        <div className="lg:col-span-6 xl:col-span-3">
          <QuickActions />
        </div>
      </div>

      {/* Row 3: Recent Activities | Inventory Status | Upcoming Tasks */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-12 xl:col-span-4">
          <ActivityTimeline />
        </div>
        <div className="lg:col-span-6 xl:col-span-4">
          <InventoryStatus />
        </div>
        <div className="lg:col-span-6 xl:col-span-4">
          <TaskList />
        </div>
      </div>
    </div>
  );
}
