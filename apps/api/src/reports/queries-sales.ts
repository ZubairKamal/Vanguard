import { sql, type Kysely } from 'kysely';
import type { Database } from '@vanguard/db';
import type { ReportResult } from './reports.types';

const num = (v: unknown) => Number(v ?? 0);
const money = (v: number) => v.toFixed(2);

const DOC_COLUMNS = [
  { key: 'line', label: '#', align: 'right' as const },
  { key: 'item_name', label: 'Item' },
  { key: 'description', label: 'Description' },
  { key: 'quantity', label: 'Qty', align: 'right' as const },
  { key: 'rate', label: 'Rate', align: 'right' as const },
  { key: 'amount', label: 'Amount', align: 'right' as const },
];

async function docHeader(
  db: Kysely<Database>,
  table: 'quotations' | 'delivery_challans' | 'invoices',
  id: number,
  companyId: number,
): Promise<Record<string, unknown> | undefined> {
  const res = await sql<Record<string, unknown>>`
    select * from ${sql.table(table)} where id = ${id} and company_id = ${companyId}`.execute(db);
  return res.rows[0];
}

async function docItems(
  db: Kysely<Database>,
  itemTable: 'quotation_items' | 'delivery_challan_items' | 'invoice_items',
  fkCol: 'quotation_id' | 'delivery_challan_id' | 'invoice_id',
  docId: number,
  companyId: number,
): Promise<Record<string, unknown>[]> {
  const res = await sql<Record<string, unknown>>`
    select i.*, concat_ws(' ', it.type, it.size, it.material) as item_name
    from ${sql.table(itemTable)} i
    left join items it on it.id = i.item_id
    where i.${sql.ref(fkCol)} = ${docId} and i.company_id = ${companyId}
    order by i.id`.execute(db);
  return res.rows.map((r, idx) => ({
    line: idx + 1,
    item_name: r.item_name,
    description: r.description,
    quantity: r.quantity,
    rate: money(num(r.rate)),
    amount: money(num(r.quantity) * num(r.rate)),
  }));
}

function docResult(
  title: string,
  header: Record<string, unknown>,
  rows: Record<string, unknown>[],
  headerFields: [string, string][],
): ReportResult {
  const meta = headerFields
    .map(([k]) => `${k}`)
    .join('');
  void meta;
  return {
    title,
    subtitle: headerFields.map(([label, key]) => `${label}: ${header[key] ?? '—'}`).join('  |  '),
    columns: DOC_COLUMNS,
    rows,
    totals: { amount: money(rows.reduce((s, r) => s + num(r.amount), 0)) },
  };
}

export async function quotationSingle(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const id = Number(f.id);
  const header = await docHeader(db, 'quotations', id, companyId);
  if (!header) throw new ReportNotFound('Quotation');
  const rows = await docItems(db, 'quotation_items', 'quotation_id', id, companyId);
  return docResult('Quotation', header, rows, [
    ['No', 'quotation_reference'],
    ['Date', 'created_at'],
    ['Customer', 'customer_id'],
    ['Amount', 'amount'],
  ]);
}

export async function challanSingle(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const id = Number(f.id);
  const header = await docHeader(db, 'delivery_challans', id, companyId);
  if (!header) throw new ReportNotFound('Delivery Challan');
  const rows = await docItems(db, 'delivery_challan_items', 'delivery_challan_id', id, companyId);
  return docResult('Delivery Challan', header, rows, [
    ['No', 'number'],
    ['Ref', 'challan_reference'],
    ['Date', 'challan_date'],
    ['Customer', 'customer_id'],
  ]);
}

export async function invoiceSingle(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const id = Number(f.id);
  const header = await docHeader(db, 'invoices', id, companyId);
  if (!header) throw new ReportNotFound('Invoice');
  const rows = await docItems(db, 'invoice_items', 'invoice_id', id, companyId);
  return docResult('Invoice', header, rows, [
    ['No', 'number'],
    ['Date', 'invoice_date'],
    ['Customer', 'customer_id'],
    ['GST', 'gst_amount'],
    ['Amount', 'amount'],
  ]);
}

export const salesTaxInvoice = invoiceSingle;

export class ReportNotFound extends Error {
  constructor(what: string) {
    super(`${what} not found`);
    this.name = 'ReportNotFound';
  }
}

export async function invorDetail(
  db: Kysely<Database>,
  companyId: number,
  f: Record<string, string>,
): Promise<ReportResult> {
  const res = await sql<{
    order_id: number;
    invoice_number: string | null;
    order_date: Date | null;
    title: string | null;
    amount: string | null;
    tx_id: number | null;
    supply_name: string | null;
    quantity: number | null;
    rate: string | null;
    tx_amount: string | null;
  }>`
    select o.id as order_id, o.invoice_number, o.order_date, o.title, o.amount,
      t.id as tx_id, s.description as supply_name, t.quantity, t.rate,
      t.quantity * t.rate as tx_amount
    from inventory_orders o
    left join inventory_transactions t on t.inventory_order_id = o.id and t.company_id = o.company_id
    left join supplies s on s.id = t.supply_id
    where o.company_id = ${companyId}
      and (${f.id ?? null}::int is null or o.id = ${f.id ?? null}::int)
      and (${f.from ?? null}::timestamptz is null or o.order_date >= ${f.from ?? null}::timestamptz)
      and (${f.to ?? null}::timestamptz is null or o.order_date < ${f.to ?? null}::timestamptz)
    order by o.id, t.id`.execute(db);
  const rows = res.rows.map((r) => ({
    order_id: r.order_id,
    invoice_number: r.invoice_number,
    order_date: r.order_date,
    title: r.title,
    supply_name: r.supply_name,
    quantity: r.quantity,
    rate: r.rate == null ? '' : money(num(r.rate)),
    amount: r.tx_amount == null ? '' : money(num(r.tx_amount)),
  }));
  // collapse repeated order header fields for readability
  const seen = new Set<number>();
  const out = rows.map((r) => {
    const oid = r.order_id as number;
    const first = !seen.has(oid);
    seen.add(oid);
    return first
      ? r
      : { order_id: '', invoice_number: '', order_date: '', title: '', supply_name: r.supply_name, quantity: r.quantity, rate: r.rate, amount: r.amount };
  });
  return {
    title: 'Inventory Order Detail (INVOR)',
    subtitle: `Order: ${f.id ?? 'all'}  |  ${fmtDate(f.from)} – ${fmtDate(f.to)}`,
    columns: [
      { key: 'order_id', label: 'Order', align: 'right' },
      { key: 'invoice_number', label: 'Invoice' },
      { key: 'order_date', label: 'Date' },
      { key: 'title', label: 'Title' },
      { key: 'supply_name', label: 'Supply' },
      { key: 'quantity', label: 'Qty', align: 'right' },
      { key: 'rate', label: 'Rate', align: 'right' },
      { key: 'amount', label: 'Amount', align: 'right' },
    ],
    rows: out,
    totals: { amount: money(res.rows.reduce((s, r) => s + num(r.tx_amount), 0)) },
  };
}

function fmtDate(v?: string): string {
  return v ?? '…';
}
