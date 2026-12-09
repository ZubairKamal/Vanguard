export interface SpecColumn {
  /** Legacy column name, or null for columns synthesized by the mapping. */
  old: string | null;
  name: string;
  type: 'integer' | 'bigint' | 'smallint' | 'numeric' | 'timestamptz' | 'boolean' | 'text' | 'bytea';
  nullable?: boolean;
  addedCompany?: boolean;
}

export interface SpecTable {
  legacy: string;
  pk: string[];
  global?: boolean;
  noPk?: boolean;
  columns: SpecColumn[];
}

export interface MigrationSpec {
  generatedBy: string;
  tables: Record<string, SpecTable>;
  order: string[];
}

/** One legacy row keyed by legacy column names. */
export type LegacyRow = Record<string, unknown>;

export interface LegacySource {
  readonly name: string;
  /** Legacy table names available in the source. */
  tables(): Promise<string[]>;
  /** All rows of a legacy table, keyed by legacy column names. */
  readTable(legacyName: string): Promise<LegacyRow[]>;
}

export interface TableLoadResult {
  table: string;
  legacy: string;
  inserted: number;
  updated: number;
}

export interface MigrationResult {
  source: string;
  companies: number[];
  tables: TableLoadResult[];
  totalRows: number;
  passwordsNulled: number;
  sequencesFixed: number;
}
