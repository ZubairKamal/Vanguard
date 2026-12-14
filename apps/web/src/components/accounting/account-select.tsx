'use client';

import { useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import type { AccountItem, Paginated } from '@/lib/types';
import { Combobox, type ComboboxOption } from '@/components/ui/combobox';

/** Loads chart-of-accounts options once (shared React Query cache). */
export function useAccountOptions() {
  return useQuery({
    queryKey: ['accounts', 'options'],
    queryFn: () => apiFetch<Paginated<AccountItem>>('/accounts?pageSize=200'),
    staleTime: 60_000,
  });
}

interface AccountSelectProps {
  value: string;
  onChange: (value: string) => void;
  /** Field id for label association. */
  id?: string;
  /** Allow clearing the selection (submits null/''). */
  nullable?: boolean;
  disabled?: boolean;
}

/** Account picker fed by GET /accounts — searchable; submits the account id. */
export function AccountSelect({ value, onChange, id, nullable, disabled }: AccountSelectProps) {
  const { data, isPending } = useAccountOptions();
  const options: ComboboxOption[] = [
    ...(nullable ? [{ value: '', label: '— None —' }] : []),
    ...(data?.data ?? []).map((a) => ({
      value: String(a.id),
      label: `${a.id} — ${a.name ?? 'Unnamed'}`,
    })),
  ];
  return (
    <Combobox
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      placeholder={isPending ? 'Loading accounts…' : 'Search accounts…'}
      disabled={disabled || isPending}
      clearable={nullable}
    />
  );
}
