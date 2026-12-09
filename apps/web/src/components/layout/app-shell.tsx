'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Bell, Laptop, Menu, Moon, Sun } from 'lucide-react';
import { useTheme } from 'next-themes';

import { useLogout, useMe } from '@/lib/auth';
import { NOTIFICATION_COUNT, type ModuleId } from '@/lib/ofhms';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Sidebar } from '../ofhms/sidebar';
import { TopModuleTabs } from '../ofhms/top-module-tabs';

function useViewport() {
  const [width, setWidth] = useState<number | null>(null);
  useEffect(() => {
    const update = () => setWidth(window.innerWidth);
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return width;
}

function initialsOf(name: string | null | undefined, fallback: string) {
  return (name ?? fallback)
    .split(/\s+/)
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

function UserMenu({ name, username }: { name: string | null; username: string }) {
  const { theme, setTheme } = useTheme();
  const logout = useLogout();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-9 items-center gap-2 rounded-full border border-border/70 bg-card py-1 pl-1 pr-2.5 shadow-sm transition-colors hover:bg-accent"
          aria-label="Account menu"
        >
          <span className="flex h-7 w-7 items-center justify-center rounded-full gold-gradient text-xs font-bold text-navy-deep">
            {initialsOf(name, username)}
          </span>
          <span className="hidden max-w-28 truncate text-sm font-medium sm:inline">
            {name ?? username}
          </span>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel>
          <div className="flex flex-col">
            <span>{name ?? username}</span>
            <span className="text-xs font-normal text-muted-foreground">@{username}</span>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {mounted && (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              {theme === 'dark' ? <Moon /> : theme === 'light' ? <Sun /> : <Laptop />}
              Theme
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
                <DropdownMenuRadioItem value="light">
                  <Sun /> Light
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">
                  <Moon /> Dark
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="system">
                  <Laptop /> System
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          onSelect={() => logout.mutate()}
          disabled={logout.isPending}
          className="text-destructive focus:text-destructive"
        >
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Faint gold wave lines across the top of the app background. */
function BackgroundWaves() {
  return (
    <svg
      className="pointer-events-none absolute inset-x-0 top-0 h-40 w-full text-gold-2/25"
      viewBox="0 0 1440 160"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path d="M0 40 Q240 10 480 38 T960 36 T1440 30 V0 H0 Z" fill="currentColor" opacity="0.5" />
      <path d="M0 70 Q260 40 520 66 T1040 62 T1440 58 V0 H0 Z" fill="currentColor" opacity="0.3" />
      <path d="M0 100 Q280 74 560 96 T1120 92 T1440 88 V0 H0 Z" fill="currentColor" opacity="0.18" />
    </svg>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { data, isPending, isError } = useMe();
  const router = useRouter();
  const pathname = usePathname();
  const reduceMotion = useReducedMotion();
  const width = useViewport();
  const [module, setModule] = useState<ModuleId>('dashboard');
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (isError) router.replace('/login');
  }, [isError, router]);

  // sidebar: full >1280px, icon rail 768-1280px, drawer <768px
  const isMobile = width !== null && width < 768;
  const collapsed = width !== null && width >= 768 && width <= 1280;

  if (isPending) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="w-full max-w-sm space-y-3">
          <Skeleton className="h-8 w-40" />
          <Skeleton className="h-4 w-64" />
          <Skeleton className="h-4 w-52" />
        </div>
      </div>
    );
  }
  if (!data) return null;

  const user = data.user;

  return (
    <div className="flex min-h-screen bg-app-bg">
      {/* Desktop / tablet sidebar */}
      {!isMobile && (
        <div className="hidden md:block">
          <Sidebar module={module} collapsed={collapsed} />
        </div>
      )}

      {/* Mobile drawer */}
      <AnimatePresence>
        {isMobile && drawerOpen && (
          <>
            <motion.div
              className="fixed inset-0 z-40 bg-black/50"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setDrawerOpen(false)}
              aria-hidden
            />
            <motion.div
              className="glass fixed inset-y-0 left-0 z-50 w-[280px] bg-card/95"
              initial={reduceMotion ? false : { x: -290 }}
              animate={{ x: 0 }}
              exit={reduceMotion ? undefined : { x: -290 }}
              transition={{ duration: 0.2 }}
            >
              <Sidebar module={module} collapsed={false} />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <BackgroundWaves />

        {/* Top bar: hamburger (mobile) + module tabs + bell + avatar */}
        <header className="sticky top-0 z-30 border-b border-border/50 bg-app-bg/80 backdrop-blur-md">
          <div className="flex items-center gap-2 px-4 py-3 md:px-6">
            {isMobile && (
              <Button
                variant="ghost"
                size="icon"
                aria-label="Open navigation"
                aria-expanded={drawerOpen}
                onClick={() => setDrawerOpen(true)}
              >
                <Menu />
              </Button>
            )}
            <div className="min-w-0 flex-1">
              <TopModuleTabs active={module} onSelect={setModule} />
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications, ${NOTIFICATION_COUNT} unread`}>
                <Bell />
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
                  {NOTIFICATION_COUNT}
                </span>
              </Button>
              <UserMenu name={user.name} username={user.username} />
            </div>
          </div>
        </header>

        <main className="relative flex-1 px-4 pb-8 pt-5 md:px-6">
          <motion.div
            key={pathname}
            initial={reduceMotion ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
          >
            {children}
          </motion.div>
        </main>
      </div>
    </div>
  );
}
