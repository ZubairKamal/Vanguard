'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { JobCard } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { ConvertButton } from '@/components/pipeline/convert-button';

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <span className="text-muted-foreground">{label}:</span>{' '}
      <span className="font-mono">{value ?? '—'}</span>
    </div>
  );
}

export default function JobCardDetailPage() {
  const { id } = useParams<{ id: string }>();
  const jc = useQuery({
    queryKey: ['job-cards', id],
    queryFn: () => apiFetch<JobCard>(`/job-cards/${id}`),
  });

  if (jc.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!jc.data) return <p className="text-sm text-destructive">Job card not found.</p>;
  const doc = jc.data;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to job cards">
            <Link href="/job-cards"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Job Card #{doc.id}</h1>
            <p className="text-sm text-muted-foreground">
              {doc.sales_order_id ? (
                <>From <Link className="text-primary hover:underline" href={`/sales-orders/${doc.sales_order_id}`}>sales order #{doc.sales_order_id}</Link></>
              ) : 'Standalone job card'}
            </p>
          </div>
          <DocStatusBadge statusId={doc.status_id} />
        </div>
        {doc.sales_order_id && doc.status_id !== 40 && (
          <ConvertButton
            endpoint={`/job-cards/${doc.id}/convert`}
            label="Convert to Challan"
            invalidate={['job-cards', 'delivery-challans']}
          />
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Job spec</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-3">
          <Field label="Machine" value={`#${doc.machine_id}`} />
          <Field label="Vendor" value={`#${doc.vendor_id}`} />
          <Field label="Press size" value={doc.press_size} />
          <Field label="Bulk qty" value={doc.bulk_quantity} />
          <Field label="Colors × Sides" value={`${doc.colors ?? '—'} × ${doc.sides ?? '—'}`} />
          <Field label="Impressions" value={doc.impressions} />
          <Field label="Rate" value={doc.rate} />
          <Field label="Total" value={doc.total_amount} />
          <Field label="Job date" value={doc.job_date ? new Date(doc.job_date).toLocaleDateString('en-GB') : null} />
          {doc.remarks && <div className="sm:col-span-3"><span className="text-muted-foreground">Remarks:</span> {doc.remarks}</div>}
        </CardContent>
      </Card>
    </div>
  );
}
