export type CompanyId = number;

export interface HealthStatus {
  status: 'ok' | 'error';
  timestamp: string;
  uptime: number;
}

export interface ApiError {
  code: string;
  message: string;
}

// RBAC: permission actions map to operation_codes.code values.
// Legacy numeric op codes (YOPRN) were VIEW=10, ADD=20, DELETE=30,
// EDIT=40, DISCARD=50, RESTORE=60; the new schema uses named codes
// (VIEW, ADD, EDIT, DELETE, DISCARD, PRINT, APPROVE, REVERSE).
export const PERMISSION_ACTIONS = [
  'view',
  'add',
  'edit',
  'delete',
  'approve',
  'reverse',
  'discard',
  'print',
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const ACTION_TO_OPERATION_CODE: Record<PermissionAction, string> = {
  view: 'VIEW',
  add: 'ADD',
  edit: 'EDIT',
  delete: 'DELETE',
  approve: 'APPROVE',
  reverse: 'REVERSE',
  discard: 'DISCARD',
  print: 'PRINT',
};

// Legacy numeric privilege codes -> named operation codes (for ported SQL fns).
export const LEGACY_OP_CODE_TO_ACTION: Record<string, PermissionAction> = {
  '10': 'view',
  '20': 'add',
  '30': 'delete',
  '40': 'edit',
  '50': 'discard',
  '60': 'reverse',
};

export interface AuthUser {
  id: number;
  username: string;
  name: string | null;
  companyId: number;
  userTypeId: number | null;
  mustChangePassword?: boolean;
  totpEnabled?: boolean;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}
