'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import type { StockLevel } from '@/lib/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

function LevelTable({ levels, empty }: { levels: StockLevel[] | undefined; empty: string }) {
  if (!levels) return <Skeleton className="h-32 w-full" />;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Kind</TableHead>
          <TableHead>Name</TableHead>
          <TableHead className="text-right">On hand</TableHead>
          <TableHead className="text-right">Reorder at</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {levels.map((l) => {
          const low = l.reorder_level !== null && l.on_hand <= l.reorder_level;
          return (
            <TableRow key={`${l.kind}-${l.id}`}>
              <TableCell className="capitalize">{l.kind}</TableCell>
              <TableCell>
                <Link
                  href={l.kind === 'item' ? `/items/${l.id}` : `/supplies/${l.id}`}
                  className="text-primary hover:underline"
                >
                  #{l.id} {l.label ?? ''}
                </Link>
              </TableCell>
              <TableCell className="text-right font-mono">{l.on_hand}</TableCell>
              <TableCell className="text-right font-mono">{l.reorder_level ?? '—'}</TableCell>
              <TableCell>
                {l.reorder_level === null ? (
                  <Badge variant="secondary">Not tracked</Badge>
                ) : low ? (
                  <Badge variant="destructive">Low</Badge>
                ) : (
                  <Badge variant="secondary">OK</Badge>
                )}
              </TableCell>
            </TableRow>
          );
        })}
        {levels.length === 0 && (
          <TableRow><TableCell colSpan={5} className="py-6 text-center text-muted-foreground">{empty}</TableCell></TableRow>
        )}
      </TableBody>
    </Table>
  );
}

export default function StockLevelsPage() {
  const levels = useQuery({
    queryKey: ['stock', 'levels'],
    queryFn: () => apiFetch<StockLevel[]>('/stock/levels'),
  });
  const low = useQuery({
    queryKey: ['stock', 'low'],
    queryFn: () => apiFetch<StockLevel[]>('/stock/low'),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Stock levels</h1>
          <p className="text-sm text-muted-foreground">
            On-hand quantities across items and supplies — updated only by stock movements.
          </p>
        </div>
        <Button asChild>
          <Link href="/stock-movements/new">New Movement</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Low stock</CardTitle>
          <CardDescription>Items and supplies at or below their reorder level.</CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <LevelTable levels={low.data} empty="Nothing is below its reorder level." />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">All stock</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <LevelTable levels={levels.data} empty="No stock-keeping records yet." />
        </CardContent>
      </Card>
    </div>
  );
}
