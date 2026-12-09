'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { PackageSearch } from 'lucide-react';

import { getInventory, type InventoryStat } from '@/lib/ofhms';
import { cn } from '@/lib/utils';

const TONES: Record<InventoryStat['tone'], { dot: string; text: string }> = {
  green: { dot: 'bg-emerald-500', text: 'text-emerald-600 dark:text-emerald-400' },
  amber: { dot: 'bg-amber-500', text: 'text-amber-600 dark:text-amber-400' },
  red: { dot: 'bg-red-500', text: 'text-red-600 dark:text-red-400' },
};

/** Placeholder illustration — replace with the exported asset from the design. */
function InventoryIllustration() {
  return (
    <svg viewBox="0 0 120 90" className="h-24 w-full" role="img" aria-label="Inventory boxes illustration">
      <rect x="14" y="46" width="34" height="30" rx="4" fill="var(--gold-2)" opacity="0.9" />
      <rect x="20" y="40" width="34" height="30" rx="4" fill="var(--gold-1)" />
      <path d="M37 40v30M20 55h34" stroke="var(--gold-3)" strokeWidth="1.5" opacity="0.6" />
      <rect x="58" y="30" width="30" height="26" rx="4" fill="var(--navy)" />
      <path d="M58 30l15 13 15-13" fill="var(--navy-soft)" />
      <rect x="92" y="52" width="18" height="24" rx="3" fill="var(--info-purple)" opacity="0.85" />
      <circle cx="101" cy="30" r="10" fill="var(--positive)" opacity="0.85" />
      <path d="M96 30l4 4 7-8" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
    </svg>
  );
}

export function InventoryStatus() {
  const { data } = useQuery({ queryKey: ['ofhms', 'inventory'], queryFn: getInventory });
  const items = data ?? [];

  return (
    <div className="dash-card flex h-full flex-col p-5">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-bold text-navy-deep">Inventory Status</h3>
        <Link href="#" className="text-xs font-semibold text-primary hover:underline">
          View Details
        </Link>
      </div>
      <div className="mt-2 flex justify-center rounded-xl bg-muted/40 px-2 py-2">
        <InventoryIllustration />
      </div>
      <ul className="mt-3 flex-1 space-y-2.5">
        {items.map((s) => {
          const tone = TONES[s.tone];
          return (
            <li key={s.label} className="flex items-center justify-between">
              <span className="flex items-center gap-2 text-sm text-foreground">
                <span className={cn('h-2.5 w-2.5 rounded-full', tone.dot)} aria-hidden />
                {s.label}
              </span>
              <span className={cn('text-sm font-bold', tone.text)}>{s.count}</span>
            </li>
          );
        })}
      </ul>
      <Link
        href="/inventory"
        className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
      >
        <PackageSearch className="h-3.5 w-3.5" aria-hidden />
        Manage stock
      </Link>
    </div>
  );
}
