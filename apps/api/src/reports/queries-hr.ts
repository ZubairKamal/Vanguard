import { sql, type Kysely } from 'kysely';
import type { Database } from '@vanguard/db';
import type { ReportResult } from './reports.types';

const num = (v: unknown) => Number(v ?? 0);

function fmtFilters(parts: [string, string | undefined][]): string {
  const used = parts.filter(([, v]) => v);
  return used.length ? used.map(([k, v]) => `${k}: ${v}`).join('  |  ') : 'No filters';
}

const PUNCH_LABELS: Record<number, string> = {
  1: 'In',
  2: 'Out',
  3: 'Night',
  4: 'Break Out',
  5: 'Break In',
};

// Variant A — punch-level detail rows.
export async function employeeAttendance(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    employee_id: number;
    employee_name: string | null;
    department_name: string | null;
    attendance_date: Date;
    punch_type: number | null;
    punch_time: Date;
  }>`
    select e.id as employee_id, e.name as employee_name, d.name as department_name,
      a.attendance_date, a.punch_type, a.punch_time
    from attendance a
    join employees e on e.id = a.employee_id
    left join departments d on d.id = e.department_id
    where a.company_id = ${companyId}
      and (${f.employee_id ?? null}::int is null or a.employee_id = ${f.employee_id ?? null}::int)
      and (${f.department_id ?? null}::int is null or e.department_id = ${f.department_id ?? null}::int)
      and (${f.from ?? null}::date is null or a.attendance_date >= ${f.from ?? null}::date)
      and (${f.to ?? null}::date is null or a.attendance_date <= ${f.to ?? null}::date)
    order by a.attendance_date, e.id, a.punch_time`.execute(db);
  const rows = res.rows.map((r) => ({
    employee_id: r.employee_id,
    employee_name: r.employee_name,
    department_name: r.department_name,
    attendance_date: r.attendance_date,
    punch: PUNCH_LABELS[r.punch_type ?? 0] ?? r.punch_type,
    punch_time: r.punch_time,
  }));
  return {
    title: 'Employee Attendance — Punch Detail',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Employee', f.employee_id],
      ['Department', f.department_id],
    ]),
    columns: [
      { key: 'attendance_date', label: 'Date' },
      { key: 'employee_id', label: 'Emp', align: 'right' },
      { key: 'employee_name', label: 'Employee' },
      { key: 'department_name', label: 'Department' },
      { key: 'punch', label: 'Punch' },
      { key: 'punch_time', label: 'Time' },
    ],
    rows,
  };
}

// Variant B — per employee per day: first in / last out / worked hours.
export async function employeeAttendanceDaily(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    employee_id: number;
    employee_name: string | null;
    department_name: string | null;
    attendance_date: Date;
    first_in: Date | null;
    last_out: Date | null;
    punch_count: string;
    worked_minutes: number | null;
  }>`
    select e.id as employee_id, e.name as employee_name, d.name as department_name,
      a.attendance_date,
      min(a.punch_time) filter (where a.punch_type in (1, 3)) as first_in,
      max(a.punch_time) filter (where a.punch_type in (2, 3)) as last_out,
      count(*) as punch_count,
      extract(epoch from (max(a.punch_time) - min(a.punch_time))) / 60 as worked_minutes
    from attendance a
    join employees e on e.id = a.employee_id
    left join departments d on d.id = e.department_id
    where a.company_id = ${companyId}
      and (${f.employee_id ?? null}::int is null or a.employee_id = ${f.employee_id ?? null}::int)
      and (${f.department_id ?? null}::int is null or e.department_id = ${f.department_id ?? null}::int)
      and (${f.from ?? null}::date is null or a.attendance_date >= ${f.from ?? null}::date)
      and (${f.to ?? null}::date is null or a.attendance_date <= ${f.to ?? null}::date)
    group by e.id, e.name, d.name, a.attendance_date
    order by a.attendance_date, e.id`.execute(db);
  const rows = res.rows.map((r) => ({
    employee_id: r.employee_id,
    employee_name: r.employee_name,
    department_name: r.department_name,
    attendance_date: r.attendance_date,
    first_in: r.first_in,
    last_out: r.last_out,
    punch_count: num(r.punch_count),
    worked_hours: r.worked_minutes == null ? '' : (num(r.worked_minutes) / 60).toFixed(2),
  }));
  return {
    title: 'Employee Attendance — Daily Summary',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Employee', f.employee_id],
      ['Department', f.department_id],
    ]),
    columns: [
      { key: 'attendance_date', label: 'Date' },
      { key: 'employee_id', label: 'Emp', align: 'right' },
      { key: 'employee_name', label: 'Employee' },
      { key: 'department_name', label: 'Department' },
      { key: 'first_in', label: 'In' },
      { key: 'last_out', label: 'Out' },
      { key: 'punch_count', label: 'Punches', align: 'right' },
      { key: 'worked_hours', label: 'Hours', align: 'right' },
    ],
    rows,
  };
}

// Impressions grid — job cards summed per day or per month.
async function impressions(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
  grain: 'day' | 'month',
): Promise<ReportResult> {
  const bucket = grain === 'day' ? sql`jc.job_date::date` : sql`date_trunc('month', jc.job_date)::date`;
  const res = await sql<{
    bucket: Date;
    job_count: string;
    impressions: string;
    amount: string;
  }>`
    select ${bucket} as bucket,
      count(*) as job_count,
      coalesce(sum(jc.impressions), 0) as impressions,
      coalesce(sum(jc.total_amount), 0) as amount
    from job_cards jc
    where jc.company_id = ${companyId} and jc.status_id = 90
      and (${f.from ?? null}::date is null or jc.job_date >= ${f.from ?? null}::date)
      and (${f.to ?? null}::date is null or jc.job_date <= ${f.to ?? null}::date)
    group by 1 order by 1`.execute(db);
  const rows = res.rows.map((r) => ({
    period: r.bucket,
    job_count: num(r.job_count),
    impressions: num(r.impressions),
    amount: num(r.amount).toFixed(2),
  }));
  return {
    title: grain === 'day' ? 'Impressions — Daily' : 'Impressions — Monthly',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'period', label: grain === 'day' ? 'Date' : 'Month' },
      { key: 'job_count', label: 'Jobs', align: 'right' },
      { key: 'impressions', label: 'Impressions', align: 'right' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows,
    totals: {
      job_count: res.rows.reduce((s, r) => s + num(r.job_count), 0),
      impressions: res.rows.reduce((s, r) => s + num(r.impressions), 0),
      amount: num(res.rows.reduce((s, r) => s + num(r.amount), 0)).toFixed(2),
    },
  };
}

export const impressionDaily = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  impressions(db, companyId, f, 'day');
export const impressionMonthly = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  impressions(db, companyId, f, 'month');
