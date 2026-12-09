import { sql, type Kysely } from 'kysely';
import type { Database } from '../types';
import type { LegacyRow, MigrationSpec, SpecTable } from './types';
import { projectRow } from './transform';

export interface CountDiff {
  table: string;
  legacy: string;
  sourceRows: number;
  targetRows: number;
}

export interface TbDiff {
  account_id: number;
  sourceDebit: number;
  sourceCredit: number;
  targetDebit: number;
  targetCredit: number;
}

export interface MoneyTotals {
  source: number;
  target: number;
  sourceCount?: number;
  targetCount?: number;
}

export interface ReconciliationReport {
  generatedAt: string;
  source: string;
  companies: number[];
  tables: CountDiff[];
  trialBalance: TbDiff[];
  ledger: { debits: MoneyTotals; credits: MoneyTotals };
  stock: {
    suppliesQuantity: MoneyTotals;
    itemsQuantityTarget: number;
    note?: string;
  };
  receivables: MoneyTotals & { outstandingSource: number; outstandingTarget: number };
  payables: MoneyTotals & { outstandingSource: number; outstandingTarget: number };
  usersPasswordsNulled: number;
  mismatches: string[];
}

const EPS = 0.005;
const POSTED = 90;

function num(v: unknown): number {
  return Number(v ?? 0);
}

function hasCompany(t: SpecTable): boolean {
  return t.columns.some((c) => c.name === 'company_id');
}

/** Projects source rows once; shared by migrate and reconcile callers. */
export function projectSource(
  spec: MigrationSpec,
  sourceRows: Map<string, LegacyRow[]>,
  defaultCompanyId: number,
): Map<string, Record<string, unknown>[]> {
  const out = new Map<string, Record<string, unknown>[]>();
  for (const name of spec.order) {
    const t = spec.tables[name]!;
    out.set(
      name,
      (sourceRows.get(name) ?? []).map((r) => projectRow(t, r, defaultCompanyId)),
    );
  }
  return out;
}

export async function buildReconciliation(
  db: Kysely<Database>,
  spec: MigrationSpec,
  sourceRows: Map<string, LegacyRow[]>,
  projected: Map<string, Record<string, unknown>[]>,
  companies: number[],
  sourceName: string,
): Promise<ReconciliationReport> {
  const mismatches: string[] = [];

  // ---- row counts ---------------------------------------------------------
  // PK tables: count source PK tuples present in target (seed/pre-existing rows
  // in global or already-populated company tables are correctly ignored).
  // noPk tables are delete+reinsert scoped, so a scoped count is exact.
  const tables: CountDiff[] = [];
  for (const name of spec.order) {
    const t = spec.tables[name]!;
    const src = (sourceRows.get(name) ?? []).length;
    let tgt: number;
    if (t.noPk) {
      const scoped = hasCompany(t);
      const cnt = scoped
        ? await sql<{ c: string }>`
            select count(*)::text as c from ${sql.table(name)}
            where company_id = any(${companies})`.execute(db)
        : await sql<{ c: string }>`select count(*)::text as c from ${sql.table(name)}`.execute(db);
      tgt = Number(cnt.rows[0]?.c ?? 0);
    } else {
      tgt = await countPkMatches(db, name, t, projected.get(name) ?? []);
    }
    tables.push({ table: name, legacy: t.legacy, sourceRows: src, targetRows: tgt });
    if (src !== tgt) {
      mismatches.push(`row count ${name}: source ${src} vs target ${tgt}`);
    }
  }

  // ---- trial balance (journal_entries, posted legs only) ------------------
  const srcJe = (projected.get('journal_entries') ?? []).filter(
    (r) => Number(r.status_id) === POSTED && companies.includes(Number(r.company_id)),
  );
  const srcTb = new Map<number, { d: number; c: number }>();
  for (const r of srcJe) {
    const acct = Number(r.account_id);
    const amt = num(r.amount);
    const e = srcTb.get(acct) ?? { d: 0, c: 0 };
    if (Number(r.voucher_type_id) === 11) e.d += amt;
    else if (Number(r.voucher_type_id) === 12) e.c += amt;
    srcTb.set(acct, e);
  }
  const tgtTbRes = await sql<{ account_id: number; debit: string; credit: string }>`
    select account_id,
      coalesce(sum(case when voucher_type_id = 11 then amount else 0 end), 0) as debit,
      coalesce(sum(case when voucher_type_id = 12 then amount else 0 end), 0) as credit
    from journal_entries
    where company_id = any(${companies}) and status_id = ${POSTED}
    group by account_id`.execute(db);
  const tgtTb = new Map(tgtTbRes.rows.map((r) => [r.account_id, { d: num(r.debit), c: num(r.credit) }]));

  const accountIds = [...new Set([...srcTb.keys(), ...tgtTb.keys()])].sort((a, b) => a - b);
  const trialBalance: TbDiff[] = accountIds.map((account_id) => {
    const s = srcTb.get(account_id) ?? { d: 0, c: 0 };
    const t = tgtTb.get(account_id) ?? { d: 0, c: 0 };
    return {
      account_id,
      sourceDebit: s.d,
      sourceCredit: s.c,
      targetDebit: t.d,
      targetCredit: t.c,
    };
  });
  for (const r of trialBalance) {
    if (Math.abs(r.sourceDebit - r.targetDebit) > EPS || Math.abs(r.sourceCredit - r.targetCredit) > EPS) {
      mismatches.push(
        `trial balance account ${r.account_id}: ` +
          `dr ${r.sourceDebit} vs ${r.targetDebit}, cr ${r.sourceCredit} vs ${r.targetCredit}`,
      );
    }
  }

  // ---- ledger totals --------------------------------------------------------
  const ledger = {
    debits: moneyTotals(
      srcJe.filter((r) => Number(r.voucher_type_id) === 11).reduce((s, r) => s + num(r.amount), 0),
      tgtTbRes.rows.reduce((s, r) => s + num(r.debit), 0),
    ),
    credits: moneyTotals(
      srcJe.filter((r) => Number(r.voucher_type_id) === 12).reduce((s, r) => s + num(r.amount), 0),
      tgtTbRes.rows.reduce((s, r) => s + num(r.credit), 0),
    ),
  };
  if (Math.abs(ledger.debits.source - ledger.debits.target) > EPS) {
    mismatches.push(`ledger debits: source ${ledger.debits.source} vs target ${ledger.debits.target}`);
  }
  if (Math.abs(ledger.credits.source - ledger.credits.target) > EPS) {
    mismatches.push(`ledger credits: source ${ledger.credits.source} vs target ${ledger.credits.target}`);
  }

  // ---- stock ---------------------------------------------------------------
  const srcSuppliesQty = (projected.get('supplies') ?? [])
    .filter((r) => companies.includes(Number(r.company_id)))
    .reduce((s, r) => s + num(r.quantity), 0);
  const tgtSuppliesQty = num(
    (
      await sql<{ q: string }>`
        select coalesce(sum(quantity), 0)::text as q from supplies
        where company_id = any(${companies})`.execute(db)
    ).rows[0]?.q,
  );
  const itemsQty = num(
    (
      await sql<{ q: string }>`
        select coalesce(sum(quantity), 0)::text as q from items
        where company_id = any(${companies})`.execute(db)
    ).rows[0]?.q,
  );
  const stock = {
    suppliesQuantity: moneyTotals(srcSuppliesQty, tgtSuppliesQty),
    itemsQuantityTarget: itemsQty,
    note: 'legacy ITEMS has no quantity column; item stock is target-side only',
  };
  if (Math.abs(stock.suppliesQuantity.source - stock.suppliesQuantity.target) > EPS) {
    mismatches.push(
      `stock supplies quantity: source ${stock.suppliesQuantity.source} vs target ${stock.suppliesQuantity.target}`,
    );
  }

  // ---- receivables / payables ----------------------------------------------
  const sjTotals = async (kind: 11 | 12) => {
    const src = (projected.get('special_journals') ?? []).filter(
      (r) =>
        Number(r.voucher_type_id) === kind &&
        Number(r.status_id) === POSTED &&
        companies.includes(Number(r.company_id)),
    );
    const srcOutstanding = src.reduce((s, r) => s + num(r.amount) - num(r.paid_amount), 0);
    const tgt = await sql<{ amount: string; outstanding: string; c: string }>`
      select coalesce(sum(amount), 0)::text as amount,
             coalesce(sum(amount - paid_amount), 0)::text as outstanding,
             count(*)::text as c
      from special_journals
      where company_id = any(${companies}) and status_id = ${POSTED}
        and voucher_type_id = ${kind}`.execute(db);
    return {
      source: src.reduce((s, r) => s + num(r.amount), 0),
      target: num(tgt.rows[0]?.amount),
      outstandingSource: srcOutstanding,
      outstandingTarget: num(tgt.rows[0]?.outstanding),
      sourceCount: src.length,
      targetCount: Number(tgt.rows[0]?.c ?? 0),
    };
  };
  const receivables = await sjTotals(12);
  const payables = await sjTotals(11);
  for (const [label, r] of [
    ['receivables', receivables],
    ['payables', payables],
  ] as const) {
    if (
      Math.abs(r.outstandingSource - r.outstandingTarget) > EPS ||
      r.sourceCount !== r.targetCount
    ) {
      mismatches.push(
        `${label}: outstanding ${r.outstandingSource} vs ${r.outstandingTarget}, ` +
          `docs ${r.sourceCount} vs ${r.targetCount}`,
      );
    }
  }

  // ---- passwords ------------------------------------------------------------
  const pw = await sql<{ c: string }>`
    select count(*)::text as c from users
    where company_id = any(${companies}) and password_hash is null`.execute(db);
  const usersPasswordsNulled = Number(pw.rows[0]?.c ?? 0);

  return {
    generatedAt: new Date().toISOString(),
    source: sourceName,
    companies,
    tables,
    trialBalance,
    ledger,
    stock,
    receivables,
    payables,
    usersPasswordsNulled,
    mismatches,
  };
}

const PG_TYPES: Record<string, string> = {
  integer: 'integer',
  bigint: 'bigint',
  smallint: 'smallint',
  numeric: 'numeric',
  text: 'text',
  varchar: 'text',
  timestamptz: 'timestamptz',
  boolean: 'boolean',
  date: 'date',
};

/** Counts how many source PK tuples exist in the target table. */
async function countPkMatches(
  db: Kysely<Database>,
  name: string,
  t: SpecTable,
  rows: Record<string, unknown>[],
): Promise<number> {
  if (rows.length === 0) return 0;
  const defs = t.pk
    .map((c) => {
      const col = t.columns.find((x) => x.name === c);
      return `"${c}" ${PG_TYPES[col?.type ?? ''] ?? 'text'}`;
    })
    .join(', ');
  const on = t.pk.map((c) => sql`t.${sql.id(c)} = v.${sql.id(c)}`).reduce((a, b) => sql`${a} and ${b}`);
  let matched = 0;
  for (let i = 0; i < rows.length; i += 500) {
    const payload = JSON.stringify(
      rows.slice(i, i + 500).map((r) => Object.fromEntries(t.pk.map((c) => [c, r[c] ?? null]))),
    );
    const res = await sql<{ c: string }>`
      select count(*)::text as c
      from ${sql.table(name)} t
      join jsonb_to_recordset(${payload}::jsonb) as v(${sql.raw(defs)}) on ${on}`.execute(db);
    matched += Number(res.rows[0]?.c ?? 0);
  }
  return matched;
}

function moneyTotals(source: number, target: number): MoneyTotals {
  return { source, target };
}
