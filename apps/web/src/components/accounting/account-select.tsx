'use client';

import { useQuery } from '@tanstack/react-query';

import { apiFetch } from '@/lib/api';
import type { AccountItem, Paginated } from '@/lib/types';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const NONE = '__none';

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
  /** Allow clearing the selection (submits null). */
  nullable?: boolean;
  disabled?: boolean;
}

/** Account picker fed by GET /accounts — submits the account id as a string. */
export function AccountSelect({ value, onChange, id, nullable, disabled }: AccountSelectProps) {
  const { data, isPending } = useAccountOptions();
  return (
    <Select value={value || NONE} onValueChange={(v) => onChange(v === NONE ? '' : v)} disabled={disabled || isPending}>
      <SelectTrigger id={id}>
        <SelectValue placeholder={isPending ? 'Loading accounts…' : 'Select account'} />
      </SelectTrigger>
      <SelectContent>
        {nullable && <SelectItem value={NONE}>— None —</SelectItem>}
        {(data?.data ?? []).map((a) => (
          <SelectItem key={a.id} value={String(a.id)}>
            {a.id} — {a.name ?? 'Unnamed'}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
