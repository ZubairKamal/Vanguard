'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { JobCard } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<JobCard>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/job-cards/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        #{row.original.id}
      </Link>
    ),
  },
  { accessorKey: 'machine_id', header: 'Machine', cell: ({ row }) => `#${row.original.machine_id}` },
  { accessorKey: 'sales_order_id', header: 'Order', cell: ({ row }) => (row.original.sales_order_id ? `#${row.original.sales_order_id}` : '—') },
  {
    accessorKey: 'bulk_quantity',
    header: 'Bulk qty',
    cell: ({ row }) => <span className="font-mono">{row.original.bulk_quantity ?? '—'}</span>,
  },
  {
    accessorKey: 'total_amount',
    header: 'Total',
    cell: ({ row }) => <span className="font-mono">{row.original.total_amount ?? '—'}</span>,
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
];

export default function JobCardsPage() {
  return (
    <MasterList<JobCard>
      title="Job Cards"
      description="Production job cards created from sales orders."
      endpoint="/job-cards"
      queryKey="job-cards"
      columns={columns}
      emptyText="No job cards yet — create one from a sales order."
    />
  );
}
