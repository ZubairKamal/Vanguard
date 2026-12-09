'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { ChevronLeft, ChevronRight, Plus, Search } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Paginated } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

const PAGE_SIZE = 20;

export function statusBadge(statusId: number | null) {
  if (statusId === 10) return <Badge variant="success">Active</Badge>;
  if (statusId === 40) return <Badge variant="destructive">Discarded</Badge>;
  return <Badge variant="secondary">{statusId ?? '—'}</Badge>;
}

/** numeric(19,4) arrives as a string — format without float math. */
export function formatAmount(value: string | null) {
  if (value === null || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return `PKR ${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

interface MasterListProps<T extends { id: number | string }> {
  title: string;
  description?: string;
  /** API base path, e.g. '/accounts' */
  endpoint: string;
  /** React Query key prefix, e.g. 'accounts' */
  queryKey: string;
  columns: ColumnDef<T>[];
  searchPlaceholder?: string;
  createHref?: string;
  createLabel?: string;
  emptyText?: string;
}

/**
 * Shared server-paginated master list: search box (?q=), page/pageSize
 * controls and a TanStack Table. Used by accounts, customers and vendors.
 */
export function MasterList<T extends { id: number | string }>({
  title,
  description,
  endpoint,
  queryKey,
  columns,
  searchPlaceholder,
  createHref,
  createLabel,
  emptyText = 'No records found.',
}: MasterListProps<T>) {
  const [page, setPage] = useState(1);
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');

  // debounce search → resets to page 1
  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [qInput]);

  const { data, isPending, isError, error } = useQuery({
    queryKey: [queryKey, page, q],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
      if (q) params.set('q', q);
      return apiFetch<Paginated<T>>(`${endpoint}?${params}`);
    },
  });

  const table = useReactTable({
    data: data?.data ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
  });

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        <div className="flex items-center gap-2">
          <div className="relative w-full sm:w-64">
            <Search
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder={searchPlaceholder ?? 'Search…'}
              className="pl-9"
              aria-label={`Search ${title}`}
            />
          </div>
          {createHref && createLabel ? (
            <Button asChild>
              <Link href={createHref}>
                <Plus /> {createLabel}
              </Link>
            </Button>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {isPending
              ? 'Loading…'
              : `${data?.total ?? 0} record${data?.total === 1 ? '' : 's'}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isPending ? (
            <div className="space-y-2 p-5">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : `Failed to load ${title.toLowerCase()}`}
            </p>
          ) : table.getRowModel().rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">{emptyText}</p>
          ) : (
            <Table>
              <TableHeader>
                {table.getHeaderGroups().map((hg) => (
                  <TableRow key={hg.id}>
                    {hg.headers.map((header) => (
                      <TableHead key={header.id}>
                        {header.isPlaceholder
                          ? null
                          : flexRender(header.column.columnDef.header, header.getContext())}
                      </TableHead>
                    ))}
                  </TableRow>
                ))}
              </TableHeader>
              <TableBody>
                {table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id}>
                    {row.getVisibleCells().map((cell) => (
                      <TableCell key={cell.id}>
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {data && data.total > 0 && (
          <div className="flex items-center justify-between border-t px-5 py-3">
            <p className="text-sm text-muted-foreground">
              Page {data.page} of {totalPages} · {data.total} total
            </p>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                <ChevronLeft /> Prev
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next <ChevronRight />
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
