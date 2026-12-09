'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const PARENT_TYPE_OPTIONS = Array.from({ length: 7 }, (_, i) => ({
  value: String(i + 1),
  label: `Type ${i + 1}`,
}));

const FIELDS: MasterField[] = [
  {
    name: 'id',
    label: 'Account code',
    type: 'number',
    createOnly: true,
    omitEmpty: true,
    placeholder: 'e.g. 710',
    hint: 'Leave empty to auto-assign the next free code',
  },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'e.g. Bank Charges' },
  {
    name: 'parent_type',
    label: 'Group',
    type: 'select',
    nullable: true,
    options: PARENT_TYPE_OPTIONS,
    hint: 'Account nature group (1–7) used by financial reports',
  },
  {
    name: 'is_debit_nature',
    label: 'Nature',
    type: 'select',
    nullable: true,
    options: [
      { value: 'true', label: 'Debit' },
      { value: 'false', label: 'Credit' },
    ],
  },
  { name: 'description', label: 'Description', type: 'textarea' },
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

export default function AccountFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid account id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="account head"
      basePath="/accounts"
      endpoint="/accounts"
      queryKey="accounts"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
