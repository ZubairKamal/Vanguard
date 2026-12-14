'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { Printer } from 'lucide-react';

import { useLogin } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { FormField } from '@/components/form-field';

const schema = z.object({
  username: z.string().min(1, 'Username is required'),
  password: z.string().min(1, 'Password is required'),
  companyId: z.number().int().positive('Company id must be a positive number'),
  totpCode: z.string().optional(),
});

type FormValues = z.infer<typeof schema>;

export default function LoginPage() {
  const login = useLogin();
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { username: '', password: '', companyId: 1, totpCode: '' },
  });

  const onSubmit = form.handleSubmit((values) =>
    login.mutate({ ...values, totpCode: values.totpCode || undefined }),
  );

  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Printer className="h-5 w-5" aria-hidden />
          </div>
          <h1 className="text-xl font-semibold tracking-tight">Vanguard ERP</h1>
          <p className="text-sm text-muted-foreground">Sign in to your workspace</p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Login</CardTitle>
            <CardDescription>Use your company credentials</CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={onSubmit} className="space-y-4" noValidate>
              <FormField control={form.control} name="username" label="Username" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input
                    id={id}
                    ref={ref}
                    name={name}
                    value={value as string}
                    onChange={onChange}
                    onBlur={onBlur}
                    autoComplete="username"
                    autoFocus
                    aria-invalid={invalid}
                  />
                )}
              </FormField>

              <FormField control={form.control} name="password" label="Password" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input
                    id={id}
                    ref={ref}
                    name={name}
                    type="password"
                    value={value as string}
                    onChange={onChange}
                    onBlur={onBlur}
                    autoComplete="current-password"
                    aria-invalid={invalid}
                  />
                )}
              </FormField>

              <FormField control={form.control} name="companyId" label="Company ID" required>
                {({ value, onChange, onBlur, name, ref, id, invalid }) => (
                  <Input
                    id={id}
                    ref={ref}
                    name={name}
                    type="number"
                    min={1}
                    value={value as number}
                    onChange={(e) => onChange(e.target.value === '' ? Number.NaN : Number(e.target.value))}
                    onBlur={onBlur}
                    aria-invalid={invalid}
                  />
                )}
              </FormField>

              <FormField control={form.control} name="totpCode" label="Authenticator code (if 2FA enabled)">
                {({ value, onChange, onBlur, name, ref, id }) => (
                  <Input
                    id={id}
                    ref={ref}
                    name={name}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="000000"
                    value={(value as string) ?? ''}
                    onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    onBlur={onBlur}
                  />
                )}
              </FormField>

              {login.isError && (
                <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
                  {login.error.message}
                </p>
              )}

              <Button type="submit" className="w-full" disabled={login.isPending}>
                {login.isPending ? 'Signing in…' : 'Sign in'}
              </Button>
            </form>
          </CardContent>
        </Card>

        <p className="mt-4 text-center text-xs text-muted-foreground">
          Demo: admin / ChangeMe123! (company 1)
        </p>
      </div>
    </main>
  );
}
