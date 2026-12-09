'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'type', label: 'Type', type: 'text', placeholder: 'e.g. Paper, Card, Label' },
  { name: 'branch', label: 'Branch', type: 'text' },
  { name: 'size', label: 'Size', type: 'text', placeholder: 'e.g. A4' },
  { name: 'material', label: 'Material', type: 'text' },
  { name: 'process', label: 'Process', type: 'text' },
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

export default function ItemFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid item id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="item"
      basePath="/items"
      endpoint="/items"
      queryKey="items"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
