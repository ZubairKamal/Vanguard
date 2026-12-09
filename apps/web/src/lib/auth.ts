'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AuthUser } from '@vanguard/shared';
import { useRouter } from 'next/navigation';

import { apiFetch, ApiError } from './api';
import type { LoginInput, LoginResponse } from './types';

export const ME_KEY = ['auth', 'me'] as const;

export function useMe() {
  return useQuery<{ user: AuthUser }>({
    queryKey: ME_KEY,
    queryFn: () => apiFetch('/auth/me'),
    staleTime: 60_000,
    retry: false,
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: (input: LoginInput) => apiFetch<LoginResponse>('/auth/login', { method: 'POST', body: input }),
    onSuccess: (data) => {
      queryClient.setQueryData(ME_KEY, { user: data.user });
      router.push('/dashboard');
      router.refresh();
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => apiFetch('/auth/logout', { method: 'POST', body: {} }),
    onSettled: () => {
      queryClient.clear();
      router.push('/login');
      router.refresh();
    },
  });
}

export function isUnauthorized(error: unknown): boolean {
  return error instanceof ApiError && error.status === 401;
}
