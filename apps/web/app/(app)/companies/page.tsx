'use client';

import { useQuery } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

interface Company {
  id: number;
  name: string;
  gst_number: string | null;
  ntn_number: string | null;
  address: string | null;
  contact: string | null;
  version: number;
}

const FIELDS: { key: keyof Company; label: string }[] = [
  { key: 'name', label: 'Name' },
  { key: 'gst_number', label: 'GST number' },
  { key: 'ntn_number', label: 'NTN number' },
  { key: 'address', label: 'Address' },
  { key: 'contact', label: 'Contact' },
];

export default function CompaniesPage() {
  const { data, isPending, isError, error } = useQuery({
    queryKey: ['companies', 'me'],
    queryFn: () => apiFetch<Company>('/companies/me'),
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Companies</h1>
        <p className="text-sm text-muted-foreground">Your company profile</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="h-4 w-4" aria-hidden />
            Company details
          </CardTitle>
          <CardDescription>Scoped to your account</CardDescription>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-5 w-full" />
              ))}
            </div>
          ) : isError ? (
            <p className="text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : 'Failed to load company'}
            </p>
          ) : data ? (
            <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              {FIELDS.map(({ key, label }) => (
                <div key={key}>
                  <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    {label}
                  </dt>
                  <dd className="mt-0.5 text-sm">{data[key] ?? '—'}</dd>
                </div>
              ))}
              <div>
                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  Version
                </dt>
                <dd className="mt-0.5 text-sm">{data.version}</dd>
              </div>
            </dl>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
