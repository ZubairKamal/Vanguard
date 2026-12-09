import type { AuthUser } from '@vanguard/shared';

export interface LoginInput {
  username: string;
  password: string;
  companyId: number;
}

export interface LoginResponse {
  user: AuthUser;
}

export interface UserListItem {
  id: number;
  username: string | null;
  name: string | null;
  user_type_id: number | null;
  company_id: number;
  department_id: number | null;
  is_logged_in: boolean | null;
  status_id: number | null;
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface UserPatch {
  name?: string;
  status_id?: number;
}

// ---- master data (accounts / customers / vendors) ----

export interface Paginated<T> {
  data: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface AccountItem {
  id: number;
  name: string | null;
  parent_type: number | null;
  description: string | null;
  is_debit_nature: boolean | null;
  balance: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface CustomerItem {
  id: number;
  acronym: string | null;
  title: string | null;
  name: string | null;
  address: string | null;
  contact: string | null;
  balance: string | null;
  term_days: number | null;
  gst_number: string | null;
  ntn_number: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface VendorItem {
  id: number;
  acronym: string | null;
  title: string | null;
  name: string | null;
  address: string | null;
  balance: string | null;
  term_days: number | null;
  rate: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export type AccountPatch = Partial<
  Pick<AccountItem, 'name' | 'parent_type' | 'description' | 'is_debit_nature' | 'status_id'>
>;
export type CustomerPatch = Partial<
  Pick<
    CustomerItem,
    | 'acronym'
    | 'title'
    | 'name'
    | 'address'
    | 'contact'
    | 'term_days'
    | 'gst_number'
    | 'ntn_number'
    | 'status_id'
  >
>;
export type VendorPatch = Partial<
  Pick<VendorItem, 'acronym' | 'title' | 'name' | 'address' | 'term_days' | 'rate' | 'status_id'>
>;
