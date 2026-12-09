'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { Quotation } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<Quotation>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/quotations/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.id}
      </Link>
    ),
  },
  { accessorKey: 'customer_id', header: 'Customer', cell: ({ row }) => `#${row.original.customer_id}` },
  {
    accessorKey: 'quotation_reference',
    header: 'Reference',
    cell: ({ row }) => row.original.quotation_reference ?? '—',
  },
  {
    accessorKey: 'amount',
    header: 'Amount',
    cell: ({ row }) => <span className="font-mono">{row.original.amount ?? '—'}</span>,
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
];

export default function QuotationsPage() {
  return (
    <MasterList<Quotation>
      title="Quotations"
      description="Customer quotations — convert to a sales order with one click."
      endpoint="/quotations"
      queryKey="quotations"
      columns={columns}
      searchPlaceholder="Search references…"
      createHref="/quotations/new"
      createLabel="New Quotation"
      emptyText="No quotations yet."
    />
  );
}
