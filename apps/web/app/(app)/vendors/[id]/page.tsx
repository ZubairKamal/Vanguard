'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'acronym', label: 'Acronym', type: 'text', placeholder: 'e.g. PAY' },
  { name: 'title', label: 'Title', type: 'text', placeholder: 'e.g. Mr, Ms, Dr' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Company or person name' },
  { name: 'address', label: 'Address', type: 'textarea' },
  {
    name: 'term_days',
    label: 'Payment terms (days)',
    type: 'number',
    placeholder: 'e.g. 30',
  },
  {
    name: 'rate',
    label: 'Rate',
    type: 'decimal',
    placeholder: 'e.g. 1250.00',
    hint: 'Decimal string, up to 4 places',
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

export default function VendorFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid vendor id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="vendor"
      basePath="/vendors"
      endpoint="/vendors"
      queryKey="vendors"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
