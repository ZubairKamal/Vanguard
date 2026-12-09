'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { SupplyItem } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';
import { Badge } from '@/components/ui/badge';

const columns: ColumnDef<SupplyItem>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/supplies/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.id}
      </Link>
    ),
  },
  {
    accessorKey: 'description',
    header: 'Description',
    cell: ({ row }) => row.original.description ?? '—',
  },
  {
    accessorKey: 'quantity',
    header: 'On hand',
    cell: ({ row }) => <span className="font-mono">{row.original.quantity ?? 0}</span>,
  },
  {
    accessorKey: 'reorder_level',
    header: 'Reorder at',
    cell: ({ row }) =>
      row.original.reorder_level !== null ? (
        <span className="font-mono">{row.original.reorder_level}</span>
      ) : (
        '—'
      ),
  },
  {
    id: 'low_stock',
    header: 'Stock',
    cell: ({ row }) =>
      row.original.reorder_level !== null &&
      (row.original.quantity ?? 0) <= row.original.reorder_level ? (
        <Badge variant="destructive">Low</Badge>
      ) : (
        <Badge variant="secondary">OK</Badge>
      ),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
];

export default function SuppliesPage() {
  return (
    <MasterList<SupplyItem>
      title="Supplies"
      description="Consumable supplies — on-hand changes only via stock movements."
      endpoint="/supplies"
      queryKey="supplies"
      columns={columns}
      searchPlaceholder="Search description…"
      createHref="/supplies/new"
      createLabel="New Supply"
      emptyText="No supplies yet."
    />
  );
}
