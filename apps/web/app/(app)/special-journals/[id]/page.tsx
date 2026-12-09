'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowLeft, Save } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import type { SpecialJournalItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { FormField } from '@/components/form-field';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { DocStatusBadge, JOURNAL_TYPE_LABELS } from '@/components/accounting/doc-status';
import { AccountSelect } from '@/components/accounting/account-select';
import { WorkflowButtons, allowedActions } from '@/components/accounting/workflow-buttons';
import { formatAmount } from '@/components/master/master-list';

const TYPE_OPTIONS = Object.entries(JOURNAL_TYPE_LABELS).map(([v, l]) => ({ value: v, label: l }));

const schema = z.object({
  voucher_type_id: z.string().min(1, 'Type is required'),
  entry_date: z.string().min(1, 'Date is required'),
  account_id: z.string().min(1, 'Account is required'),
  amount: z.string().regex(/^\d+(\.\d{1,4})?$/, 'Enter a positive amount'),
  due_date: z.string(),
  invoice_number: z.string(),
  vendor_id: z.string(),
  description: z.string(),
});
type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  voucher_type_id: '11',
  entry_date: new Date().toISOString().slice(0, 10),
  account_id: '',
  amount: '',
  due_date: '',
  invoice_number: '',
  vendor_id: '',
  description: '',
};

function toBody(v: FormValues, includeTypeAndAmount: boolean) {
  const body: Record<string, unknown> = {
    entry_date: v.entry_date,
    account_id: Number(v.account_id),
    due_date: v.due_date || null,
    invoice_number: v.invoice_number || null,
    vendor_id: v.vendor_id ? Number(v.vendor_id) : null,
    description: v.description || null,
  };
  if (includeTypeAndAmount) {
    body.voucher_type_id = Number(v.voucher_type_id);
    body.amount = v.amount;
  }
  return body;
}

export default function SpecialJournalPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid id.</p>;
  }
  return isNew ? <SpecialJournalCreate /> : <SpecialJournalDetail id={recordId!} />;
}

function SpecialJournalCreate() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const created = await apiFetch<SpecialJournalItem>('/special-journals', {
        method: 'POST',
        body: { ...toBody(values, true), idempotency_key: idemKey.current },
      });
      toast.success(`Special journal #${created.id} created`);
      await queryClient.invalidateQueries({ queryKey: ['special-journals'] });
      router.push('/special-journals');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Header title="New special journal" subtitle="Draft — must be approved then posted" />
      <Card>
        <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField control={form.control} name="voucher_type_id" label="Type" required>
                {({ value, onChange, id }) => (
                  <Select value={value} onValueChange={onChange}>
                    <SelectTrigger id={id}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TYPE_OPTIONS.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
              <FormField control={form.control} name="entry_date" label="Date" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} type="date" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="account_id" label="Account" required>
                {({ value, onChange }) => <AccountSelect value={value} onChange={onChange} />}
              </FormField>
              <FormField control={form.control} name="amount" label="Amount" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} inputMode="decimal" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} placeholder="0.00" />
                )}
              </FormField>
              <FormField control={form.control} name="due_date" label="Due date">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} type="date" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="invoice_number" label="Invoice #">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="vendor_id" label="Vendor ID">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} inputMode="numeric" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} placeholder="Optional" />
                )}
              </FormField>
            </div>
            <FormField control={form.control} name="description" label="Description">
              {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                <Textarea id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
              )}
            </FormField>
            <div className="flex items-center gap-2 border-t pt-4">
              <Button type="submit" disabled={form.formState.isSubmitting}>
                <Save /> {form.formState.isSubmitting ? 'Saving…' : 'Create draft'}
              </Button>
              <Button type="button" variant="outline" asChild><Link href="/special-journals">Cancel</Link></Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function SpecialJournalDetail({ id }: { id: number }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const { data: sj, isPending, isError, error } = useQuery({
    queryKey: ['special-journals', 'detail', id],
    queryFn: () => apiFetch<SpecialJournalItem>(`/special-journals/${id}`),
  });

  useEffect(() => setEditing(false), [id]);

  if (isPending) {
    return <div className="mx-auto max-w-2xl space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (isError || !sj) {
    return <p className="text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Entry not found'}</p>;
  }

  const isDraft = sj.status_id === 10;
  const initial: FormValues = {
    voucher_type_id: String(sj.voucher_type_id ?? 11),
    entry_date: sj.entry_date?.slice(0, 10) ?? '',
    account_id: sj.account_id !== null ? String(sj.account_id) : '',
    amount: sj.amount ?? '',
    due_date: sj.due_date?.slice(0, 10) ?? '',
    invoice_number: sj.invoice_number ?? '',
    vendor_id: sj.vendor_id !== null ? String(sj.vendor_id) : '',
    description: sj.description ?? '',
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Header
        title={`Special journal #${sj.id}`}
        subtitle={sj.description ?? undefined}
        extra={<DocStatusBadge statusId={sj.status_id} />}
      />
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Details</CardTitle>
            <CardDescription>
              {JOURNAL_TYPE_LABELS[sj.voucher_type_id ?? -1] ?? 'Entry'} · {formatAmount(sj.amount)}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {isDraft && !editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            )}
            <WorkflowButtons
              endpoint="/special-journals"
              id={sj.id}
              queryKeys={['special-journals']}
              allowed={allowedActions(sj.status_id)}
              onDone={() => {
                void queryClient.invalidateQueries({ queryKey: ['special-journals', 'detail', id] });
                setEditing(false);
              }}
            />
          </div>
        </CardHeader>
        <CardContent>
          {editing ? (
            <SpecialJournalEditForm
              sj={sj}
              initial={initial}
              onCancel={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                void queryClient.invalidateQueries({ queryKey: ['special-journals'] });
              }}
            />
          ) : (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 text-sm">
              <Field label="Date" value={sj.entry_date ? new Date(sj.entry_date).toLocaleDateString('en-GB') : '—'} />
              <Field label="Type" value={JOURNAL_TYPE_LABELS[sj.voucher_type_id ?? -1] ?? '—'} />
              <Field label="Account" value={sj.account_id !== null ? `#${sj.account_id}` : '—'} />
              <Field label="Amount" value={formatAmount(sj.amount)} />
              <Field label="Due date" value={sj.due_date ? new Date(sj.due_date).toLocaleDateString('en-GB') : '—'} />
              <Field label="Invoice #" value={sj.invoice_number} />
              <Field label="Vendor" value={sj.vendor_id !== null ? `#${sj.vendor_id}` : '—'} />
              <Field label="Description" value={sj.description} />
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function SpecialJournalEditForm({
  sj,
  initial,
  onCancel,
  onSaved,
}: {
  sj: SpecialJournalItem;
  initial: FormValues;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const form = useForm<FormValues>({ resolver: zodResolver(schema), values: initial });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      await apiFetch(`/special-journals/${sj.id}`, {
        method: 'PATCH',
        body: toBody(values, false),
      });
      toast.success('Entry updated');
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    }
  });
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField control={form.control} name="entry_date" label="Date" required>
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} type="date" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="account_id" label="Account" required>
          {({ value, onChange }) => <AccountSelect value={value} onChange={onChange} />}
        </FormField>
        <FormField control={form.control} name="due_date" label="Due date">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} type="date" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="invoice_number" label="Invoice #">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="vendor_id" label="Vendor ID">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} inputMode="numeric" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} placeholder="Optional" />
          )}
        </FormField>
      </div>
      <FormField control={form.control} name="description" label="Description">
        {({ value, onChange, onBlur, name, ref, id, invalid }) => (
          <Textarea id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
        )}
      </FormField>
      <div className="flex items-center gap-2 border-t pt-4">
        <Button type="submit" disabled={form.formState.isSubmitting}>
          <Save /> {form.formState.isSubmitting ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
      </div>
    </form>
  );
}

function Header({ title, subtitle, extra }: { title: string; subtitle?: string; extra?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to special journals">
          <Link href="/special-journals"><ArrowLeft /></Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
        </div>
      </div>
      {extra}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="mt-0.5">{value ?? '—'}</dd>
    </div>
  );
}
