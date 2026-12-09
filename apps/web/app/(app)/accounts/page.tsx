'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { AccountItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, formatAmount, statusBadge } from '@/components/master/master-list';

const PARENT_TYPES: Record<number, string> = {
  1: 'Type 1',
  2: 'Type 2',
  3: 'Type 3',
  4: 'Type 4',
  5: 'Type 5',
  6: 'Type 6',
  7: 'Type 7',
};

const columns: ColumnDef<AccountItem>[] = [
  {
    accessorKey: 'id',
    header: 'Code',
    cell: ({ row }) => <span className="font-mono font-medium">{row.original.id}</span>,
  },
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => row.original.name ?? '—',
  },
  {
    accessorKey: 'parent_type',
    header: 'Group',
    cell: ({ row }) =>
      row.original.parent_type !== null
        ? (PARENT_TYPES[row.original.parent_type] ?? `Type ${row.original.parent_type}`)
        : '—',
  },
  {
    accessorKey: 'is_debit_nature',
    header: 'Nature',
    cell: ({ row }) =>
      row.original.is_debit_nature === null
        ? '—'
        : row.original.is_debit_nature
          ? 'Debit'
          : 'Credit',
  },
  {
    accessorKey: 'balance',
    header: 'Balance',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{formatAmount(row.original.balance)}</span>
    ),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <Button variant="ghost" size="sm" asChild>
        <Link
          href={`/accounts/${row.original.id}`}
          aria-label={`Edit account ${row.original.name ?? row.original.id}`}
        >
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function AccountsPage() {
  return (
    <MasterList<AccountItem>
      title="Chart of Accounts"
      description="Account heads for your company"
      endpoint="/accounts"
      queryKey="accounts"
      columns={columns}
      searchPlaceholder="Search name or code…"
      createHref="/accounts/new"
      createLabel="New account"
      emptyText="No account heads found."
    />
  );
}
