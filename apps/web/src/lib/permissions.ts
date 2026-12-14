'use client';

import { useQuery } from '@tanstack/react-query';
import { apiFetch } from './api';

export type PermAction = 'VIEW' | 'ADD' | 'EDIT' | 'DELETE' | 'PRINT' | 'APPROVE';

export interface PermObject {
  id: number;
  name: string;
  url: string | null;
  icon: string | null;
  moduleId: number;
  moduleName: string;
  parentId: number | null;
  sortOrder: number;
  codes: string[];
}

export interface PermModule {
  id: number;
  name: string;
  codes: string[];
}

export interface PermissionSummary {
  objects: PermObject[];
  modules: PermModule[];
}

/** Fetches the logged-in user's effective permission summary (menu + action codes). */
export function usePermissions() {
  return useQuery({
    queryKey: ['permissions', 'me'],
    queryFn: () => apiFetch<PermissionSummary>('/auth/me/permissions'),
    staleTime: 60_000,
  });
}

/**
 * Route/object key -> permission check. Keys match object `url` or `name`
 * (case-insensitive, non-alphanumerics stripped), e.g. 'users', 'roles',
 * 'audit-logs'/'auditlogs', 'job-cards'.
 */
export function normalizeKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function canDo(
  summary: PermissionSummary | undefined,
  objectKey: string,
  action: PermAction,
): boolean {
  if (!summary) return false; // fail closed while loading
  const key = normalizeKey(objectKey);
  const obj = summary.objects.find(
    (o) => normalizeKey(o.url ?? '') === key || normalizeKey(o.name) === key,
  );
  return obj?.codes.includes(action) ?? false;
}

/** React hook variant: canDo(summary, key, action). */
export function useCan(objectKey: string, action: PermAction): boolean {
  const { data } = usePermissions();
  return canDo(data, objectKey, action);
}
