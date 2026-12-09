'use client';

import Link from 'next/link';
import type { ColumnDef } from '@tanstack/react-table';
import { Pencil } from 'lucide-react';

import type { DepartmentItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { MasterList, statusBadge } from '@/components/master/master-list';

const columns: ColumnDef<DepartmentItem>[] = [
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
    accessorKey: 'status_id',
    header: 'Status',
    cell: ({ row }) => statusBadge(row.original.status_id),
  },
  {
    id: 'actions',
    header: '',
    cell: ({ row }) => (
      <Button variant="ghost" size="sm" asChild>
        <Link href={`/departments/${row.original.id}`} aria-label={`Edit department ${row.original.name ?? row.original.id}`}>
          <Pencil /> Edit
        </Link>
      </Button>
    ),
  },
];

export default function DepartmentsPage() {
  return (
    <MasterList<DepartmentItem>
      title="Departments"
      description="Department master records"
      endpoint="/departments"
      queryKey="departments"
      columns={columns}
      searchPlaceholder="Search name or acronym…"
      createHref="/departments/new"
      createLabel="New department"
      emptyText="No departments found."
    />
  );
}
