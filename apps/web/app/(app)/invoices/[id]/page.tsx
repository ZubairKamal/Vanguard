'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { Invoice } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { DocStatusBadge } from '@/components/accounting/doc-status';
import { DocLines } from '@/components/pipeline/doc-lines';
import { ConvertButton } from '@/components/pipeline/convert-button';

export default function InvoiceDetailPage() {
  const { id } = useParams<{ id: string }>();
  const inv = useQuery({
    queryKey: ['invoices', id],
    queryFn: () => apiFetch<Invoice>(`/invoices/${id}`),
    refetchInterval: (q) => (q.state.data?.status_id === 10 ? 15000 : false),
  });

  if (inv.isLoading) return <Skeleton className="h-64 w-full" />;
  if (!inv.data) return <p className="text-sm text-destructive">Invoice not found.</p>;
  const doc = inv.data;
  const postable = doc.status_id === 10;

  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild aria-label="Back to invoices">
            <Link href="/invoices"><ArrowLeft /></Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{doc.number ?? `Invoice #${doc.id}`}</h1>
            <p className="text-sm text-muted-foreground">
              Customer #{doc.customer_id} · from{' '}
              <Link className="text-primary hover:underline" href={`/delivery-challans/${doc.delivery_challan_id}`}>
                challan #{doc.delivery_challan_id}
              </Link>
            </p>
          </div>
          <DocStatusBadge statusId={doc.status_id} />
        </div>
        {postable && (
          <ConvertButton
            endpoint={`/invoices/${doc.id}/post`}
            label="Post Invoice"
            invalidate={['invoices', 'ledger', 'stock']}
          />
        )}
      </div>

      {postable && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
          Posting writes the receivable journal (DR receivable / CR income) and issues stock for every line — atomically.
        </p>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <div><span className="text-muted-foreground">Amount:</span> <span className="font-mono">{doc.amount ?? '—'}</span></div>
          <div><span className="text-muted-foreground">Invoice date:</span> {doc.invoice_date ? new Date(doc.invoice_date).toLocaleDateString('en-GB') : '—'}</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Lines</CardTitle></CardHeader>
        <CardContent><DocLines items={doc.items ?? []} /></CardContent>
      </Card>
    </div>
  );
}
