'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowLeft, Save } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { FormField } from '@/components/form-field';

export interface MasterField {
  /** API payload key — must match the endpoint's DTO field name. */
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'number' | 'decimal' | 'select';
  required?: boolean;
  options?: { value: string; label: string }[];
  /** Select only: load options from a GET endpoint returning rows with
   *  `id` + `name` (or `description`), e.g. '/departments?pageSize=500'.
   *  Paginated envelopes ({ data: [...] }) are unwrapped automatically. */
  optionsEndpoint?: string;
  /** Select only: prepend a "—" option that submits null. */
  nullable?: boolean;
  /** Select only: submit Number(value) instead of the raw string. */
  numeric?: boolean;
  createOnly?: boolean;
  editOnly?: boolean;
  /** Empty input omits the key entirely (e.g. auto-assigned account code). */
  omitEmpty?: boolean;
  placeholder?: string;
  hint?: string;
}

export type MasterFormValues = Record<string, string>;

const NULL_OPTION = '__null';

interface MasterFormProps {
  mode: 'create' | 'edit';
  entityLabel: string;
  /** List route to return to, e.g. '/accounts' */
  basePath: string;
  /** API base path, e.g. '/accounts' */
  endpoint: string;
  /** React Query key prefix used by the list page */
  queryKey: string;
  fields: MasterField[];
  recordId?: number;
}

/**
 * Shared create/edit form for master data. All inputs are strings in form
 * state; submit converts per field type (number/decimal/select-numeric) and
 * maps empty values to null so PATCH clears optional fields.
 */
export function MasterForm({
  mode,
  entityLabel,
  basePath,
  endpoint,
  queryKey,
  fields,
  recordId,
}: MasterFormProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const visibleFields = fields.filter((f) =>
    mode === 'create' ? !f.editOnly : !f.createOnly,
  );

  const { data: record, isPending, isError, error } = useQuery({
    queryKey: [queryKey, 'detail', recordId],
    queryFn: () => apiFetch<Record<string, unknown>>(`${endpoint}/${recordId}`),
    enabled: mode === 'edit' && recordId !== undefined,
  });

  const schema = z.object(
    Object.fromEntries(
      visibleFields.map((f) => [
        f.name,
        f.required ? z.string().min(1, `${f.label} is required`) : z.string(),
      ]),
    ),
  );

  const { data: dynamicOptions } = useQuery({
    queryKey: ['field-options', endpoint, fields.map((f) => f.optionsEndpoint).join(',')],
    queryFn: async () => {
      const out = new Map<string, { value: string; label: string }[]>();
      for (const f of fields) {
        if (!f.optionsEndpoint) continue;
        const res = (await apiFetch<unknown>(f.optionsEndpoint)) as
          | Record<string, unknown>[]
          | { data?: Record<string, unknown>[] };
        const rows = Array.isArray(res) ? res : (res.data ?? []);
        out.set(
          f.optionsEndpoint,
          rows.map((r) => ({
            value: String(r.id),
            label: String(r.name ?? r.description ?? r.acronym ?? r.id),
          })),
        );
      }
      return out;
    },
    enabled: fields.some((f) => f.optionsEndpoint),
    staleTime: 60_000,
  });

  const fieldOptions = (f: MasterField) =>
    f.optionsEndpoint ? (dynamicOptions?.get(f.optionsEndpoint) ?? []) : (f.options ?? []);

  const initialValues: MasterFormValues | undefined =
    mode === 'edit' && record
      ? Object.fromEntries(
          visibleFields.map((f) => {
            const v = record[f.name];
            if (v === null || v === undefined) return [f.name, ''];
            if (f.type === 'select' && f.nullable && v === null) return [f.name, NULL_OPTION];
            return [f.name, String(v)];
          }),
        )
      : mode === 'create'
        ? Object.fromEntries(visibleFields.map((f) => [f.name, '']))
        : undefined;

  const form = useForm<MasterFormValues>({
    resolver: zodResolver(schema),
    values: initialValues,
  });

  const onSubmit = form.handleSubmit(async (values) => {
    const body: Record<string, unknown> = {};
    for (const f of visibleFields) {
      const raw = (values[f.name] ?? '').trim();
      if (f.type === 'select') {
        if (raw === NULL_OPTION || (f.nullable && raw === '')) {
          body[f.name] = null;
        } else if (raw !== '') {
          body[f.name] = f.numeric ? Number(raw) : raw;
        } else if (f.omitEmpty) {
          continue;
        } else {
          body[f.name] = null;
        }
      } else if (raw === '') {
        if (f.omitEmpty) continue;
        body[f.name] = null;
      } else if (f.type === 'number' || f.numeric) {
        body[f.name] = Number(raw);
      } else {
        body[f.name] = raw;
      }
    }

    try {
      if (mode === 'create') {
        await apiFetch(endpoint, { method: 'POST', body });
        toast.success(`${entityLabel} created`);
      } else {
        await apiFetch(`${endpoint}/${recordId}`, { method: 'PATCH', body });
        toast.success(`${entityLabel} updated`);
      }
      await queryClient.invalidateQueries({ queryKey: [queryKey] });
      router.push(basePath);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Save failed');
    }
  });

  const renderField = (f: MasterField) => (
    <FormField
      key={f.name}
      control={form.control}
      name={f.name}
      label={f.label}
      required={f.required}
      hint={f.hint}
    >
      {({ value, onChange, onBlur, name, ref, id, invalid }) => {
        if (f.type === 'textarea') {
          return (
            <Textarea
              id={id}
              ref={ref}
              name={name}
              value={value as string}
              onChange={onChange}
              onBlur={onBlur}
              aria-invalid={invalid}
              placeholder={f.placeholder}
            />
          );
        }
        if (f.type === 'select') {
          return (
            <Select value={value as string} onValueChange={onChange}>
              <SelectTrigger id={id} aria-label={f.label} aria-invalid={invalid}>
                <SelectValue placeholder={f.placeholder ?? 'Select…'} />
              </SelectTrigger>
              <SelectContent>
                {f.nullable && (
                  <SelectItem value={NULL_OPTION}>—</SelectItem>
                )}
                {fieldOptions(f).map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        }
        return (
          <Input
            id={id}
            ref={ref}
            name={name}
            type="text"
            inputMode={
              f.type === 'number' ? 'numeric' : f.type === 'decimal' ? 'decimal' : undefined
            }
            value={value as string}
            onChange={onChange}
            onBlur={onBlur}
            aria-invalid={invalid}
            placeholder={f.placeholder}
          />
        );
      }}
    </FormField>
  );

  const title = mode === 'create' ? `New ${entityLabel}` : `Edit ${entityLabel}`;

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label={`Back to ${basePath.slice(1)}`}>
          <Link href={basePath}>
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">
            {mode === 'edit' && recordId !== undefined ? `#${recordId}` : entityLabel}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
          <CardDescription>
            Changes are audited and version-checked. Balance is maintained by vouchers.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {mode === 'edit' && isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : mode === 'edit' && isError ? (
            <p className="text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : `Failed to load ${entityLabel}`}
            </p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <div className="grid gap-4 sm:grid-cols-2">
                {visibleFields.map(renderField)}
              </div>
              <div className="flex items-center gap-2 border-t pt-4">
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  <Save /> {form.formState.isSubmitting ? 'Saving…' : 'Save'}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href={basePath}>Cancel</Link>
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
