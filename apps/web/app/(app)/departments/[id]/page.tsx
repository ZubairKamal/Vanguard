'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'acronym', label: 'Acronym', type: 'text', placeholder: 'e.g. PRD' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Department name' },
  {
    name: 'status_id',
    label: 'Status',
    type: 'select',
    editOnly: true,
    numeric: true,
    options: [
      { value: '10', label: 'Active' },
      { value: '40', label: 'Discarded' },
    ],
  },
];

export default function DepartmentFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid department id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="department"
      basePath="/departments"
      endpoint="/departments"
      queryKey="departments"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
