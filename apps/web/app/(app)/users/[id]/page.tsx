'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { ArrowLeft, Save } from 'lucide-react';

import { apiFetch } from '@/lib/api';
import type { UserListItem, UserPatch } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { FormField } from '@/components/form-field';

const schema = z.object({
  name: z.string().min(1, 'Name is required').max(200),
  status_id: z.number().int(),
});

type FormValues = z.infer<typeof schema>;

const STATUSES = [
  { id: 10, label: 'Active' },
  { id: 40, label: 'Discarded' },
];

export default function EditUserPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const userId = Number(id);

  const { data: user, isPending, isError, error } = useQuery({
    queryKey: ['users', userId],
    queryFn: () => apiFetch<UserListItem>(`/users/${userId}`),
    enabled: Number.isInteger(userId),
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    values: user
      ? { name: user.name ?? '', status_id: user.status_id ?? 10 }
      : undefined,
  });

  const onSubmit = form.handleSubmit(async (values) => {
    try {
      const patch: UserPatch = { name: values.name, status_id: values.status_id };
      await apiFetch(`/users/${userId}`, { method: 'PATCH', body: patch });
      toast.success('User updated');
      await queryClient.invalidateQueries({ queryKey: ['users'] });
      router.push('/users');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Update failed');
    }
  });

  if (!Number.isInteger(userId)) {
    return <p className="text-sm text-destructive">Invalid user id.</p>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" asChild aria-label="Back to users">
          <Link href="/users">
            <ArrowLeft />
          </Link>
        </Button>
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Edit user</h1>
          <p className="text-sm text-muted-foreground">
            {user ? `${user.username ?? `#${user.id}`} — company ${user.company_id}` : 'Loading…'}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Details</CardTitle>
          <CardDescription>Changes are audited and version-checked</CardDescription>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-9 w-full" />
              <Skeleton className="h-9 w-full" />
            </div>
          ) : isError ? (
            <p className="text-sm text-destructive" role="alert">
              {error instanceof Error ? error.message : 'Failed to load user'}
            </p>
          ) : (
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <FormField control={form.control} name="name" label="Full name" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input
                    id={id}
                    ref={ref}
                    name={name}
                    value={value as string}
                    onChange={onChange}
                    onBlur={onBlur}
                    aria-invalid={invalid}
                  />
                )}
              </FormField>

              <FormField control={form.control} name="status_id" label="Status" required>
                {({ value, onChange }) => (
                  <Select value={String(value)} onValueChange={(v) => onChange(Number(v))}>
                    <SelectTrigger aria-label="Status">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {STATUSES.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>
                          {s.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>

              <div className="flex items-center gap-2 border-t pt-4">
                <Button type="submit" disabled={form.formState.isSubmitting}>
                  <Save /> {form.formState.isSubmitting ? 'Saving…' : 'Save changes'}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <Link href="/users">Cancel</Link>
                </Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
