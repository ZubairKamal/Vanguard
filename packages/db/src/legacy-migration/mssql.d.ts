// Minimal typings for the optional `mssql` driver (only what MssqlSource uses).
declare module 'mssql' {
  export interface QueryResult {
    recordset?: Record<string, unknown>[];
  }
  export class ConnectionPool {
    constructor(config: string);
    connected: boolean;
    connect(): Promise<ConnectionPool>;
    close(): Promise<void>;
    request(): { query(text: string): Promise<QueryResult> };
  }
}
