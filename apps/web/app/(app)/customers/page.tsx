'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { CustomerItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, formatAmount, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<CustomerItem>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.name ?? '—'}</div>
        {row.original.acronym && (
          <div className="text-xs text-muted-foreground">{row.original.acronym}</div>
        )}
      </div>
    ),
  },
  {
    accessorKey: 'contact',
    header: 'Contact',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.contact ?? '—'}</span>
    ),
  },
  {
    accessorKey: 'term_days',
    header: 'Terms',
    cell: ({ row }) =>
      row.original.term_days !== null ? `${row.original.term_days} days` : '—',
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
          href={`/customers/${row.original.id}`}
          aria-label={`Edit customer ${row.original.name ?? row.original.id}`}
        >
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function CustomersPage() {
  return (
    <MasterList<CustomerItem>
      title="Customers"
      description="Customer master records"
      endpoint="/customers"
      queryKey="customers"
      columns={columns}
      searchPlaceholder="Search name, acronym or contact…"
      createHref="/customers/new"
      createLabel="New customer"
      emptyText="No customers found."
    />
  );
}
