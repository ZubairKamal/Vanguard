'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { EmployeeItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, formatAmount, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<EmployeeItem>[] = [
  {
    accessorKey: 'name',
    header: 'Name',
    cell: ({ row }) => (
      <div>
        <div className="font-medium">{row.original.name ?? '—'}</div>
        {row.original.acronym && (
          <div className="text-xs text-muted-foreground">{row.original.acronym}</div>
        )}
      </div>
    ),
  },
  {
    id: 'department',
    header: 'Department',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.department_name ?? '—'}</span>
    ),
  },
  {
    id: 'type',
    header: 'Type',
    cell: ({ row }) => (
      <span className="text-muted-foreground">{row.original.employee_type_name ?? '—'}</span>
    ),
  },
  {
    accessorKey: 'monthly_salary',
    header: 'Salary',
    cell: ({ row }) => formatAmount(row.original.monthly_salary),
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
        <Link href={`/employees/${row.original.id}`} aria-label={`Edit employee ${row.original.name ?? row.original.id}`}>
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function EmployeesPage() {
  return (
    <MasterList<EmployeeItem>
      title="Employees"
      description="Employee master records"
      endpoint="/employees"
      queryKey="employees"
      columns={columns}
      searchPlaceholder="Search name, acronym or contact…"
      createHref="/employees/new"
      createLabel="New employee"
      emptyText="No employees found."
    />
  );
}
