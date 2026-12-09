'use client';

import { useParams } from 'next/navigation';

import { MasterForm, type MasterField } from '@/components/master/master-form';

const FIELDS: MasterField[] = [
  { name: 'acronym', label: 'Code', type: 'text', placeholder: 'e.g. EMP001' },
  { name: 'title', label: 'Title', type: 'text', placeholder: 'Mr, Ms, Dr…' },
  { name: 'name', label: 'Name', type: 'text', required: true },
  { name: 'father_name', label: 'Father name', type: 'text' },
  {
    name: 'department_id',
    label: 'Department',
    type: 'select',
    numeric: true,
    nullable: true,
    optionsEndpoint: '/departments?pageSize=500',
  },
  {
    name: 'employee_type_id',
    label: 'Employee type',
    type: 'select',
    numeric: true,
    nullable: true,
    optionsEndpoint: '/employees/types',
  },
  { name: 'designation_id', label: 'Designation id', type: 'number', omitEmpty: true },
  { name: 'ojds', label: 'OJDS', type: 'text', hint: 'Job description code' },
  { name: 'monthly_salary', label: 'Monthly salary', type: 'decimal', required: true },
  {
    name: 'overtime_factor',
    label: 'Overtime factor',
    type: 'decimal',
    hint: 'Legacy payroll hardcodes 1.5 — informational only',
  },
  { name: 'allowance', label: 'Monthly allowance', type: 'number' },
  { name: 'weekly_hours', label: 'Weekly hours', type: 'number', hint: 'Default 9' },
  { name: 'default_shift_in', label: 'Default shift in', type: 'text', placeholder: 'HH:MM' },
  { name: 'default_shift_out', label: 'Default shift out', type: 'text', placeholder: 'HH:MM' },
  { name: 'join_date', label: 'Join date', type: 'text', placeholder: 'YYYY-MM-DD' },
  { name: 'resign_date', label: 'Resign date', type: 'text', placeholder: 'YYYY-MM-DD' },
  { name: 'nic_number', label: 'NIC number', type: 'text' },
  { name: 'contact', label: 'Contact', type: 'text' },
  { name: 'address', label: 'Address', type: 'textarea' },
  { name: 'qualification', label: 'Qualification', type: 'text' },
  { name: 'annual_leave_balance', label: 'Annual leave', type: 'number' },
  { name: 'casual_leave_balance', label: 'Casual leave', type: 'number' },
  { name: 'sick_leave_balance', label: 'Sick leave', type: 'number' },
  { name: 'total_leave_balance', label: 'Total leave', type: 'number' },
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

export default function EmployeeFormPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const recordId = isNew ? undefined : Number(id);

  if (!isNew && !Number.isInteger(recordId)) {
    return <p className="text-sm text-destructive">Invalid employee id.</p>;
  }

  return (
    <MasterForm
      mode={isNew ? 'create' : 'edit'}
      entityLabel="employee"
      basePath="/employees"
      endpoint="/employees"
      queryKey="employees"
      fields={FIELDS}
      recordId={recordId}
    />
  );
}
