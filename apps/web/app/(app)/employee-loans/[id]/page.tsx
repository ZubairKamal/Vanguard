'use client';

import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';

import { apiFetch } from '@/lib/api';
import type { EmployeeLoanItem } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  {
    name: 'employee_id',
    label: 'Employee',
    type: 'select',
    numeric: true,
    required: true,
    createOnly: true,
    optionsEndpoint: '/employees?pageSize=500',
  },
  { name: 'principal', label: 'Principal', type: 'decimal', required: true, createOnly: true },
  { name: 'installment_amount', label: 'Installment amount', type: 'decimal', required: true },
  { name: 'total_installments', label: 'Total installments', type: 'number', required: true, createOnly: true },
  { name: 'loan_date', label: 'Loan date', type: 'text', required: true, placeholder: 'YYYY-MM-DD', createOnly: true },
  { name: 'description', label: 'Description', type: 'text' },
  {
    name: 'status_id',
    label: 'Status',
    type: 'select',
    editOnly: true,
    numeric: true,
    options: [
      { value: '10', label: 'Active' },
      { value: '40', label: 'Discarded' },
    ],
  },
];

function InstallmentCard({ loanId }: { loanId?: number }) {
  const qc = useQueryClient();
  const { data: loan } = useQuery({
    queryKey: ['employee-loans', 'detail', loanId],
    queryFn: () => apiFetch<EmployeeLoanItem>(`/employee-loans/${loanId}`),
    enabled: loanId !== undefined,
  });
  const pay = useMutation({
    mutationFn: () => apiFetch(`/employee-loans/${loanId}/installments`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Installment recorded');
      qc.invalidateQueries({ queryKey: ['employee-loans'] });
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : 'Failed'),
  });
  if (!loan) return null;
  const settled = Number(loan.remaining) <= 0;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Installments</CardTitle>
        <CardDescription>
          {loan.paid_installments} of {loan.total_installments} paid — remaining {loan.remaining}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button
          variant="outline"
          size="sm"
          disabled={settled || pay.isPending}
          onClick={() => pay.mutate()}
        >
          {settled ? 'Loan settled' : 'Record installment'}
        </Button>
      </CardContent>
    </Card>
  );
}

export default function EmployeeLoanFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid loan id.</p>;
  }

  return (
    <div className="space-y-4">
      <MasterForm
        mode={isNew ? 'create' : 'edit'}
        entityLabel="employee loan"
        basePath="/employee-loans"
        endpoint="/employee-loans"
        queryKey="employee-loans"
        fields={FIELDS}
        recordId={recordId}
      />
      {!isNew && <InstallmentCard loanId={recordId} />}
    </div>
  );
}
