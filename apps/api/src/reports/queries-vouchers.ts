import { sql, type Kysely } from 'kysely';
import type { Database } from '@vanguard/db';
import type { ReportResult } from './reports.types';

const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => v.toFixed(2);

function fmtFilters(parts: [string, string | undefined][]): string {
  const used = parts.filter(([, v]) => v);
  return used.length ? used.map(([k, v]) => `${k}: ${v}`).join('  |  ') : 'No filters';
}

interface VoucherRow {
  voucher_date: Date | null;
  number: string | null;
  voucher_type: string | null;
  account_name: string | null;
  department_name: string | null;
  title: string | null;
  amount: string | null;
  status_id: number | null;
}

async function voucherRows(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
  typeIds: number[],
  byHead: boolean,
): Promise<{ rows: Record<string, unknown>[]; total: number }> {
  const res = byHead
    ? await sql<{
        account_id: number;
        account_name: string;
        voucher_count: string;
        total_amount: string;
      }>`
        select v.account_id, a.name as account_name,
          count(*) as voucher_count, coalesce(sum(v.amount), 0) as total_amount
        from vouchers v
        left join accounts a on a.id = v.account_id
        where v.company_id = ${companyId}
          and v.voucher_type_id = any(${typeIds})
          and (${f.from ?? null}::timestamptz is null or v.voucher_date >= ${f.from ?? null}::timestamptz)
          and (${f.to ?? null}::timestamptz is null or v.voucher_date < ${f.to ?? null}::timestamptz)
          and (${f.account_id ?? null}::int is null or v.account_id = ${f.account_id ?? null}::int)
          and (${f.department_id ?? null}::int is null or v.department_id = ${f.department_id ?? null}::int)
        group by v.account_id, a.name
        order by a.name`.execute(db)
    : await sql<VoucherRow>`
        select v.voucher_date, v.number, vt.acronym as voucher_type,
          a.name as account_name, d.name as department_name,
          v.title, v.amount, v.status_id
        from vouchers v
        left join voucher_types vt on vt.id = v.voucher_type_id and vt.company_id = v.company_id
        left join accounts a on a.id = v.account_id
        left join departments d on d.id = v.department_id
        where v.company_id = ${companyId}
          and v.voucher_type_id = any(${typeIds})
          and (${f.from ?? null}::timestamptz is null or v.voucher_date >= ${f.from ?? null}::timestamptz)
          and (${f.to ?? null}::timestamptz is null or v.voucher_date < ${f.to ?? null}::timestamptz)
          and (${f.account_id ?? null}::int is null or v.account_id = ${f.account_id ?? null}::int)
          and (${f.department_id ?? null}::int is null or v.department_id = ${f.department_id ?? null}::int)
        order by v.voucher_date, v.id`.execute(db);
  if (byHead) {
    const rr = (res as unknown as { rows: { account_id: number; account_name: string; voucher_count: string; total_amount: string }[] }).rows;
    return {
      rows: rr.map((r) => ({
        account_id: r.account_id,
        account_name: r.account_name,
        voucher_count: num(r.voucher_count),
        total_amount: money(num(r.total_amount)),
      })),
      total: rr.reduce((s, r) => s + num(r.total_amount), 0),
    };
  }
  const rr = (res as unknown as { rows: VoucherRow[] }).rows;
  return {
    rows: rr.map((r) => ({
      voucher_date: r.voucher_date,
      number: r.number,
      voucher_type: r.voucher_type,
      account_name: r.account_name,
      department_name: r.department_name,
      title: r.title,
      amount: money(num(r.amount)),
      status_id: r.status_id,
    })),
    total: rr.reduce((s, r) => s + num(r.amount), 0),
  };
}

function voucherReport(
  title: string,
  typeIds: number[],
  byHead: boolean,
): (db: Kysely<Database>, companyId: number, f: Record<string, string>) => Promise<ReportResult> {
  return async (db, companyId, f) => {
    const { rows, total } = await voucherRows(db, companyId, f, typeIds, byHead);
    return {
      title,
      subtitle: fmtFilters([
        ['From', f.from],
        ['To', f.to],
        ['Account', f.account_id],
        ['Department', f.department_id],
      ]),
      columns: byHead
        ? [
            { key: 'account_id', label: 'Acct', align: 'right' },
            { key: 'account_name', label: 'Account Head' },
            { key: 'voucher_count', label: 'Vouchers', align: 'right' },
            { key: 'total_amount', label: 'Total', align: 'right' },
          ]
        : [
            { key: 'voucher_date', label: 'Date' },
            { key: 'number', label: 'Number' },
            { key: 'voucher_type', label: 'Type' },
            { key: 'account_name', label: 'Account' },
            { key: 'department_name', label: 'Department' },
            { key: 'title', label: 'Title' },
            { key: 'amount', label: 'Amount', align: 'right' },
            { key: 'status_id', label: 'Status', align: 'right' },
          ],
      rows,
      totals: { total: money(total) },
    };
  };
}

export const transDetail = voucherReport('Transaction Register (TRANS)', [1, 2, 3, 4], false);
export const paymentReport = voucherReport('Payment Register', [1, 3], false);
export const receiptReport = voucherReport('Receipt Register', [2, 4], false);
export const cashPaymentByHead = voucherReport('Cash Payments by Account Head', [1], true);
export const bankPaymentByHead = voucherReport('Bank Payments by Account Head', [3], true);
export const cashReceiptByHead = voucherReport('Cash Receipts by Account Head', [2], true);
export const bankReceiptByHead = voucherReport('Bank Receipts by Account Head', [4], true);

// ---- special journals -------------------------------------------------------

export async function specialJournalReport(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    id: number;
    entry_date: Date | null;
    party: string | null;
    kind: string;
    amount: string | null;
    paid_amount: string | null;
    outstanding: string;
    due_date: Date | null;
    invoice_number: string | null;
    department_name: string | null;
    status_id: number | null;
  }>`
    select sj.id, sj.entry_date,
      coalesce(c.name, v.name) as party,
      case when sj.voucher_type_id = 11 then 'Payable' else 'Receivable' end as kind,
      sj.amount, sj.paid_amount, sj.amount - sj.paid_amount as outstanding,
      sj.due_date, sj.invoice_number, d.name as department_name, sj.status_id
    from special_journals sj
    left join customers c on c.id = sj.customer_id
    left join vendors v on v.id = sj.vendor_id
    left join departments d on d.id = sj.department_id
    where sj.company_id = ${companyId}
      and (${f.from ?? null}::timestamptz is null or sj.entry_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or sj.entry_date < ${f.to ?? null}::timestamptz)
      and (${f.kind ?? null}::text is null or
           (case when sj.voucher_type_id = 11 then 'Payable' else 'Receivable' end) = ${f.kind ?? null}::text)
      and (${f.vendor_id ?? null}::int is null or sj.vendor_id = ${f.vendor_id ?? null}::int
           or sj.customer_id = ${f.vendor_id ?? null}::int)
    order by sj.entry_date, sj.id`.execute(db);
  const rows = res.rows.map((r) => ({
    id: r.id,
    entry_date: r.entry_date,
    party: r.party,
    kind: r.kind,
    amount: money(num(r.amount)),
    paid_amount: money(num(r.paid_amount)),
    outstanding: money(num(r.outstanding)),
    due_date: r.due_date,
    invoice_number: r.invoice_number,
    department_name: r.department_name,
    status_id: r.status_id,
  }));
  return {
    title: 'Special Journal Report',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Kind', f.kind],
      ['Party', f.vendor_id],
    ]),
    columns: [
      { key: 'id', label: 'Id', align: 'right' },
      { key: 'entry_date', label: 'Date' },
      { key: 'party', label: 'Party' },
      { key: 'kind', label: 'Kind' },
      { key: 'amount', label: 'Amount', align: 'right' },
      { key: 'paid_amount', label: 'Paid', align: 'right' },
      { key: 'outstanding', label: 'Outstanding', align: 'right' },
      { key: 'due_date', label: 'Due' },
      { key: 'invoice_number', label: 'Invoice' },
      { key: 'department_name', label: 'Dept' },
      { key: 'status_id', label: 'Status', align: 'right' },
    ],
    rows,
    totals: {
      amount: money(res.rows.reduce((s, r) => s + num(r.amount), 0)),
      outstanding: money(res.rows.reduce((s, r) => s + num(r.outstanding), 0)),
    },
  };
}

async function sjGrouped(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
  groupExpr: ReturnType<typeof sql>,
  groupCol: string,
  title: string,
  joins: ReturnType<typeof sql>,
): Promise<ReportResult> {
  const res = await sql<Record<string, string | number | null>>`
    select ${groupExpr} as grp,
      count(*) as doc_count,
      coalesce(sum(sj.amount), 0) as total_amount,
      coalesce(sum(sj.amount - sj.paid_amount), 0) as outstanding
    from special_journals sj
    ${joins}
    where sj.company_id = ${companyId} and sj.status_id = 90
      and (${f.kind ?? null}::text is null or
           (case when sj.voucher_type_id = 11 then 'Payable' else 'Receivable' end) = ${f.kind ?? null}::text)
    group by 1 order by 1`.execute(db);
  const rows = res.rows.map((r) => ({
    [groupCol]: r.grp,
    doc_count: num(r.doc_count),
    total_amount: money(num(r.total_amount)),
    outstanding: money(num(r.outstanding)),
  }));
  return {
    title,
    subtitle: fmtFilters([['Kind', f.kind]]),
    columns: [
      { key: groupCol, label: groupCol === 'department' ? 'Department' : 'Vendor/Customer' },
      { key: 'doc_count', label: 'Documents', align: 'right' },
      { key: 'total_amount', label: 'Total', align: 'right' },
      { key: 'outstanding', label: 'Outstanding', align: 'right' },
    ],
    rows,
    totals: {
      total_amount: money(res.rows.reduce((s, r) => s + num(r.total_amount), 0)),
      outstanding: money(res.rows.reduce((s, r) => s + num(r.outstanding), 0)),
    },
  };
}

const SJ_PARTY_JOINS = sql`
    left join customers c on c.id = sj.customer_id
    left join vendors v on v.id = sj.vendor_id`;

export const liabilityByDepartment = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  sjGrouped(
    db,
    companyId,
    f,
    sql`coalesce(d.name, '—')`,
    'department',
    'Liabilities by Department',
    sql`left join departments d on d.id = sj.department_id`,
  );

export const liabilityByVendor = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  sjGrouped(
    db,
    companyId,
    f,
    sql`coalesce(v.name, c.name, '—')`,
    'vendor',
    'Liabilities by Vendor',
    SJ_PARTY_JOINS,
  );

export async function liabilityPaidReport(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    payment_date: Date;
    sj_id: number;
    party: string | null;
    amount: string;
    payment_account: string | null;
    description: string | null;
  }>`
    select p.payment_date, p.special_journal_id as sj_id,
      coalesce(c.name, v.name) as party, p.amount,
      a.name as payment_account, p.description
    from special_journal_payments p
    join special_journals sj on sj.id = p.special_journal_id
    left join customers c on c.id = sj.customer_id
    left join vendors v on v.id = sj.vendor_id
    left join accounts a on a.id = p.payment_account_id
    where p.company_id = ${companyId} and p.status_id = 90
      and (${f.from ?? null}::timestamptz is null or p.payment_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or p.payment_date < ${f.to ?? null}::timestamptz)
    order by p.payment_date, p.id`.execute(db);
  const rows = res.rows.map((r) => ({
    payment_date: r.payment_date,
    sj_id: r.sj_id,
    party: r.party,
    amount: money(num(r.amount)),
    payment_account: r.payment_account,
    description: r.description,
  }));
  return {
    title: 'Liability Payments',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'payment_date', label: 'Date' },
      { key: 'sj_id', label: 'SJ Id', align: 'right' },
      { key: 'party', label: 'Party' },
      { key: 'amount', label: 'Amount', align: 'right' },
      { key: 'payment_account', label: 'Paid From' },
      { key: 'description', label: 'Description' },
    ],
    rows,
    totals: { amount: money(res.rows.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

// ---- temporary vouchers -----------------------------------------------------

async function tempVoucherReport(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
  mode: 'by-head' | 'cleared',
): Promise<ReportResult> {
  const where = sql`
    where tv.company_id = ${companyId}
      and (${mode === 'cleared' ? sql`tv.status_id = 60` : sql`tv.status_id <> 60`})
      and (${f.from ?? null}::timestamptz is null or tv.voucher_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or tv.voucher_date < ${f.to ?? null}::timestamptz)
      and (${f.department_id ?? null}::int is null or tv.department_id = ${f.department_id ?? null}::int)`;
  const res =
    mode === 'by-head'
      ? await sql<{
          account_id: number;
          account_name: string;
          voucher_count: string;
          total_amount: string;
          outstanding: string;
        }>`
          select tv.account_id, a.name as account_name,
            count(*) as voucher_count,
            coalesce(sum(tv.amount), 0) as total_amount,
            coalesce(sum(tv.amount - tv.paid_amount), 0) as outstanding
          from temp_vouchers tv
          left join accounts a on a.id = tv.account_id
          ${where}
          group by tv.account_id, a.name order by a.name`.execute(db)
      : await sql<{
          id: number;
          number: string | null;
          voucher_date: Date | null;
          account_name: string | null;
          department_name: string | null;
          title: string | null;
          amount: string | null;
          paid_amount: string | null;
          paid_date: Date | null;
        }>`
          select tv.id, tv.number, tv.voucher_date, a.name as account_name,
            d.name as department_name, tv.title, tv.amount, tv.paid_amount, tv.paid_date
          from temp_vouchers tv
          left join accounts a on a.id = tv.account_id
          left join departments d on d.id = tv.department_id
          ${where}
          order by tv.voucher_date, tv.id`.execute(db);
  if (mode === 'by-head') {
    const rr = res.rows as unknown as {
      account_id: number;
      account_name: string;
      voucher_count: string;
      total_amount: string;
      outstanding: string;
    }[];
    return {
      title: 'Temporary Vouchers by Account Head',
      subtitle: fmtFilters([
        ['From', f.from],
        ['To', f.to],
        ['Department', f.department_id],
      ]),
      columns: [
        { key: 'account_id', label: 'Acct', align: 'right' },
        { key: 'account_name', label: 'Account Head' },
        { key: 'voucher_count', label: 'Vouchers', align: 'right' },
        { key: 'total_amount', label: 'Total', align: 'right' },
        { key: 'outstanding', label: 'Outstanding', align: 'right' },
      ],
      rows: rr.map((r) => ({
        account_id: r.account_id,
        account_name: r.account_name,
        voucher_count: num(r.voucher_count),
        total_amount: money(num(r.total_amount)),
        outstanding: money(num(r.outstanding)),
      })),
      totals: {
        total_amount: money(rr.reduce((s, r) => s + num(r.total_amount), 0)),
        outstanding: money(rr.reduce((s, r) => s + num(r.outstanding), 0)),
      },
    };
  }
  const rr = res.rows as unknown as {
    id: number;
    number: string | null;
    voucher_date: Date | null;
    account_name: string | null;
    department_name: string | null;
    title: string | null;
    amount: string | null;
    paid_amount: string | null;
    paid_date: Date | null;
  }[];
  return {
    title: 'Temporary Vouchers Cleared',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Department', f.department_id],
    ]),
    columns: [
      { key: 'id', label: 'Id', align: 'right' },
      { key: 'number', label: 'Number' },
      { key: 'voucher_date', label: 'Date' },
      { key: 'account_name', label: 'Account' },
      { key: 'department_name', label: 'Department' },
      { key: 'title', label: 'Title' },
      { key: 'amount', label: 'Amount', align: 'right' },
      { key: 'paid_amount', label: 'Paid', align: 'right' },
      { key: 'paid_date', label: 'Paid On' },
    ],
    rows: rr.map((r) => ({
      id: r.id,
      number: r.number,
      voucher_date: r.voucher_date,
      account_name: r.account_name,
      department_name: r.department_name,
      title: r.title,
      amount: money(num(r.amount)),
      paid_amount: money(num(r.paid_amount)),
      paid_date: r.paid_date,
    })),
    totals: { amount: money(rr.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

export const temporaryByHead = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  tempVoucherReport(db, companyId, f, 'by-head');
export const temporaryCleared = (db: Kysely<Database>, companyId: number, f: Record<string, string>) =>
  tempVoucherReport(db, companyId, f, 'cleared');
