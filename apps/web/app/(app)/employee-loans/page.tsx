'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { EmployeeLoanItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, formatAmount, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<EmployeeLoanItem>[] = [
  {
    accessorKey: 'employee_name',
    header: 'Employee',
    cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.employee_name ?? '—'}</div>
        {row.original.employee_acronym && (
          <div className="text-xs text-muted-foreground">{row.original.employee_acronym}</div>
        )}
      </div>
    ),
  },
  {
    accessorKey: 'principal',
    header: 'Principal',
    cell: ({ row }) => formatAmount(row.original.principal),
  },
  {
    accessorKey: 'installment_amount',
    header: 'Installment',
    cell: ({ row }) => formatAmount(row.original.installment_amount),
  },
  {
    id: 'progress',
    header: 'Paid',
    cell: ({ row }) =>
      `${row.original.paid_installments}/${row.original.total_installments}`,
  },
  {
    accessorKey: 'remaining',
    header: 'Remaining',
    cell: ({ row }) => formatAmount(row.original.remaining),
  },
  {
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/employee-loans/${row.original.id}`} aria-label={`Edit loan ${row.original.id}`}>
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function EmployeeLoansPage() {
  return (
    <MasterList<EmployeeLoanItem>
      title="Employee Loans"
      description="Staff loan register — tracked separately from payroll"
      endpoint="/employee-loans"
      queryKey="employee-loans"
      columns={columns}
      searchPlaceholder=""
      createHref="/employee-loans/new"
      createLabel="New loan"
      emptyText="No loans found."
    />
  );
}
