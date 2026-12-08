export interface AuditLogTable {
  id: number;
  user_id: number;
  company_id: number;
  object_code: number;
  operation_code: number;
  occurred_at: Date;
  entity_key: number;
  description: string;
}

export interface Database {
  audit_log: AuditLogTable;
}
