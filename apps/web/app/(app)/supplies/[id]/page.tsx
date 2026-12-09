'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'description', label: 'Description', type: 'text', required: true, placeholder: 'e.g. A4 Paper 80gsm' },
  {
    name: 'reorder_level',
    label: 'Reorder level',
    type: 'number',
    omitEmpty: true,
    hint: 'Low-stock alert threshold — leave empty to disable',
  },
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

export default function SupplyFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid supply id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="supply"
      basePath="/supplies"
      endpoint="/supplies"
      queryKey="supplies"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
