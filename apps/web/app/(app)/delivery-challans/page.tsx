'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { DeliveryChallan } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<DeliveryChallan>[] = [
  {
    accessorKey: 'id',
    header: 'Challan #',
    cell: ({ row }) => (
      <Link href={`/delivery-challans/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.number ?? `#${row.original.id}`}
      </Link>
    ),
  },
  { accessorKey: 'customer_id', header: 'Customer', cell: ({ row }) => `#${row.original.customer_id}` },
  { accessorKey: 'sales_order_id', header: 'Order', cell: ({ row }) => `#${row.original.sales_order_id}` },
  {
    accessorKey: 'challan_date',
    header: 'Date',
    cell: ({ row }) => (row.original.challan_date ? new Date(row.original.challan_date).toLocaleDateString('en-GB') : '—'),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
];

export default function DeliveryChallansPage() {
  return (
    <MasterList<DeliveryChallan>
      title="Delivery Challans"
      description="Goods delivery challans created from job cards."
      endpoint="/delivery-challans"
      queryKey="delivery-challans"
      columns={columns}
      emptyText="No challans yet — convert a job card to create one."
    />
  );
}
