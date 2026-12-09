import type { LegacyRow, SpecColumn, SpecTable } from './types';

/**
 * Projects a legacy row (legacy column names) onto the new column set.
 * Columns with old === null (addedCompany) are filled by the caller via
 * defaultCompanyId. Audit columns (created_at/updated_at/version-when-added)
 * are never in the spec and take database defaults.
 */
export function projectRow(
  t: SpecTable,
  row: LegacyRow,
  defaultCompanyId: number,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const col of t.columns) {
    if (col.addedCompany) {
      out[col.name] = defaultCompanyId;
      continue;
    }
    if (col.old === null) continue;
    // Legacy passwords are never migrated — force a reset instead.
    if (t.legacy === 'USERS' && col.name === 'password_hash') {
      out[col.name] = null;
      continue;
    }
    out[col.name] = coerce(col, row[col.old]);
  }
  return out;
}

function coerce(col: SpecColumn, v: unknown): unknown {
  if (v === undefined) return null;
  if (v === null) return null;
  // Drivers may hand back driver-specific objects (Decimal, Date, Buffer).
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object' && v !== null && 'toString' in v && !(v instanceof Buffer)) {
    // e.g. tedious Decimal -> string keeps numeric precision
    if (col.type === 'numeric' || col.type === 'bigint' || col.type === 'integer' || col.type === 'smallint') {
      return String(v);
    }
  }
  if (col.type === 'boolean' && typeof v === 'number') return v !== 0;
  if ((col.type === 'integer' || col.type === 'smallint' || col.type === 'bigint') && typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) {
    return col.type === 'bigint' ? v : Number(v);
  }
  return v;
}

/** Columns that must never be overwritten on re-run (password resets survive). */
export const PRESERVE_ON_UPDATE: Record<string, string[]> = {
  users: ['password_hash'],
};

/** users.password_hash is always written NULL â€” legacy passwords are not migrated. */
export function forcePasswordReset(t: SpecTable, row: Record<string, unknown>): void {
  if (t.legacy === 'USERS' && 'password_hash' in row) row.password_hash = null;
}
