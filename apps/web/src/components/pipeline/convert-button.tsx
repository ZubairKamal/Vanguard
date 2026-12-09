'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ArrowRight } from 'lucide-react';

import { apiFetch, ApiError } from '@/lib/api';
import { Button } from '@/components/ui/button';

interface ConvertButtonProps {
  /** e.g. '/quotations/5/convert' */
  endpoint: string;
  label: string;
  /** query keys to invalidate after success */
  invalidate?: string[];
  disabled?: boolean;
  /** optional extra body (e.g. job card spec) */
  body?: Record<string, unknown>;
  onDone?: (data: unknown) => void;
}

/** One-click conversion button — posts with an idempotency key. */
export function ConvertButton({ endpoint, label, invalidate = [], disabled, body, onDone }: ConvertButtonProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const idemKey = useRef(crypto.randomUUID());
  const [busy, setBusy] = useState(false);

  const run = async () => {
    setBusy(true);
    try {
      const data = await apiFetch<unknown>(endpoint, {
        method: 'POST',
        body: { ...(body ?? {}), idempotency_key: idemKey.current },
      });
      toast.success(`${label} created`);
      for (const k of invalidate) await queryClient.invalidateQueries({ queryKey: [k] });
      onDone?.(data);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Button onClick={run} disabled={busy || disabled}>
      <ArrowRight /> {busy ? 'Working…' : label}
    </Button>
  );
}
