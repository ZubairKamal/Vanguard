'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { ItemItem } from '@/lib/types';
import { MasterList, statusBadge } from '@/components/master/master-list';
import { Badge } from '@/components/ui/badge';

const columns: ColumnDef<ItemItem>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/items/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.id}
      </Link>
    ),
  },
  { accessorKey: 'type', header: 'Type', cell: ({ row }) => row.original.type ?? '—' },
  { accessorKey: 'size', header: 'Size', cell: ({ row }) => row.original.size ?? '—' },
  { accessorKey: 'material', header: 'Material', cell: ({ row }) => row.original.material ?? '—' },
  {
    accessorKey: 'quantity',
    header: 'On hand',
    cell: ({ row }) => <span className="font-mono">{row.original.quantity}</span>,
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
      row.original.reorder_level !== null && row.original.quantity <= row.original.reorder_level ? (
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

export default function ItemsPage() {
  return (
    <MasterList<ItemItem>
      title="Items"
      description="Stock-keeping items — on-hand changes only via stock movements."
      endpoint="/items"
      queryKey="items"
      columns={columns}
      searchPlaceholder="Search type, size, material…"
      createHref="/items/new"
      createLabel="New Item"
      emptyText="No items yet."
    />
  );
}
