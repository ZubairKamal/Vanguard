'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';

import type { VoucherItem } from '@/lib/types';
import { MasterList, formatAmount } from '@/components/master/master-list';
import { DocStatusBadge, VOUCHER_TYPE_LABELS } from '@/components/accounting/doc-status';

function fmtDate(v: string | null) {
  return v ? new Date(v).toLocaleDateString('en-GB') : '—';
}

const columns: ColumnDef<VoucherItem>[] = [
  {
    accessorKey: 'number',
    header: 'Number',
    cell: ({ row }) => (
      <Link href={`/vouchers/${row.original.id}`} className="font-mono font-medium text-primary hover:underline">
        {row.original.number ?? `#${row.original.id}`}
      </Link>
    ),
  },
  {
    accessorKey: 'voucher_date',
    header: 'Date',
    cell: ({ row }) => fmtDate(row.original.voucher_date),
  },
  {
    accessorKey: 'voucher_type_id',
    header: 'Type',
    cell: ({ row }) =>
      row.original.voucher_type_id !== null
        ? (VOUCHER_TYPE_LABELS[row.original.voucher_type_id] ?? `Type ${row.original.voucher_type_id}`)
        : '—',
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

export default function VouchersPage() {
  return (
    <MasterList<VoucherItem>
      title="Vouchers"
      description="Cash and bank payment/receipt vouchers (TRANS)."
      endpoint="/vouchers"
      queryKey="vouchers"
      columns={columns}
      searchPlaceholder="Search number, title, invoice…"
      createHref="/vouchers/new"
      createLabel="New Voucher"
      emptyText="No vouchers yet."
    />
  );
}
