// Kysely table types for the tables used by the API so far.
// Generated column names follow docs/db/mapping.md (snake_case port of legacy).
// Columns with database defaults are wrapped in Generated<> so inserts may omit them.

import type { Generated, Selectable } from 'kysely';

export interface CompanyTable {
  id: number;
  name: string;
  gst_number: string | null;
  ntn_number: string | null;
  address: string | null;
  contact: string | null;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ModuleTable {
  id: number;
  name: string | null;
  sort_order: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ObjectTable {
  id: number;
  name: string | null;
  description: string | null;
  url: string | null;
  module_id: number | null;
  node_type: number | null;
  node_description: string | null;
  sort_order: number | null;
  status_id: number | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OperationTable {
  id: number;
  name: string;
  description: string;
  status_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OperationCodeTable {
  code: string;
  description: string;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AccountTable {
  id: number; // legacy INACCODE — manual chart-of-accounts code, global PK
  name: string | null;
  parent_type: number | null; // legacy INACPRNT: nature group 1-7
  description: string | null;
  is_debit_nature: boolean | null;
  balance: string | null; // numeric(19,4) -> node-pg returns string
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface CustomerTable {
  id: Generated<number>;
  acronym: string | null; // legacy VCVNACRN ('REC' customer / 'PAY' payee)
  title: string | null;
  name: string | null;
  address: string | null;
  contact: string | null;
  balance: string | null; // numeric(19,4)
  term_days: number | null;
  gst_number: string | null;
  ntn_number: string | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface VendorTable {
  id: Generated<number>;
  acronym: string | null;
  title: string | null;
  name: string | null;
  address: string | null;
  balance: string | null; // numeric(19,4)
  term_days: number | null;
  rate: string | null; // numeric(19,4)
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserTable {
  id: number;
  username: string | null;
  name: string | null;
  password_hash: string | null;
  user_type_id: number | null;
  company_id: number;
  department_id: number | null;
  is_logged_in: boolean | null;
  default_object_id: number | null;
  status_id: number | null;
  version: Generated<number>;
  failed_login_attempts: Generated<number>;
  locked_until: Date | null;
  last_login_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserPrivilegeTable {
  id: string; // bigint -> node-pg returns int8 as string
  user_id: number;
  company_id: number;
  object_id: number;
  operation_code: string | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserModuleTable {
  id: Generated<string>; // bigint identity -> string
  user_id: number | null;
  company_id: number;
  module_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserLogTable {
  id: Generated<number>;
  user_id: number;
  company_id: number;
  object_id: number;
  operation_id: number;
  occurred_at: Date | null;
  entity_key: number;
  description: string | null;
  before_state: unknown;
  after_state: unknown;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AuthRefreshTokenTable {
  id: Generated<string>; // uuid default gen_random_uuid()
  user_id: number;
  company_id: number;
  token_hash: string;
  family_id: string;
  expires_at: Date;
  revoked_at: Date | null;
  replaced_by: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

// Row shapes as returned by SELECTs (Generated columns resolved to plain types).
export type CompanyRow = Selectable<CompanyTable>;
export type ModuleRow = Selectable<ModuleTable>;
export type ObjectRow = Selectable<ObjectTable>;
export type OperationRow = Selectable<OperationTable>;
export type OperationCodeRow = Selectable<OperationCodeTable>;
export type AccountRow = Selectable<AccountTable>;
export type CustomerRow = Selectable<CustomerTable>;
export type VendorRow = Selectable<VendorTable>;
export type UserRow = Selectable<UserTable>;
export type UserPrivilegeRow = Selectable<UserPrivilegeTable>;
export type UserModuleRow = Selectable<UserModuleTable>;
export type UserLogRow = Selectable<UserLogTable>;
export type AuthRefreshTokenRow = Selectable<AuthRefreshTokenTable>;

export interface Database {
  companies: CompanyTable;
  modules: ModuleTable;
  objects: ObjectTable;
  operations: OperationTable;
  operation_codes: OperationCodeTable;
  users: UserTable;
  user_privileges: UserPrivilegeTable;
  user_modules: UserModuleTable;
  user_logs: UserLogTable;
  auth_refresh_tokens: AuthRefreshTokenTable;
  accounts: AccountTable;
  customers: CustomerTable;
  vendors: VendorTable;
}
