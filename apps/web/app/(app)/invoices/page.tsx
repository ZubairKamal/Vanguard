'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { Invoice } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<Invoice>[] = [
  {
    accessorKey: 'id',
    header: 'Invoice #',
    cell: ({ row }) => (
      <Link href={`/invoices/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.number ?? `#${row.original.id}`}
      </Link>
    ),
  },
  { accessorKey: 'customer_id', header: 'Customer', cell: ({ row }) => `#${row.original.customer_id}` },
  {
    accessorKey: 'amount',
    header: 'Amount',
    cell: ({ row }) => <span className="font-mono">{row.original.amount ?? '—'}</span>,
  },
  {
    accessorKey: 'invoice_date',
    header: 'Date',
    cell: ({ row }) => (row.original.invoice_date ? new Date(row.original.invoice_date).toLocaleDateString('en-GB') : '—'),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
];

export default function InvoicesPage() {
  return (
    <MasterList<Invoice>
      title="Invoices"
      description="Customer invoices — posting writes the ledger and issues stock."
      endpoint="/invoices"
      queryKey="invoices"
      columns={columns}
      emptyText="No invoices yet — convert a challan to create one."
    />
  );
}
