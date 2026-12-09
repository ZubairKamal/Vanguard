'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { JournalEntryItem } from '@/lib/types';
import { MasterList, formatAmount } from '@/components/master/master-list';
import { DocStatusBadge } from '@/components/accounting/doc-status';

function fmtDate(v: string | null) {
  return v ? new Date(v).toLocaleDateString('en-GB') : '—';
}

const columns: ColumnDef<JournalEntryItem>[] = [
  {
    accessorKey: 'pair_number',
    header: 'Document',
    cell: ({ row }) => (
      <Link
        href={`/journal-entries/${row.original.id}`}
        className="font-mono font-medium text-primary hover:underline"
      >
        {row.original.pair_number ?? `#${row.original.id}`}
      </Link>
    ),
  },
  {
    accessorKey: 'entry_date',
    header: 'Date',
    cell: ({ row }) => fmtDate(row.original.entry_date),
  },
  {
    accessorKey: 'voucher_type_id',
    header: 'Leg',
    cell: ({ row }) => (row.original.voucher_type_id === 11 ? 'Debit' : 'Credit'),
  },
  {
    accessorKey: 'account_id',
    header: 'Account',
    cell: ({ row }) => (row.original.account_id !== null ? `#${row.original.account_id}` : '—'),
  },
  {
    accessorKey: 'title',
    header: 'Title',
    cell: ({ row }) => row.original.title ?? '—',
  },
  {
    accessorKey: 'amount',
    header: 'Amount',
    cell: ({ row }) => formatAmount(row.original.amount),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => <DocStatusBadge statusId={row.original.status_id} />,
  },
];

export default function JournalEntriesPage() {
  return (
    <MasterList<JournalEntryItem>
      title="Journal Entries"
      description="General journal legs — documents are balanced debit/credit pairs (GJRNL)."
      endpoint="/journal-entries"
      queryKey="journal-entries"
      columns={columns}
      searchPlaceholder="Search pair, title…"
      createHref="/journal-entries/new"
      createLabel="New Journal"
      emptyText="No journal entries yet."
    />
  );
}
