'use client';

import * as React from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';

import { cn } from '@/lib/utils';

export interface ComboboxOption {
  value: string;
  label: string;
  /** Secondary text shown after the label and included in matching. */
  hint?: string;
}

interface ComboboxProps {
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  disabled?: boolean;
  id?: string;
  name?: string;
  className?: string;
  /** Allow clearing the selection back to empty. */
  clearable?: boolean;
  /** Max options rendered while filtering (default 50). */
  maxResults?: number;
  onBlur?: () => void;
  'aria-invalid'?: boolean;
  'aria-label'?: string;
}

function score(option: ComboboxOption, q: string): number {
  const label = option.label.toLowerCase();
  const hint = (option.hint ?? '').toLowerCase();
  const needle = q.toLowerCase();
  if (!needle) return 0;
  let s = 0;
  const li = label.indexOf(needle);
  if (li === 0) s += 100;
  else if (li > 0) s += 60;
  else if (hint.includes(needle)) s += 30;
  else {
    // subsequence (fuzzy-lite) fallback
    let i = 0;
    for (const ch of label) if (ch === needle[i]) i++;
    if (i < needle.length) return -1;
    s += 10;
  }
  // word-boundary bonus
  if (label.split(/\W+/).some((w) => w.startsWith(needle))) s += 20;
  return s;
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="bg-yellow-200/70 text-inherit dark:bg-yellow-500/30">{text.slice(idx, idx + q.length)}</mark>
      {text.slice(idx + q.length)}
    </>
  );
}

/**
 * Searchable single-select combobox. Drop-in replacement for the shadcn
 * Select: same string `value`/`onChange` contract, plus type-to-filter,
 * ArrowUp/Down navigation, Enter-to-select (top match or highlighted),
 * Escape to close, "No results found", and match highlighting.
 */
export const Combobox = React.forwardRef<HTMLInputElement, ComboboxProps>(function Combobox(
  {
    value,
    onChange,
    options,
    placeholder = 'Select…',
    disabled,
    id,
    name,
    className,
    clearable = true,
    maxResults = 50,
    onBlur,
    'aria-invalid': ariaInvalid,
    'aria-label': ariaLabel,
  },
  forwardedRef,
) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [highlight, setHighlight] = React.useState(0);
  const [dismissed, setDismissed] = React.useState(false); // closed-without-pick flag
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  React.useImperativeHandle(forwardedRef, () => inputRef.current as HTMLInputElement);

  const selected = options.find((o) => o.value === value);

  const filtered = React.useMemo(() => {
    const q = query.trim();
    const scored = options
      .map((o) => ({ o, s: score(o, q) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => b.s - a.s || a.o.label.localeCompare(b.o.label));
    return scored.slice(0, maxResults).map((x) => x.o);
  }, [options, query, maxResults]);

  React.useEffect(() => setHighlight(0), [query, open]);

  // keep highlighted row visible while arrowing
  React.useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector('[data-highlighted="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [highlight, open]);

  const displayValue = open ? query : (selected?.label ?? '');

  const pick = (opt: ComboboxOption | undefined) => {
    if (!opt) return;
    onChange(opt.value);
    setQuery('');
    setOpen(false);
    setDismissed(false);
  };

  const close = (restore = true) => {
    setOpen(false);
    setQuery('');
    if (restore) setDismissed(true);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!open) setOpen(true);
      else setHighlight((h) => Math.min(h + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (e.key === 'Enter') {
      if (open) {
        e.preventDefault();
        pick(filtered[highlight] ?? filtered[0]);
      }
      // closed: let the form submit naturally
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      close();
    }
  };

  const showList = open && !disabled;

  return (
    <div className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <input
          ref={inputRef}
          id={id}
          name={name}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-autocomplete="list"
          aria-invalid={ariaInvalid}
          aria-label={ariaLabel}
          aria-controls={showList ? `${id ?? 'cb'}-list` : undefined}
          autoComplete="off"
          disabled={disabled}
          placeholder={placeholder}
          value={displayValue}
          onChange={(e) => {
            setQuery(e.target.value);
            setDismissed(false);
            if (!open) setOpen(true);
          }}
          onFocus={() => {
            if (!dismissed) {
              setQuery('');
              setOpen(true);
            }
          }}
          onBlur={() => {
            // delay so option mousedown can fire first
            setTimeout(() => {
              setOpen(false);
              setQuery('');
              onBlur?.();
            }, 120);
          }}
          onKeyDown={onKeyDown}
          className={cn(
            'flex h-9 w-full rounded-md border border-input bg-card py-2 pl-8 pr-14 text-sm shadow-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
            ariaInvalid && 'border-destructive',
          )}
        />
        <span className="absolute right-2 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
          {clearable && value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              aria-label="Clear selection"
              className="rounded p-0.5 text-muted-foreground hover:text-foreground"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange('');
                setQuery('');
                inputRef.current?.focus();
              }}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden />
        </span>
      </div>

      {showList && (
        <div
          ref={listRef}
          id={`${id ?? 'cb'}-list`}
          role="listbox"
          className="absolute z-50 mt-1 max-h-64 w-full overflow-auto rounded-md border bg-popover text-popover-foreground shadow-md"
        >
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">No results found</div>
          ) : (
            filtered.map((o, i) => (
              <div
                key={o.value}
                role="option"
                aria-selected={o.value === value}
                data-highlighted={i === highlight}
                className={cn(
                  'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm',
                  i === highlight && 'bg-accent text-accent-foreground',
                )}
                onMouseDown={(e) => {
                  e.preventDefault(); // keep input focus
                  pick(o);
                }}
                onMouseEnter={() => setHighlight(i)}
              >
                <Check className={cn('h-3.5 w-3.5 shrink-0', o.value === value ? 'opacity-100' : 'opacity-0')} aria-hidden />
                <span className="min-w-0 flex-1 truncate">
                  <Highlight text={o.label} query={query} />
                  {o.hint && <span className="ml-2 text-xs text-muted-foreground">{o.hint}</span>}
                </span>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
});
