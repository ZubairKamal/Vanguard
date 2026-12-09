'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { SpecialJournalItem } from '@/lib/types';
import { MasterList, formatAmount } from '@/components/master/master-list';
import { DocStatusBadge, JOURNAL_TYPE_LABELS } from '@/components/accounting/doc-status';

function fmtDate(v: string | null) {
  return v ? new Date(v).toLocaleDateString('en-GB') : '—';
}

const columns: ColumnDef<SpecialJournalItem>[] = [
  {
    accessorKey: 'id',
    header: 'ID',
    cell: ({ row }) => (
      <Link href={`/special-journals/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        #{row.original.id}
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
    header: 'Type',
    cell: ({ row }) =>
      row.original.voucher_type_id !== null
        ? (JOURNAL_TYPE_LABELS[row.original.voucher_type_id] ?? `Type ${row.original.voucher_type_id}`)
        : '—',
  },
  {
    accessorKey: 'invoice_number',
    header: 'Invoice',
    cell: ({ row }) => row.original.invoice_number ?? '—',
  },
  {
    accessorKey: 'account_id',
    header: 'Account',
    cell: ({ row }) => (row.original.account_id !== null ? `#${row.original.account_id}` : '—'),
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

export default function SpecialJournalsPage() {
  return (
    <MasterList<SpecialJournalItem>
      title="Special Journals"
      description="Payable and receivable sub-ledger entries (SPJNL)."
      endpoint="/special-journals"
      queryKey="special-journals"
      columns={columns}
      searchPlaceholder="Search invoice, description…"
      createHref="/special-journals/new"
      createLabel="New Entry"
      emptyText="No special journals yet."
    />
  );
}
