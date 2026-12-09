'use client';

import type { ColumnDef } from '@tanstack/react-table';

import type { StockMovement } from '@/lib/types';
import { MasterList } from '@/components/master/master-list';
import { Badge } from '@/components/ui/badge';

function fmtDate(v: string) {
  return new Date(v).toLocaleDateString('en-GB');
}

const columns: ColumnDef<StockMovement>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => <span className="font-mono text-xs">#{row.original.id}</span>,
  },
  {
    accessorKey: 'movement_date',
    header: 'Date',
    cell: ({ row }) => fmtDate(row.original.movement_date),
  },
  {
    id: 'target',
    header: 'Target',
    cell: ({ row }) =>
      row.original.item_id !== null ? (
        <span>Item #{row.original.item_id}</span>
      ) : (
        <span>Supply #{row.original.supply_id}</span>
      ),
  },
  {
    accessorKey: 'direction',
    header: 'Direction',
    cell: ({ row }) => (
      <Badge variant={row.original.direction === 'in' ? 'success' : 'destructive'}>
        {row.original.direction === 'in' ? 'In' : 'Out'}
      </Badge>
    ),
  },
  {
    accessorKey: 'quantity',
    header: 'Qty',
    cell: ({ row }) => <span className="font-mono">{row.original.quantity}</span>,
  },
  {
    accessorKey: 'notes',
    header: 'Notes',
    cell: ({ row }) => row.original.notes ?? '—',
  },
];

export default function StockMovementsPage() {
  return (
    <MasterList<StockMovement>
      title="Stock Movements"
      description="Immutable stock ledger — every in/out is recorded here."
      endpoint="/stock/movements"
      queryKey="stock-movements"
      columns={columns}
      searchPlaceholder="Search notes, reference…"
      createHref="/stock-movements/new"
      createLabel="New Movement"
      emptyText="No movements yet."
    />
  );
}
