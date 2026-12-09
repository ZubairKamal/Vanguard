'use client';

import { useQuery } from '@tanstack/react-query';
import {
  BarChart3,
  IdCard,
  Landmark,
  LayoutDashboard,
  Package,
  ShoppingBag,
  ShoppingCart,
  Users,
  type LucideIcon,
} from 'lucide-react';

import { getTopModules, type ModuleId } from '@/lib/ofhms';
import { cn } from '@/lib/utils';

const MODULE_ICONS: Record<ModuleId, LucideIcon> = {
  dashboard: LayoutDashboard,
  sales: ShoppingCart,
  purchase: ShoppingBag,
  inventory: Package,
  finance: Landmark,
  hr: Users,
  projects: IdCard,
  reports: BarChart3,
};

// Per-module accent colors for the tab icons (matches the multicolor reference tiles)
const MODULE_TINTS: Record<ModuleId, string> = {
  dashboard: 'text-sky-500',
  sales: 'text-orange-500',
  purchase: 'text-violet-500',
  inventory: 'text-emerald-500',
  finance: 'text-blue-600',
  hr: 'text-pink-500',
  projects: 'text-cyan-600',
  reports: 'text-amber-600',
};

export function TopModuleTabs({
  active,
  onSelect,
}: {
  active: ModuleId;
  onSelect: (m: ModuleId) => void;
}) {
  const { data: modules } = useQuery({ queryKey: ['ofhms', 'modules'], queryFn: getTopModules });

  return (
    <div
      className="flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      role="tablist"
      aria-label="Modules"
    >
      {(modules ?? []).map((m) => {
        const Icon = MODULE_ICONS[m.id];
        const isActive = m.id === active;
        return (
          <button
            key={m.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(m.id)}
            className={cn(
              'flex min-w-[92px] shrink-0 flex-col items-center gap-1.5 rounded-2xl border px-4 py-2.5 transition-all',
              isActive
                ? 'navy-gradient border-transparent text-white shadow-md'
                : 'border-border/70 bg-card/80 text-muted-foreground shadow-sm hover:border-primary/30 hover:text-foreground',
            )}
          >
            <Icon className={cn('h-4.5 w-4.5', isActive ? 'text-gold-1' : MODULE_TINTS[m.id])} aria-hidden />
            <span className="text-xs font-semibold whitespace-nowrap">{m.label}</span>
          </button>
        );
      })}
    </div>
  );
}
