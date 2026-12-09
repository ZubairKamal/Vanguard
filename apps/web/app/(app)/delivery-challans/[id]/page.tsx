'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { DeliveryChallan } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { DocLines } from '@/components/pipeline/doc-lines';
import { ConvertButton } from '@/components/pipeline/convert-button';

export default function ChallanDetailPage() {
  const { id } = useParams<{ id: string }>();
  const dc = useQuery({
    queryKey: ['delivery-challans', id],
    queryFn: () => apiFetch<DeliveryChallan>(`/delivery-challans/${id}`),
  });

  if (dc.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!dc.data) return <p className="text-sm text-destructive">Challan not found.</p>;
  const doc = dc.data;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to challans">
            <Link href="/delivery-challans"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{doc.number ?? `Challan #${doc.id}`}</h1>
            <p className="text-sm text-muted-foreground">
              Customer #{doc.customer_id} ·{' '}
              <Link className="text-primary hover:underline" href={`/sales-orders/${doc.sales_order_id}`}>
                order #{doc.sales_order_id}
              </Link>
              {doc.job_card_id ? <> · <Link className="text-primary hover:underline" href={`/job-cards/${doc.job_card_id}`}>job card #{doc.job_card_id}</Link></> : null}
            </p>
          </div>
          <DocStatusBadge statusId={doc.status_id} />
        </div>
        {doc.status_id !== 40 && (
          <ConvertButton
            endpoint={`/delivery-challans/${doc.id}/convert`}
            label="Convert to Invoice"
            invalidate={['delivery-challans', 'invoices']}
          />
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Challan ref:</span> {doc.challan_reference ?? '—'}</div>
          <div><span className="text-muted-foreground">Date:</span> {doc.challan_date ? new Date(doc.challan_date).toLocaleDateString('en-GB') : '—'}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Lines</CardTitle></CardHeader>
        <CardContent><DocLines items={doc.items ?? []} /></CardContent>
      </Card>
    </div>
  );
}
