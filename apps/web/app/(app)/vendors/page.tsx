'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { VendorItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, formatAmount, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<VendorItem>[] = [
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
    accessorKey: 'term_days',
    header: 'Terms',
    cell: ({ row }) =>
      row.original.term_days !== null ? `${row.original.term_days} days` : '—',
  },
  {
    accessorKey: 'rate',
    header: 'Rate',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{formatAmount(row.original.rate)}</span>
    ),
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
          href={`/vendors/${row.original.id}`}
          aria-label={`Edit vendor ${row.original.name ?? row.original.id}`}
        >
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function VendorsPage() {
  return (
    <MasterList<VendorItem>
      title="Vendors"
      description="Vendor / payee master records"
      endpoint="/vendors"
      queryKey="vendors"
      columns={columns}
      searchPlaceholder="Search name or acronym…"
      createHref="/vendors/new"
      createLabel="New vendor"
      emptyText="No vendors found."
    />
  );
}
