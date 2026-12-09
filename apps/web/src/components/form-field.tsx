'use client';

import * as React from 'react';
import {
  Controller,
  FormProvider,
  type Control,
  type ControllerRenderProps,
  type FieldPath,
  type FieldValues,
} from 'react-hook-form';

import { cn } from '@/lib/utils';
import { Label } from '@/components/ui/label';

export type FieldRenderProps<T extends FieldValues> = ControllerRenderProps<
  T,
  FieldPath<T>
> & {
  id: string;
  invalid: boolean;
  error?: string;
};

interface FormFieldProps<T extends FieldValues> {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  hint?: string;
  required?: boolean;
  className?: string;
  children: (field: FieldRenderProps<T>) => React.ReactNode;
}

/** RHF + label + error wrapper around any input rendered via children fn. */
export function FormField<T extends FieldValues>({
  control,
  name,
  label,
  hint,
  required,
  className,
  children,
}: FormFieldProps<T>) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field, fieldState }) => {
        const error = fieldState.error?.message;
        return (
          <div className={cn('space-y-1.5', className)}>
            <Label htmlFor={name}>
              {label}
              {required && <span className="ml-0.5 text-destructive">*</span>}
            </Label>
            {children({ ...field, id: name, invalid: !!error, error })}
            {error ? (
              <p className="text-xs text-destructive" role="alert">
                {error}
              </p>
            ) : hint ? (
              <p className="text-xs text-muted-foreground">{hint}</p>
            ) : null}
          </div>
        );
      }}
    />
  );
}

/** Convenience: RHF context form provider passthrough. */
export function Form({ children, ...props }: React.ComponentProps<typeof FormProvider>) {
  return <FormProvider {...props}>{children}</FormProvider>;
}
