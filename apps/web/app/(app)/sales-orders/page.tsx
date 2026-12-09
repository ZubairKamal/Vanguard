'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { SalesOrder } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<SalesOrder>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/sales-orders/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.number ?? `#${row.original.id}`}
      </Link>
    ),
  },
  { accessorKey: 'customer_id', header: 'Customer', cell: ({ row }) => `#${row.original.customer_id}` },
  { accessorKey: 'quotation_id', header: 'From quotation', cell: ({ row }) => `#${row.original.quotation_id}` },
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

export default function SalesOrdersPage() {
  return (
    <MasterList<SalesOrder>
      title="Sales Orders"
      description="Purchase orders created from accepted quotations."
      endpoint="/sales-orders"
      queryKey="sales-orders"
      columns={columns}
      emptyText="No sales orders yet — convert a quotation to create one."
    />
  );
}
