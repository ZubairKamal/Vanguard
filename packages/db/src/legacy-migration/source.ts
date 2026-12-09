import { loadSpec } from './spec';
import type { LegacyRow, LegacySource, MigrationSpec, SpecTable } from './types';

// ---------------------------------------------------------------------------
// FakeLegacySource — deterministic synthetic legacy data for development and
// tests. Emits rows keyed by LEGACY column names, with a small FK-consistent
// graph so the migrated target passes reconciliation.
// ---------------------------------------------------------------------------

const FAKE_COMPANY_BASE = 9001;
const FAKE_ID_BASE = 500_000; // company-scoped surrogate ids
const FAKE_GLOBAL_BASE = 900_000; // global-table surrogate ids

const ROW_COUNTS: Record<string, number> = {
  companies: 2,
  statuses: 9,
  modules: 2,
  features: 3,
  objects: 4,
  operations: 3,
  operation_codes: 8,
  user_types: 2,
  users: 4,
  departments: 3,
  accounts: 6,
  cost_centers: 2,
  voucher_types: 4,
  customers: 4,
  vendors: 4,
  items: 4,
  supplies: 4,
  employees: 4,
  employee_types: 2,
  journal_entries: 16, // 8 balanced debit/credit pairs
  vouchers: 8,
  special_journals: 8,
  temp_vouchers: 4,
  account_balances: 3, // pk account_id; all rows land in the default company
};

/** new-column-name -> parent table (new name) for FK-ish columns. */
const FK_TARGET: Record<string, string> = {
  company_id: 'companies',
  status_id: 'statuses',
  user_id: 'users',
  object_id: 'objects',
  module_id: 'modules',
  user_type_id: 'user_types',
  account_id: 'accounts',
  department_id: 'departments',
  cost_center_id: 'cost_centers',
  customer_id: 'customers',
  vendor_id: 'vendors',
  item_id: 'items',
  supply_id: 'supplies',
  employee_id: 'employees',
  employee_type_id: 'employee_types',
  machine_id: 'machines',
  job_card_id: 'job_cards',
  print_job_id: 'print_jobs',
  delay_reason_id: 'delay_reasons',
  quotation_id: 'quotations',
  sales_order_id: 'sales_orders',
  delivery_challan_id: 'delivery_challans',
  invoice_id: 'invoices',
  inventory_order_id: 'inventory_orders',
  material_order_id: 'material_orders',
  material_id: 'materials',
  title_id: 'titles',
  designation_id: 'titles',
  voucher_type_id: 'voucher_types',
  operation_id: 'operations',
  default_object_id: 'objects',
};

const SEED_STATUS: [number, string][] = [
  [10, 'Entered'],
  [20, 'Approved'],
  [30, 'Edited'],
  [40, 'Discarded'],
  [50, 'Paid'],
  [60, 'Temp Cleared'],
  [70, 'Reversed'],
  [80, 'Receivable Generated'],
  [90, 'Posted'],
];

const SEED_OPCODES: [string, string][] = [
  ['VIEW', 'View'],
  ['ADD', 'Add'],
  ['EDIT', 'Edit'],
  ['DELETE', 'Delete'],
  ['DISCARD', 'Discard'],
  ['PRINT', 'Print'],
  ['APPROVE', 'Approve'],
  ['REVERSE', 'Reverse'],
];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class FakeLegacySource implements LegacySource {
  readonly name = 'fake';
  private readonly spec: MigrationSpec;
  private readonly rand: () => number;
  private readonly rows = new Map<string, LegacyRow[]>();
  private readonly companyIds: number[] = [];
  private nextId = FAKE_ID_BASE;
  private nextGlobalId = FAKE_GLOBAL_BASE;
  private nextModuleId = 9000; // modules.id is smallint — must stay < 32768
  private readonly fkCursor = new Map<string, number>(); // sequential FK assignment per parent+company
  private readonly vtSeq = new Map<number, number>(); // voucher-type ids issued per company

  constructor(seed = 42, spec: MigrationSpec = loadSpec()) {
    this.spec = spec;
    this.rand = mulberry32(seed);
    this.generateAll();
  }

  async tables(): Promise<string[]> {
    return this.spec.order.map((t) => this.spec.tables[t]?.legacy ?? t);
  }

  async readTable(legacyName: string): Promise<LegacyRow[]> {
    const rows = this.rows.get(legacyName);
    if (!rows) throw new Error(`fake source has no table ${legacyName}`);
    return rows.map((r) => ({ ...r }));
  }

  /** Company ids the fake source migrated (for scoped reconciliation). */
  migratedCompanyIds(): number[] {
    return [...this.companyIds];
  }

  /** Surrogate ids generated for a table's single-column 'id' pk. */
  idsFor(newTable: string): number[] {
    const t = this.spec.tables[newTable]!;
    if (!t) return [];
    const pkOld = t.columns.find((c) => c.name === t.pk[0] && c.old !== null)?.old;
    if (!pkOld) return [];
    return (this.rows.get(t.legacy) ?? [])
      .map((r) => Number(r[pkOld]))
      .filter((v) => Number.isFinite(v));
  }

  /** Parent ids restricted to the child's company (for composite company FKs). */
  private idsForCompany(parent: string, companyNum: number | undefined): number[] {
    const t = this.spec.tables[parent];
    if (!t) return [];
    const companyCol = t.columns.find((c) => c.name === 'company_id');
    if (!companyCol || companyCol.old === null || companyNum === undefined) return this.idsFor(parent);
    const pkOld = t.columns.find((c) => c.name === t.pk[0] && c.old !== null)?.old;
    if (!pkOld) return [];
    return (this.rows.get(t.legacy) ?? [])
      .filter((r) => Number(r[companyCol.old!]) === companyNum)
      .map((r) => Number(r[pkOld]))
      .filter((v) => Number.isFinite(v));
  }

  private generateAll(): void {
    for (const name of this.spec.order) {
      const t = this.spec.tables[name];
      if (!t) continue;
      const count = ROW_COUNTS[name] ?? (t.global ? 2 : 3);
      const legacyRows: LegacyRow[] = [];
      for (let i = 0; i < count; i++) legacyRows.push(this.rowFor(t, i));
      this.rows.set(t.legacy, legacyRows);
    }
  }

  private rowFor(t: SpecTable, i: number): LegacyRow {
    const row: LegacyRow = {};
    const base =
      t.legacy === 'YMODL' ? this.nextModuleId++ : t.global ? this.nextGlobalId++ : this.nextId++;
    const companyCol = t.columns.find((c) => c.name === 'company_id');
    // addedCompany columns are filled by the migrator with the first company.
    const companyNum = companyCol?.addedCompany
      ? FAKE_COMPANY_BASE
      : companyCol?.old != null
        ? Number(this.valueFor(t, companyCol, i, base))
        : undefined;
    for (const col of t.columns) {
      if (col.old === null) continue; // addedCompany etc. filled by migrator
      row[col.old] =
        col === companyCol && companyNum !== undefined
          ? companyNum
          : this.valueFor(t, col, i, base, companyNum);
    }
    return row;
  }

  private valueFor(
    t: SpecTable,
    col: SpecTable['columns'][number],
    i: number,
    base: number,
    companyNum?: number,
  ): unknown {
    const n = col.name;
    const old = col.old!;
    const type = col.type;

    // 1. company id (also covers composite-PK company_id)
    if (n === 'company_id' || old === 'INAMCODE') {
      if (t.legacy === 'ACMST') {
        const id = FAKE_COMPANY_BASE + i;
        this.companyIds.push(id);
        return id;
      }
      // GJRNL pairs (JE-n) must share a company — the balance trigger groups by it.
      const companyIdx =
        t.legacy === 'GJRNL'
          ? Math.floor(i / 2) % Math.max(this.companyIds.length, 1)
          : i % Math.max(this.companyIds.length, 1);
      return this.companyIds[companyIdx] ?? FAKE_COMPANY_BASE;
    }

    // 2. status id (YSTTS.id reuses the same legacy column name)
    if (n === 'status_id' || (old === 'INYSCODE' && t.legacy !== 'YSTTS')) return this.statusFor(t, i);

    // 3. table-specific overrides
    const over = this.override(t, col, i, base, companyNum);
    if (over !== undefined) return over;

    // 4. FK-ish columns -> parent id pools (company-scoped when the parent is)
    const parent = FK_TARGET[n];
    if (parent) {
      const pool = this.idsForCompany(parent, companyNum);
      if (!pool.length) return null;
      // Sequential per parent+company: satisfies once-only unique indexes
      // (quotation -> order -> job card -> challan -> invoice) when counts align.
      const key = `${parent}:${companyNum ?? 'g'}`;
      const seq = this.fkCursor.get(key) ?? 0;
      this.fkCursor.set(key, seq + 1);
      return pool[seq % pool.length]!;
    }

    // 5. primary-key columns
    if (t.pk.includes(n)) {
      if (type === 'timestamptz') return new Date(Date.UTC(2025, 0, 10 + i)).toISOString();
      if (type === 'text') return `FAKE-${t.legacy}-${n}-${i}`.slice(0, 60);
      if (type === 'boolean') return i % 2 === 0;
      return base + i;
    }

    // 6. type-driven defaults
    switch (type) {
      case 'integer':
        if (old.startsWith('TI')) return 1 + (i % 5);
        return base + i * 10;
      case 'bigint':
        return String(9_000_000 + base + i);
      case 'smallint':
        return i % 7;
      case 'numeric':
        return (100 + i * 37.25 + this.rand() * 10).toFixed(4);
      case 'timestamptz':
        return new Date(Date.UTC(2025, 0, 5 + i, 9 + (i % 8))).toISOString();
      case 'boolean':
        return i % 2 === 0;
      case 'bytea':
        return null;
      default:
        return `FAKE-${t.legacy}-${old}-${i}`.slice(0, 60);
    }
  }

  private statusFor(t: SpecTable, i: number): number {
    if (['GJRNL', 'TRANS', 'SPJNL', 'VCTMP', 'INVCE', 'DCHLN', 'QUOTN', 'PORDR'].includes(t.legacy)) {
      return i % 2 === 0 ? 90 : 10;
    }
    return 10;
  }

  /** Returns undefined to fall through to generic rules. */
  private override(
    t: SpecTable,
    col: SpecTable['columns'][number],
    i: number,
    base: number,
    companyNum?: number,
  ): unknown {
    const old = col.old!;
    switch (t.legacy) {
      case 'VCTYP':
        // Journal voucher types: id 11 = debit, 12 = credit (reconcile convention).
        // Both ids must exist per company for the composite (id, company_id) FK.
        if (old === 'INVTCODE') {
          const key = companyNum ?? 0;
          const n = this.vtSeq.get(key) ?? 0;
          this.vtSeq.set(key, n + 1);
          return 11 + (n % 2);
        }
        return undefined;
      case 'YSTTS':
        if (old === 'INYSCODE') return SEED_STATUS[i % SEED_STATUS.length]![0];
        if (old === 'VCYSDESC') return SEED_STATUS[i % SEED_STATUS.length]![1];
        return undefined;
      case 'YOPRN':
        if (old === 'VCOPCODE') return SEED_OPCODES[i % SEED_OPCODES.length]![0];
        if (old === 'VOPRDESC') return `FAKE-${SEED_OPCODES[i % SEED_OPCODES.length]![1]}`;
        return undefined;
      case 'USPRV':
        if (old === 'VCOPCODE') return SEED_OPCODES[i % SEED_OPCODES.length]![0];
        return undefined;
      case 'YPRVL':
        if (old === 'VCOPCODE') return 'VIEW';
        return undefined;
      case 'USERS':
        if (old === 'VCUSPSWD') return 'LEGACY-SHA1-DEADBEEF0123';
        if (old === 'VCUSIDNT') return `fakeuser${i}`;
        return undefined;
      case 'GJRNL': {
        // Pair JE-n = rows 2n,2n+1 must net to zero: one debit (11), one credit (12).
        if (old === 'INVTCODE') return i % 2 === 0 ? 11 : 12;
        if (old === 'VCGJNMBR') return `JE-${Math.floor(i / 2)}`;
        if (old === 'MNGJAMNT') return (500 + Math.floor(i / 2) * 25).toFixed(4);
        if (old === 'DTGJDATE') return new Date(Date.UTC(2025, 2, 1 + i)).toISOString();
        return undefined;
      }
      case 'SPJNL': {
        if (old === 'INVTCODE') return 11 + (Math.floor(i / 2) % 2); // payable / receivable
        if (old === 'MNSJAMNT') return (1000 + i * 250).toFixed(4);
        if (old === 'MNSJPAID') return i % 3 === 0 ? (400 + i * 50).toFixed(4) : '0.0000';
        if (old === 'DTSJENTD') return new Date(Date.UTC(2025, 2, 5 + i)).toISOString();
        if (old === 'DTSJDUED') return new Date(Date.UTC(2025, 4, 5 + i)).toISOString();
        return undefined;
      }
      case 'SUPPL':
        if (old === 'INSPQNTY') return 10 + i * 5;
        return undefined;
      case 'GLDGR':
        if (old === 'MNTBBALN') return (2000 + i * 500).toFixed(4);
        if (old === 'BTTBDEBT') return i % 2 === 0;
        return undefined;
      case 'CUSTM':
        if (old === 'MNCSAMNT') return (300 + i * 100).toFixed(4);
        return undefined;
      case 'VENDR':
        if (old === 'MNVNAMNT') return (150 + i * 75).toFixed(4);
        return undefined;
      case 'ATTND':
        if (old === 'BTTPUNCH' || col.name === 'punch_type') return 1 + (i % 5);
        return undefined;
      default:
        return undefined;
    }
  }
}
