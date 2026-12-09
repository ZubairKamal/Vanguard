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
