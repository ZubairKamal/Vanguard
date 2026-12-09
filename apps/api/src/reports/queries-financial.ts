import { sql, type Kysely } from 'kysely';
import type { Database } from '@vanguard/db';
import type { ReportResult } from './reports.types';

const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => v.toFixed(2);

// COA classification (seeded chart): assets are debit-nature ids < 400,
// revenue credit-nature 300-399, expenses debit-nature 400-599 except the
// prepaid/clearing pair 563/564, liabilities/equity the remaining credit ids.
const ASSET_IDS = sql`a.is_debit_nature and a.id < 400`;
const REVENUE_IDS = sql`not a.is_debit_nature and a.id >= 300 and a.id < 400`;
const EXPENSE_IDS = sql`a.is_debit_nature and a.id >= 400 and a.id < 600 and a.id not in (563, 564)`;

interface TbRow {
  account_id: number;
  account_name: string;
  parent_type: number;
  debit: string;
  credit: string;
  net: string;
}

async function trialBalanceRows(
  db: Kysely<Database>,
  companyId: number,
  from: string | null,
  to: string | null,
): Promise<TbRow[]> {
  const res = await sql<TbRow>`
    select * from trial_balance(${companyId}, ${from}::timestamptz, ${to}::timestamptz)`.execute(db);
  return res.rows;
}

function fmtFilters(parts: [string, string | undefined][]): string {
  const used = parts.filter(([, v]) => v);
  return used.length ? used.map(([k, v]) => `${k}: ${v}`).join('  |  ') : 'No filters';
}

export async function balanceSheet(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const asOf = f.as_of ?? null;
  // Balances are derived from posted legs up to the as-of date (account_balances
  // is cumulative and cannot answer an as-of query).
  const res = await sql<{
    section: string;
    account_id: number;
    account_name: string;
    balance: string;
  }>`
    select case when ${ASSET_IDS} then 'Assets'
                when ${REVENUE_IDS} then 'Income (current period)'
                when ${EXPENSE_IDS} then 'Expenses (current period)'
                else 'Liabilities & Equity' end as section,
           a.id as account_id, a.name as account_name,
           coalesce(sum(case when je.voucher_type_id = 11 then je.amount
                             when je.voucher_type_id = 12 then -je.amount else 0 end), 0) as balance
    from accounts a
    left join journal_entries je
      on je.account_id = a.id and je.company_id = a.company_id and je.status_id = 90
     and (${asOf}::timestamptz is null or je.entry_date < ${asOf}::timestamptz)
    where a.company_id = ${companyId} and a.status_id = 10
    group by section, a.id, a.name
    order by section, a.id`.execute(db);
  const sections: Record<string, { account_id: number; account_name: string; balance: string }[]> = {};
  for (const r of res.rows) (sections[r.section] ??= []).push(r);
  const rows: Record<string, unknown>[] = [];
  let totalAssets = 0;
  let totalLE = 0;
  let plNet = 0;
  for (const [section, accounts] of Object.entries(sections)) {
    rows.push({ section, account_name: `— ${section} —`, balance: '' });
    let st = 0;
    for (const a of accounts) {
      const b = num(a.balance);
      st += b;
      rows.push({ section: '', account_name: a.account_name, balance: money(b) });
    }
    rows.push({ section: '', account_name: `Total ${section}`, balance: money(st) });
    if (section === 'Assets') totalAssets = st;
    if (section === 'Liabilities & Equity') totalLE = st;
    if (section === 'Income (current period)') plNet += st;
    if (section === 'Expenses (current period)') plNet -= st;
  }
  // Fold current-period P&L into equity so the sheet balances.
  totalLE += plNet;
  rows.push({ section: '', account_name: 'Current period earnings', balance: money(plNet) });
  rows.push({ section: '', account_name: 'Total Liabilities & Equity (incl. earnings)', balance: money(totalLE) });
  return {
    title: 'Balance Sheet',
    subtitle: fmtFilters([['As of', f.as_of]]),
    columns: [
      { key: 'section', label: 'Section' },
      { key: 'account_name', label: 'Account' },
      { key: 'balance', label: 'Balance', align: 'right' },
    ],
    rows,
    totals: { assets: money(totalAssets), liabilities_equity: money(totalLE) },
  };
}

export async function trialBalance(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const rows = await trialBalanceRows(db, companyId, f.from ?? null, f.to ?? null);
  return {
    title: 'Trial Balance',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'account_id', label: 'Acct', align: 'right' },
      { key: 'account_name', label: 'Account' },
      { key: 'debit', label: 'Debit', align: 'right' },
      { key: 'credit', label: 'Credit', align: 'right' },
      { key: 'net', label: 'Net', align: 'right' },
    ],
    rows: rows.map((r) => ({
      account_id: r.account_id,
      account_name: r.account_name,
      debit: money(num(r.debit)),
      credit: money(num(r.credit)),
      net: money(num(r.net)),
    })),
    totals: {
      debit: money(rows.reduce((s, r) => s + num(r.debit), 0)),
      credit: money(rows.reduce((s, r) => s + num(r.credit), 0)),
    },
  };
}

export async function postClosingTrialBalance(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const tb = await trialBalanceRows(db, companyId, f.from ?? null, f.to ?? null);
  // Classify each account; P&L accounts collapse into one earnings row.
  const classified = await sql<{ id: number; is_debit_nature: boolean }>`
    select id, is_debit_nature from accounts where company_id = ${companyId}`.execute(db);
  const debitNature = new Map(classified.rows.map((r) => [r.id, r.is_debit_nature]));
  const rows: Record<string, unknown>[] = [];
  let plNet = 0;
  let td = 0;
  let tc = 0;
  for (const r of tb) {
    const d = num(r.debit);
    const c = num(r.credit);
    td += d;
    tc += c;
    const isPl =
      (debitNature.get(r.account_id) === false && r.account_id >= 300 && r.account_id < 400) ||
      (debitNature.get(r.account_id) === true && r.account_id >= 400 && r.account_id < 600 && ![563, 564].includes(r.account_id));
    if (isPl) {
      plNet += d - c;
      continue;
    }
    rows.push({
      account_id: r.account_id,
      account_name: r.account_name,
      debit: money(d),
      credit: money(c),
      net: money(num(r.net)),
    });
  }
  // Post-closing: P&L net moves to retained earnings (credit if income).
  rows.push({
    account_id: '',
    account_name: 'Current period earnings (closed to Retained Earnings)',
    debit: money(Math.max(-plNet, 0)),
    credit: money(Math.max(plNet, 0)),
    net: money(plNet),
  });
  const fd = td + Math.max(-plNet, 0);
  const fc = tc + Math.max(plNet, 0);
  return {
    title: 'Post-Closing Trial Balance',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'account_id', label: 'Acct', align: 'right' },
      { key: 'account_name', label: 'Account' },
      { key: 'debit', label: 'Debit', align: 'right' },
      { key: 'credit', label: 'Credit', align: 'right' },
      { key: 'net', label: 'Net', align: 'right' },
    ],
    rows,
    totals: { debit: money(fd), credit: money(fc) },
  };
}

async function plRows(
  db: Kysely<Database>,
  companyId: number,
  from: string | null,
  to: string | null,
  kind: 'revenue' | 'expense',
): Promise<{ account_id: number; account_name: string; amount: number }[]> {
  const cond = kind === 'revenue' ? REVENUE_IDS : EXPENSE_IDS;
  const res = await sql<{ account_id: number; account_name: string; amount: string }>`
    select je.account_id, a.name as account_name,
      coalesce(sum(case when je.voucher_type_id = 11 then je.amount else -je.amount end), 0) as amount
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = ${companyId} and je.status_id = 90
      and ${cond}
      and (${from}::timestamptz is null or je.entry_date >= ${from}::timestamptz)
      and (${to}::timestamptz is null or je.entry_date < ${to}::timestamptz)
    group by je.account_id, a.name
    order by a.name`.execute(db);
  return res.rows.map((r) => ({
    account_id: r.account_id,
    account_name: r.account_name,
    amount: kind === 'revenue' ? -num(r.amount) : num(r.amount),
  }));
}

export async function incomeStatement(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const from = f.from ?? null;
  const to = f.to ?? null;
  const revenue = await plRows(db, companyId, from, to, 'revenue');
  const expense = await plRows(db, companyId, from, to, 'expense');
  const rows: Record<string, unknown>[] = [];
  let totalRev = 0;
  let totalExp = 0;
  rows.push({ section: 'Revenue', account_name: '— Revenue —', amount: '' });
  for (const r of revenue) {
    totalRev += r.amount;
    rows.push({ section: '', account_name: r.account_name, amount: money(r.amount) });
  }
  rows.push({ section: '', account_name: 'Total Revenue', amount: money(totalRev) });
  rows.push({ section: 'Expenses', account_name: '— Expenses —', amount: '' });
  for (const r of expense) {
    totalExp += r.amount;
    rows.push({ section: '', account_name: r.account_name, amount: money(r.amount) });
  }
  rows.push({ section: '', account_name: 'Total Expenses', amount: money(totalExp) });
  rows.push({ section: '', account_name: 'Net Income', amount: money(totalRev - totalExp) });
  return {
    title: 'Income Statement',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'section', label: 'Section' },
      { key: 'account_name', label: 'Account' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows,
    totals: { revenue: money(totalRev), expenses: money(totalExp), net: money(totalRev - totalExp) },
  };
}

export async function incomeStatementMonthwise(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const year = f.year ?? String(new Date().getFullYear());
  const res = await sql<{
    month: string;
    revenue: string;
    expense: string;
    net: string;
  }>`
    select to_char(je.entry_date, 'YYYY-MM') as month,
      coalesce(sum(case when ${REVENUE_IDS} then -je.amount else 0 end), 0) as revenue,
      coalesce(sum(case when ${EXPENSE_IDS} then je.amount else 0 end), 0) as expense,
      coalesce(sum(case when ${REVENUE_IDS} then -je.amount
                        when ${EXPENSE_IDS} then -je.amount else 0 end), 0) as net
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = ${companyId} and je.status_id = 90
      and (${REVENUE_IDS} or ${EXPENSE_IDS})
      and to_char(je.entry_date, 'YYYY') = ${year}
    group by 1 order by 1`.execute(db);
  const rows = res.rows.map((r) => ({
    month: r.month,
    revenue: money(num(r.revenue)),
    expense: money(num(r.expense)),
    net: money(num(r.net)),
  }));
  return {
    title: 'Income Statement — Month-wise',
    subtitle: `Year: ${year}`,
    columns: [
      { key: 'month', label: 'Month' },
      { key: 'revenue', label: 'Revenue', align: 'right' },
      { key: 'expense', label: 'Expenses', align: 'right' },
      { key: 'net', label: 'Net', align: 'right' },
    ],
    rows,
    totals: {
      revenue: money(res.rows.reduce((s, r) => s + num(r.revenue), 0)),
      expense: money(res.rows.reduce((s, r) => s + num(r.expense), 0)),
      net: money(res.rows.reduce((s, r) => s + num(r.net), 0)),
    },
  };
}

export async function generalLedger(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    entry_date: Date;
    pair_number: string;
    direction: string;
    amount: string;
    title: string | null;
    description: string | null;
    running_balance: string;
  }>`
    select * from account_ledger(${companyId}, ${Number(f.account_id)},
      ${f.from ?? null}::timestamptz, ${f.to ?? null}::timestamptz)`.execute(db);
  const acct = await sql<{ name: string }>`
    select name from accounts where id = ${Number(f.account_id)} and company_id = ${companyId}`.execute(db);
  return {
    title: `General Ledger — ${acct.rows[0]?.name ?? `Account ${f.account_id}`}`,
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'entry_date', label: 'Date' },
      { key: 'pair_number', label: 'Ref' },
      { key: 'direction', label: 'Dr/Cr' },
      { key: 'amount', label: 'Amount', align: 'right' },
      { key: 'title', label: 'Title' },
      { key: 'description', label: 'Description' },
      { key: 'running_balance', label: 'Balance', align: 'right' },
    ],
    rows: res.rows.map((r) => ({
      entry_date: r.entry_date,
      pair_number: r.pair_number,
      direction: r.direction,
      amount: money(num(r.amount)),
      title: r.title,
      description: r.description,
      running_balance: money(num(r.running_balance)),
    })),
    totals: {
      running_balance: money(num(res.rows.at(-1)?.running_balance ?? 0)),
    },
  };
}

export async function gjrnlDetail(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    entry_date: Date;
    pair_number: string;
    account_name: string;
    direction: string;
    amount: string;
    title: string | null;
    reference_type: string | null;
    reference_id: number | null;
    status_id: number;
  }>`
    select je.entry_date, je.pair_number, a.name as account_name,
      case when je.voucher_type_id = 11 then 'Dr' else 'Cr' end as direction,
      je.amount, je.title, je.reference_type, je.reference_id, je.status_id
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = ${companyId}
      and (${f.from ?? null}::timestamptz is null or je.entry_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or je.entry_date < ${f.to ?? null}::timestamptz)
      and (${f.account_id ?? null}::int is null or je.account_id = ${f.account_id ?? null}::int)
      and (${f.status_id ?? null}::int is null or je.status_id = ${f.status_id ?? null}::int)
    order by je.entry_date, je.pair_number, je.id`.execute(db);
  return {
    title: 'Journal Entries Detail (GJRNL)',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Account', f.account_id],
      ['Status', f.status_id],
    ]),
    columns: [
      { key: 'entry_date', label: 'Date' },
      { key: 'pair_number', label: 'Ref' },
      { key: 'account_name', label: 'Account' },
      { key: 'direction', label: 'Dr/Cr' },
      { key: 'amount', label: 'Amount', align: 'right' },
      { key: 'title', label: 'Title' },
      { key: 'reference_type', label: 'Ref Type' },
      { key: 'reference_id', label: 'Ref Id', align: 'right' },
      { key: 'status_id', label: 'Status', align: 'right' },
    ],
    rows: res.rows.map((r) => ({
      entry_date: r.entry_date,
      pair_number: r.pair_number,
      account_name: r.account_name,
      direction: r.direction,
      amount: money(num(r.amount)),
      title: r.title,
      reference_type: r.reference_type,
      reference_id: r.reference_id,
      status_id: r.status_id,
    })),
    totals: { amount: money(res.rows.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

export async function expenseReport(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{ account_id: number; account_name: string; amount: string }>`
    select je.account_id, a.name as account_name,
      coalesce(sum(je.amount), 0) as amount
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = ${companyId} and je.status_id = 90
      and je.voucher_type_id = 11 and ${EXPENSE_IDS}
      and (${f.from ?? null}::timestamptz is null or je.entry_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or je.entry_date < ${f.to ?? null}::timestamptz)
      and (${f.department_id ?? null}::int is null or je.department_id = ${f.department_id ?? null}::int)
    group by je.account_id, a.name order by a.name`.execute(db);
  const rows = res.rows.map((r) => ({
    account_id: r.account_id,
    account_name: r.account_name,
    amount: money(num(r.amount)),
  }));
  return {
    title: 'Expense Report',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
      ['Department', f.department_id],
    ]),
    columns: [
      { key: 'account_id', label: 'Acct', align: 'right' },
      { key: 'account_name', label: 'Expense Account' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows,
    totals: { amount: money(res.rows.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

export async function revenueReport(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{ account_id: number; account_name: string; amount: string }>`
    select je.account_id, a.name as account_name,
      coalesce(sum(je.amount), 0) as amount
    from journal_entries je
    join accounts a on a.id = je.account_id
    where je.company_id = ${companyId} and je.status_id = 90
      and je.voucher_type_id = 12 and ${REVENUE_IDS}
      and (${f.from ?? null}::timestamptz is null or je.entry_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or je.entry_date < ${f.to ?? null}::timestamptz)
    group by je.account_id, a.name order by a.name`.execute(db);
  const rows = res.rows.map((r) => ({
    account_id: r.account_id,
    account_name: r.account_name,
    amount: money(num(r.amount)),
  }));
  return {
    title: 'Revenue Report',
    subtitle: fmtFilters([
      ['From', f.from],
      ['To', f.to],
    ]),
    columns: [
      { key: 'account_id', label: 'Acct', align: 'right' },
      { key: 'account_name', label: 'Revenue Account' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows,
    totals: { amount: money(res.rows.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

export async function costCenterReport(
  db: Kysely<Database>,
  companyId: number,
): Promise<ReportResult> {
  const res = await sql<{
    id: number;
    acronym: string | null;
    name: string | null;
    cash_balance: string | null;
    bank_balance: string | null;
    temp_outstanding: string;
    liabilities_outstanding: string;
  }>`
    select cc.id, cc.acronym, cc.name, cc.cash_balance, cc.bank_balance,
      coalesce((select sum(tv.amount - tv.paid_amount) from temp_vouchers tv
                where tv.cost_center_id = cc.id and tv.company_id = cc.company_id
                  and tv.status_id not in (60, 70)), 0) as temp_outstanding,
      coalesce((select sum(sj.amount - sj.paid_amount) from special_journals sj
                where sj.cost_center_id = cc.id and sj.company_id = cc.company_id
                  and sj.status_id = 90 and sj.voucher_type_id = 11), 0) as liabilities_outstanding
    from cost_centers cc
    where cc.company_id = ${companyId} and cc.status_id = 10
    order by cc.id`.execute(db);
  const rows = res.rows.map((r) => ({
    id: r.id,
    acronym: r.acronym,
    name: r.name,
    cash_balance: money(num(r.cash_balance)),
    bank_balance: money(num(r.bank_balance)),
    temp_outstanding: money(num(r.temp_outstanding)),
    liabilities_outstanding: money(num(r.liabilities_outstanding)),
    total: money(num(r.cash_balance) + num(r.bank_balance)),
  }));
  return {
    title: 'Cost Center Balances',
    subtitle: 'No filters',
    columns: [
      { key: 'acronym', label: 'Code' },
      { key: 'name', label: 'Cost Center' },
      { key: 'cash_balance', label: 'Cash', align: 'right' },
      { key: 'bank_balance', label: 'Bank', align: 'right' },
      { key: 'temp_outstanding', label: 'Temp Vouchers', align: 'right' },
      { key: 'liabilities_outstanding', label: 'Liabilities', align: 'right' },
      { key: 'total', label: 'Total', align: 'right' },
    ],
    rows,
  };
}
