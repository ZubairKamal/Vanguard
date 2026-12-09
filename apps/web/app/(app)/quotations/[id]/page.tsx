'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Quotation } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { DocLines } from '@/components/pipeline/doc-lines';
import { ConvertButton } from '@/components/pipeline/convert-button';

export default function QuotationDetailPage() {
  const { id } = useParams<{ id: string }>();
  const q = useQuery({
    queryKey: ['quotations', id],
    queryFn: () => apiFetch<Quotation>(`/quotations/${id}`),
  });

  if (q.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!q.data) return <p className="text-sm text-destructive">Quotation not found.</p>;
  const doc = q.data;
  const convertible = doc.status_id === 10 || doc.status_id === 20;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to quotations">
            <Link href="/quotations"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Quotation #{doc.id}</h1>
            <p className="text-sm text-muted-foreground">
              Customer #{doc.customer_id} · {doc.payment_term_days ? `${doc.payment_term_days}d terms` : 'no terms'}
            </p>
          </div>
          <DocStatusBadge statusId={doc.status_id} />
        </div>
        {convertible && (
          <ConvertButton
            endpoint={`/quotations/${doc.id}/convert`}
            label="Convert to Sales Order"
            invalidate={['quotations', 'sales-orders']}
          />
        )}
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Customer ref:</span> {doc.customer_reference ?? '—'}</div>
          <div><span className="text-muted-foreground">Quotation ref:</span> {doc.quotation_reference ?? '—'}</div>
          <div><span className="text-muted-foreground">Amount:</span> <span className="font-mono">{doc.amount ?? '—'}</span></div>
          <div><span className="text-muted-foreground">Created:</span> {new Date(doc.created_at).toLocaleString()}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Lines</CardTitle></CardHeader>
        <CardContent><DocLines items={doc.items ?? []} /></CardContent>
      </Card>
    </div>
  );
}
