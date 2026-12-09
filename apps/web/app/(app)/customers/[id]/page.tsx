'use client';

import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import type { CreditStatus } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
  {
    name: 'credit_limit',
    label: 'Credit limit',
    type: 'decimal',
    placeholder: 'Optional — warn when open receivables exceed it',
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
    <div className="space-y-4">
      <MasterForm
        mode={isNew ? 'create' : 'edit'}
        entityLabel="customer"
        basePath="/customers"
        endpoint="/customers"
        queryKey="customers"
        fields={FIELDS}
        recordId={recordId}
      />
      {!isNew && <CreditStatusCard customerId={recordId!} />}
    </div>
  );
}

function CreditStatusCard({ customerId }: { customerId: number }) {
  const { data } = useQuery({
    queryKey: ['customer-credit', customerId],
    queryFn: () => apiFetch<CreditStatus>(`/customers/${customerId}/credit-status`),
  });
  if (!data) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Credit status</CardTitle>
        <CardDescription>Open receivables against the credit limit.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-6 text-sm">
        <div>
          <div className="text-xs text-muted-foreground">Credit limit</div>
          <div className="font-mono">{data.credit_limit ?? '—'}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Open receivables</div>
          <div className="font-mono">{data.open_receivables.toLocaleString()}</div>
        </div>
        <div>
          <div className="text-xs text-muted-foreground">Available</div>
          <div className="font-mono">{data.available?.toLocaleString() ?? '—'}</div>
        </div>
        {data.exceeds_limit && (
          <Badge variant="destructive">Credit limit exceeded</Badge>
        )}
      </CardContent>
    </Card>
  );
}
