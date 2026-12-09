'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'acronym', label: 'Acronym', type: 'text', placeholder: 'e.g. REC' },
  { name: 'title', label: 'Title', type: 'text', placeholder: 'e.g. Mr, Ms, Dr' },
  { name: 'name', label: 'Name', type: 'text', required: true, placeholder: 'Company or person name' },
  { name: 'address', label: 'Address', type: 'textarea' },
  { name: 'contact', label: 'Contact', type: 'text', placeholder: 'Phone / mobile' },
  {
    name: 'term_days',
    label: 'Payment terms (days)',
    type: 'number',
    placeholder: 'e.g. 30',
  },
  { name: 'gst_number', label: 'GST number', type: 'text' },
  { name: 'ntn_number', label: 'NTN number', type: 'text' },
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

export default function CustomerFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid customer id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="customer"
      basePath="/customers"
      endpoint="/customers"
      queryKey="customers"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
