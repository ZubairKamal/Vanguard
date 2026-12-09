'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { usePathname } from 'next/navigation';
import { Printer } from 'lucide-react';

import { getSidebarFooter, getSidebarMenu, type ModuleId, type SidebarItem } from '@/lib/ofhms';
import { cn } from '@/lib/utils';
import { iconFor } from './icons';

function MenuLink({ item, collapsed }: { item: SidebarItem; collapsed: boolean }) {
  const pathname = usePathname();
  const Icon = iconFor(item.icon);
  const active = item.href ? pathname === item.href || pathname.startsWith(`${item.href}/`) : false;

  const cls = cn(
    'flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-medium transition-colors',
    collapsed && 'justify-center px-2',
    active
      ? 'gold-gradient text-navy-deep shadow-sm'
      : 'text-navy-soft hover:bg-navy/5 dark:text-navy dark:hover:bg-white/5',
  );

  const inner = (
    <>
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      {!collapsed && <span className="truncate">{item.label}</span>}
    </>
  );

  if (item.href) {
    return (
      <Link href={item.href} className={cls} aria-current={active ? 'page' : undefined} title={collapsed ? item.label : undefined}>
        {inner}
      </Link>
    );
  }
  return (
    <span className={cn(cls, 'cursor-default opacity-90')} title={collapsed ? `${item.label} (soon)` : `${item.label} (soon)`} aria-disabled>
      {inner}
    </span>
  );
}

function SidebarBanner({ collapsed }: { collapsed: boolean }) {
  if (collapsed) return null;
  return (
    <div className="navy-gradient relative mx-3 mb-3 overflow-hidden rounded-2xl p-4 text-white">
      {/* decorative gold waves */}
      <svg viewBox="0 0 200 80" className="absolute inset-x-0 bottom-0 h-16 w-full opacity-40" aria-hidden preserveAspectRatio="none">
        <path d="M0 50 Q50 20 100 45 T200 40 V80 H0 Z" fill="var(--gold-2)" opacity="0.5" />
        <path d="M0 62 Q60 38 120 58 T200 55 V80 H0 Z" fill="var(--gold-1)" opacity="0.7" />
      </svg>
      <p className="relative text-sm font-bold leading-snug">Print Smart.</p>
      <p className="gold-text relative text-sm font-bold">Grow More.</p>
    </div>
  );
}

export function Sidebar({ module, collapsed = false }: { module: ModuleId; collapsed?: boolean }) {
  const { data: menu } = useQuery({
    queryKey: ['ofhms', 'sidebar', module],
    queryFn: () => getSidebarMenu(module),
  });
  const { data: footer } = useQuery({
    queryKey: ['ofhms', 'sidebar-footer'],
    queryFn: getSidebarFooter,
  });
  const items = menu ?? [];
  const footerItems = footer ?? [];

  return (
    <aside
      className={cn(
        'sticky top-0 flex h-screen shrink-0 flex-col border-r border-border/60 bg-card/80 backdrop-blur-md transition-[width] duration-200',
        collapsed ? 'w-[68px]' : 'w-[255px]',
      )}
      aria-label="Module navigation"
    >
      {/* Logo block */}
      <div className={cn('flex h-16 items-center gap-2.5 border-b border-border/60', collapsed ? 'justify-center px-2' : 'px-5')}>
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl gold-gradient text-navy-deep shadow-sm">
          <Printer className="h-4.5 w-4.5" aria-hidden />
        </div>
        {!collapsed && (
          <div className="leading-tight">
            <p className="text-sm font-extrabold tracking-tight text-navy-deep">OFHMS</p>
            <p className="text-[10px] font-medium uppercase tracking-widest text-muted-foreground">ERP Suite</p>
          </div>
        )}
      </div>

      {/* Module menu */}
      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Module menu">
        {items.map((item, i) => (
          <div key={`${item.label}-${i}`}>
            {item.dividerBefore && !collapsed && (
              <div className="mx-2 my-3 border-t border-border/70" aria-hidden />
            )}
            <MenuLink item={item} collapsed={collapsed} />
          </div>
        ))}
      </nav>

      {/* Settings + Help */}
      <div className="space-y-1 border-t border-border/60 px-3 py-3">
        {footerItems.map((item) => (
          <MenuLink key={item.label} item={item} collapsed={collapsed} />
        ))}
      </div>

      <SidebarBanner collapsed={collapsed} />
    </aside>
  );
}
