import type { Kysely } from 'kysely';
import type { Database } from '@vanguard/db';

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ReportResult {
  title: string;
  subtitle: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
  totals?: Record<string, unknown>;
}

export interface FilterDef {
  key: string;
  label: string;
  type: 'date' | 'month' | 'int' | 'text';
  required?: boolean;
}

export interface ReportDef {
  /** Fixed catalog id — looked up server-side, never interpolated into SQL. */
  id: string;
  title: string;
  /** Permission object id whose VIEW grant gates this report. */
  objectId: number;
  description: string;
  filters: FilterDef[];
  run: (
    db: Kysely<Database>,
    companyId: number,
    filters: Record<string, string>,
  ) => Promise<ReportResult>;
}

export const REPORTS: ReportDef[] = [];
