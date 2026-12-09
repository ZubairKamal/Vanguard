'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';

import { API_URL, apiFetch } from '@/lib/api';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

interface FilterDef {
  key: string;
  label: string;
  type: 'date' | 'month' | 'int' | 'text';
  required?: boolean;
}

interface ReportMeta {
  id: string;
  title: string;
  description: string;
  filters: FilterDef[];
}

interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

interface ReportResult {
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
}

function groupTitle(id: string): string {
  if (['balance-sheet', 'trial-balance', 'post-closing-trial-balance', 'income-statement', 'income-statement-monthwise', 'general-ledger', 'gjrnl-detail', 'expense-report', 'revenue-report', 'cost-center'].includes(id)) return 'Financial Statements';
  if (id.startsWith('impression')) return 'Production';
  if (id.startsWith('employee-attendance')) return 'HR';
  if (['quotation-single', 'challan-single', 'invoice-single', 'sales-tax-invoice', 'invor-detail'].includes(id)) return 'Sales Documents';
  return 'Vouchers & Sub-ledgers';
}

function fmtCell(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return v.toLocaleString();
  return String(v);
}

async function fetchFile(path: string, filename: string, openInTab: boolean) {
  const res = await fetch(`${API_URL}${path}`, { credentials: 'include' });
  if (!res.ok) throw new Error(`Export failed (${res.status})`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  if (openInTab) {
    window.open(url, '_blank');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}

export default function ReportsPage() {
  const [selected, setSelected] = useState<string | null>(null);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [applied, setApplied] = useState<Record<string, string> | null>(null);
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const { data: reports, isPending } = useQuery({
    queryKey: ['reports'],
    queryFn: () => apiFetch<ReportMeta[]>('/reports'),
  });

  const meta = useMemo(() => reports?.find((r) => r.id === selected) ?? null, [reports, selected]);

  const { data: result, isFetching } = useQuery({
    queryKey: ['report', selected, applied],
    queryFn: () =>
      apiFetch<ReportResult>(
        `/reports/${selected}/data?${new URLSearchParams(applied ?? {}).toString()}`,
      ),
    enabled: selected !== null && applied !== null,
  });

  function selectReport(id: string) {
    setSelected(id);
    setFilters({});
    setApplied(null);
  }

  function run() {
    const clean = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== ''));
    setApplied(clean);
  }

  async function exportFile(kind: 'pdf' | 'excel') {
    if (!selected) return;
    setExporting(kind);
    setExportError(null);
    try {
      const qs = new URLSearchParams(applied ?? {}).toString();
      const suffix = qs ? `?${qs}` : '';
      if (kind === 'pdf') {
        await fetchFile(`/reports/${selected}/pdf${suffix}`, `${selected}.pdf`, true);
      } else {
        await fetchFile(`/reports/${selected}/excel${suffix}`, `${selected}.xlsx`, false);
      }
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Export failed');
    } finally {
      setExporting(null);
    }
  }

  const groups = useMemo(() => {
    const m = new Map<string, ReportMeta[]>();
    for (const r of reports ?? []) {
      const g = groupTitle(r.id);
      m.set(g, [...(m.get(g) ?? []), r]);
    }
    return [...m.entries()];
  }, [reports]);

  const hasRun = selected !== null && applied !== null;

  return (
    <div className="space-y-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Reports</h1>
        <p className="text-sm text-muted-foreground">
          Every report enforces your permissions and company scope. Export to PDF or Excel.
        </p>
      </div>
      <div className="grid gap-4 lg:grid-cols-[280px_1fr]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Report Catalog</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {isPending && <Skeleton className="h-40 w-full" />}
            {groups.map(([g, items]) => (
              <div key={g}>
                <p className="mb-1 text-xs font-semibold uppercase text-muted-foreground">{g}</p>
                <div className="space-y-1">
                  {items.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => selectReport(r.id)}
                      className={`block w-full rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted ${
                        selected === r.id ? 'bg-muted font-medium' : ''
                      }`}
                    >
                      {r.title}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">{meta?.title ?? 'Select a report'}</CardTitle>
            {meta && <CardDescription>{meta.description}</CardDescription>}
          </CardHeader>
          <CardContent className="space-y-4">
            {meta && (
              <div className="flex flex-wrap items-end gap-3">
                {meta.filters.map((f) => (
                  <div key={f.key} className="space-y-1">
                    <Label htmlFor={f.key}>
                      {f.label}
                      {f.required ? ' *' : ''}
                    </Label>
                    <Input
                      id={f.key}
                      type={f.type === 'date' ? 'date' : f.type === 'month' ? 'month' : 'text'}
                      className="w-44"
                      value={filters[f.key] ?? ''}
                      onChange={(e) => setFilters((s) => ({ ...s, [f.key]: e.target.value }))}
                    />
                  </div>
                ))}
                <Button onClick={run}>Run</Button>
                <Button
                  variant="outline"
                  disabled={!hasRun || isFetching || exporting !== null}
                  onClick={() => exportFile('pdf')}
                >
                  {exporting === 'pdf' ? 'Rendering…' : 'PDF'}
                </Button>
                <Button
                  variant="outline"
                  disabled={!hasRun || isFetching || exporting !== null}
                  onClick={() => exportFile('excel')}
                >
                  {exporting === 'excel' ? 'Exporting…' : 'Excel'}
                </Button>
              </div>
            )}
            {exportError && <p className="text-sm text-destructive">{exportError}</p>}
            {isFetching && <Skeleton className="h-64 w-full" />}
            {result && !isFetching && (
              <>
                <p className="text-xs text-muted-foreground">{result.subtitle}</p>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {result.columns.map((c) => (
                          <TableHead key={c.key} className={c.align === 'right' ? 'text-right' : ''}>
                            {c.label}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {result.rows.length === 0 && (
                        <TableRow>
                          <TableCell
                            colSpan={result.columns.length}
                            className="text-center text-muted-foreground"
                          >
                            No rows
                          </TableCell>
                        </TableRow>
                      )}
                      {result.rows.map((r, i) => (
                        <TableRow key={i}>
                          {result.columns.map((c) => (
                            <TableCell
                              key={c.key}
                              className={c.align === 'right' ? 'text-right font-mono' : ''}
                            >
                              {fmtCell(r[c.key])}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                      {result.totals && (
                        <TableRow className="bg-muted/50 font-semibold">
                          {result.columns.map((c, i) => (
                            <TableCell key={c.key} className={c.align === 'right' ? 'text-right' : ''}>
                              {i === 0 ? 'Total' : fmtCell(result.totals![c.key])}
                            </TableCell>
                          ))}
                        </TableRow>
                      )}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
            {!meta && !isPending && (
              <p className="text-sm text-muted-foreground">Pick a report from the catalog.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
