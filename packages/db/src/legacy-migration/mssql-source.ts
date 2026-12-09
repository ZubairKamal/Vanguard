import { loadSpec } from './spec';
import type { LegacyRow, LegacySource } from './types';

/**
 * Reads legacy tables from SQL Server via the `mssql` package
 * (https://www.npmjs.com/package/mssql). The package is an optional peer —
 * install it only on machines that run the real migration:
 *   pnpm --filter @vanguard/db add mssql
 * Connection is configured through MSSQL_CONNECTION_STRING, e.g.
 *   Server=host;Database=VanguardRef;User Id=sa;Password=...;Encrypt=false
 */
export class MssqlSource implements LegacySource {
  readonly name = 'mssql';
  private pool: import('mssql').ConnectionPool | null = null;

  constructor(private readonly connectionString?: string) {}

  private async getPool(): Promise<import('mssql').ConnectionPool> {
    if (this.pool?.connected) return this.pool;
    const conn = this.connectionString ?? process.env.MSSQL_CONNECTION_STRING;
    if (!conn) {
      throw new Error(
        'MSSQL_CONNECTION_STRING is not set (or pass a connection string to MssqlSource)',
      );
    }
    // Dynamic import keeps `mssql` an optional dependency.
    const sql = await import('mssql');
    this.pool = new sql.ConnectionPool(conn);
    await this.pool.connect();
    return this.pool;
  }

  async tables(): Promise<string[]> {
    const spec = loadSpec();
    return spec.order.map((t) => spec.tables[t]!.legacy);
  }

  async readTable(legacyName: string): Promise<LegacyRow[]> {
    const pool = await this.getPool();
    const result = await pool.request().query(`SELECT * FROM [${legacyName}]`);
    return (result.recordset ?? []).map((r) => ({ ...(r as LegacyRow) }));
  }

  async close(): Promise<void> {
    await this.pool?.close();
    this.pool = null;
  }
}
