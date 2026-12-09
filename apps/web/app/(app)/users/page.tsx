'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import { Pencil, Search, Users as UsersIcon } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { UserListItem } from '@/lib/types';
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

const USER_TYPES: Record<number, string> = {
  1: 'Administrator',
  2: 'Accountant',
  3: 'Sales',
  4: 'Production',
  5: 'HR',
};

function statusBadge(statusId: number | null) {
  if (statusId === 10) return <Badge variant="success">Active</Badge>;
  if (statusId === 40) return <Badge variant="destructive">Discarded</Badge>;
  return <Badge variant="secondary">{statusId ?? '—'}</Badge>;
}

function formatDateTime(value: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

const columns: ColumnDef<UserListItem>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <div className="font-medium">{row.original.name ?? '—'}</div>
    ),
  },
  {
    accessorKey: 'username',
    header: 'Username',
    cell: ({ row }) => <span className="text-muted-foreground">{row.original.username ?? '—'}</span>,
  },
  {
    accessorKey: 'user_type_id',
    header: 'Type',
    cell: ({ row }) => USER_TYPES[row.original.user_type_id ?? -1] ?? '—',
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
  {
    accessorKey: 'is_logged_in',
    header: 'Online',
    cell: ({ row }) =>
      row.original.is_logged_in ? <Badge variant="success">Yes</Badge> : <Badge variant="secondary">No</Badge>,
  },
  {
    accessorKey: 'last_login_at',
    header: 'Last login',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{formatDateTime(row.original.last_login_at)}</span>
    ),
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/users/${row.original.id}`} aria-label={`Edit ${row.original.name ?? row.original.username}`}>
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function UsersPage() {
  const [globalFilter, setGlobalFilter] = useState('');
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['users'],
    queryFn: () => apiFetch<UserListItem[]>('/users'),
  });

  const table = useReactTable({
    data: data ?? [],
    columns,
    state: { globalFilter },
    onGlobalFilterChange: setGlobalFilter,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
  });

  const rows = table.getRowModel().rows;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
          <p className="text-sm text-muted-foreground">User administration for your company</p>
        </div>
        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            value={globalFilter}
            onChange={(e) => setGlobalFilter(e.target.value)}
            placeholder="Search users…"
            className="pl-9"
            aria-label="Search users"
          />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <UsersIcon className="h-4 w-4" aria-hidden />
            {isPending ? 'Loading…' : `${rows.length} user${rows.length === 1 ? '' : 's'}`}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isPending ? (
            <div className="space-y-2 p-5">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : isError ? (
            <p className="p-5 text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : 'Failed to load users'}
            </p>
          ) : rows.length === 0 ? (
            <p className="p-5 text-sm text-muted-foreground">No users found.</p>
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
                {rows.map((row) => (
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
      </Card>
    </div>
  );
}
