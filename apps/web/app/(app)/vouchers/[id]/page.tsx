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
import type { VoucherItem } from '@/lib/types';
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
import { DocStatusBadge, VOUCHER_TYPE_LABELS } from '@/components/accounting/doc-status';
import { AccountSelect } from '@/components/accounting/account-select';
import { WorkflowButtons, allowedActions } from '@/components/accounting/workflow-buttons';
import { formatAmount } from '@/components/master/master-list';

const TYPE_OPTIONS = Object.entries(VOUCHER_TYPE_LABELS).map(([v, l]) => ({
  value: v,
  label: l,
}));

const schema = z.object({
  voucher_type_id: z.string().min(1, 'Type is required'),
  voucher_date: z.string().min(1, 'Date is required'),
  account_id: z.string().min(1, 'Account is required'),
  amount: z.string().regex(/^\d+(\.\d{1,4})?$/, 'Enter a positive amount'),
  title: z.string(),
  description: z.string(),
  invoice_number: z.string(),
  cheque_number: z.string(),
  month: z.string(),
});
type FormValues = z.infer<typeof schema>;

const EMPTY: FormValues = {
  voucher_type_id: '1',
  voucher_date: new Date().toISOString().slice(0, 10),
  account_id: '',
  amount: '',
  title: '',
  description: '',
  invoice_number: '',
  cheque_number: '',
  month: '',
};

function toBody(v: FormValues, includeTypeAndAmount: boolean) {
  const body: Record<string, unknown> = {
    voucher_date: v.voucher_date,
    account_id: Number(v.account_id),
    title: v.title || null,
    description: v.description || null,
    invoice_number: v.invoice_number || null,
    cheque_number: v.cheque_number || null,
    month: v.month || null,
  };
  if (includeTypeAndAmount) {
    body.voucher_type_id = Number(v.voucher_type_id);
    body.amount = v.amount;
  }
  return body;
}

export default function VoucherPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid voucher id.</p>;
  }
  return isNew ? <VoucherCreate /> : <VoucherDetail id={recordId!} />;
}

function VoucherCreate() {
  const router = useRouter();
  const queryClient = useQueryClient();
  // One key per form mount — retries/double clicks replay the same voucher.
  const idemKey = useRef(crypto.randomUUID());
  const form = useForm<FormValues>({ resolver: zodResolver(schema), defaultValues: EMPTY });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const created = await apiFetch<VoucherItem>('/vouchers', {
        method: 'POST',
        body: { ...toBody(values, true), idempotency_key: idemKey.current },
      });
      toast.success(`Voucher ${created.number ?? created.id} created`);
      await queryClient.invalidateQueries({ queryKey: ['vouchers'] });
      router.push('/vouchers');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Create failed');
    }
  });

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Header title="New voucher" subtitle="Draft — must be approved then posted" />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
        </CardHeader>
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
              <FormField control={form.control} name="voucher_date" label="Date" required>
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
              <FormField control={form.control} name="title" label="Title">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="invoice_number" label="Invoice #">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="cheque_number" label="Cheque #">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
                )}
              </FormField>
              <FormField control={form.control} name="month" label="Month">
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input id={id} ref={ref} name={name} placeholder="YYYY-MM" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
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
              <Button type="button" variant="outline" asChild><Link href="/vouchers">Cancel</Link></Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

function VoucherDetail({ id }: { id: number }) {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const { data: voucher, isPending, isError, error } = useQuery({
    queryKey: ['vouchers', 'detail', id],
    queryFn: () => apiFetch<VoucherItem>(`/vouchers/${id}`),
  });

  useEffect(() => setEditing(false), [id]);

  if (isPending) {
    return <div className="mx-auto max-w-2xl space-y-3"><Skeleton className="h-8 w-48" /><Skeleton className="h-64 w-full" /></div>;
  }
  if (isError || !voucher) {
    return <p className="text-sm text-destructive" role="alert">{error instanceof Error ? error.message : 'Voucher not found'}</p>;
  }

  const isDraft = voucher.status_id === 10;
  const initial: FormValues = {
    voucher_type_id: String(voucher.voucher_type_id ?? 1),
    voucher_date: voucher.voucher_date?.slice(0, 10) ?? '',
    account_id: voucher.account_id !== null ? String(voucher.account_id) : '',
    amount: voucher.amount ?? '',
    title: voucher.title ?? '',
    description: voucher.description ?? '',
    invoice_number: voucher.invoice_number ?? '',
    cheque_number: voucher.cheque_number ?? '',
    month: voucher.month ?? '',
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Header
        title={voucher.number ?? `Voucher #${voucher.id}`}
        subtitle={voucher.title ?? undefined}
        extra={<DocStatusBadge statusId={voucher.status_id} />}
      />

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <div>
            <CardTitle className="text-base">Details</CardTitle>
            <CardDescription>
              {VOUCHER_TYPE_LABELS[voucher.voucher_type_id ?? -1] ?? 'Voucher'} ·{' '}
              {formatAmount(voucher.amount)}
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {isDraft && !editing && (
              <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
            )}
            <WorkflowButtons
              endpoint="/vouchers"
              id={voucher.id}
              queryKeys={['vouchers']}
              allowed={allowedActions(voucher.status_id)}
              onDone={() => {
                void queryClient.invalidateQueries({ queryKey: ['vouchers', 'detail', id] });
                setEditing(false);
              }}
            />
          </div>
        </CardHeader>
        <CardContent>
          {editing ? (
            <VoucherEditForm
              voucher={voucher}
              initial={initial}
              onCancel={() => setEditing(false)}
              onSaved={() => {
                setEditing(false);
                void queryClient.invalidateQueries({ queryKey: ['vouchers'] });
              }}
            />
          ) : (
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 text-sm">
              <Field label="Date" value={voucher.voucher_date ? new Date(voucher.voucher_date).toLocaleDateString('en-GB') : '—'} />
              <Field label="Type" value={VOUCHER_TYPE_LABELS[voucher.voucher_type_id ?? -1] ?? '—'} />
              <Field label="Account" value={voucher.account_id !== null ? `#${voucher.account_id}` : '—'} />
              <Field label="Amount" value={formatAmount(voucher.amount)} />
              <Field label="Invoice #" value={voucher.invoice_number} />
              <Field label="Cheque #" value={voucher.cheque_number} />
              <Field label="Month" value={voucher.month} />
              <Field label="Description" value={voucher.description} />
            </dl>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function VoucherEditForm({
  voucher,
  initial,
  onCancel,
  onSaved,
}: {
  voucher: VoucherItem;
  initial: FormValues;
  onCancel: () => void;
  onSaved: () => void;
}) {
  const form = useForm<FormValues>({ resolver: zodResolver(schema), values: initial });
  const onSubmit = form.handleSubmit(async (values) => {
    try {
      // amount/type are immutable after creation — PATCH editable fields only.
      await apiFetch(`/vouchers/${voucher.id}`, {
        method: 'PATCH',
        body: toBody(values, false),
      });
      toast.success('Voucher updated');
      onSaved();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Save failed');
    }
  });
  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField control={form.control} name="voucher_date" label="Date" required>
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} type="date" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="account_id" label="Account" required>
          {({ value, onChange }) => <AccountSelect value={value} onChange={onChange} />}
        </FormField>
        <FormField control={form.control} name="title" label="Title">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="invoice_number" label="Invoice #">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="cheque_number" label="Cheque #">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
          )}
        </FormField>
        <FormField control={form.control} name="month" label="Month">
          {({ value, onChange, onBlur, name, ref, id, invalid }) => (
            <Input id={id} ref={ref} name={name} placeholder="YYYY-MM" value={value} onChange={onChange} onBlur={onBlur} aria-invalid={invalid} />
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
        <Button variant="ghost" size="icon" asChild aria-label="Back to vouchers">
          <Link href="/vouchers"><ArrowLeft /></Link>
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
