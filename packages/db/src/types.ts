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
  parent_id: number | null;
  icon: string | null;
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
  credit_limit: string | null;
  whatsapp_opt_in: Generated<boolean>;
  whatsapp_phone: string | null;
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

export interface VoucherTable {
  id: number;
  voucher_type_id: number | null;
  number: string | null;
  big_number: string | null; // bigint -> node-pg returns string
  voucher_date: Date | null;
  account_id: number | null;
  department_id: number | null;
  title: string | null;
  description: string | null;
  amount: string | null; // numeric(19,4)
  cash_balance_after: string | null;
  bank_balance_after: string | null;
  cost_center_id: number | null;
  invoice_number: string | null;
  cheque_number: string | null;
  month: string | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface JournalEntryTable {
  id: number;
  voucher_type_id: number | null; // 11 = debit leg, 12 = credit leg
  pair_number: string | null;
  big_number: string | null;
  entry_date: Date | null;
  account_id: number | null;
  department_id: number | null;
  title: string | null;
  description: string | null;
  amount: string | null;
  month: string | null;
  company_id: number;
  vendor_id: number | null;
  employee_type_id: number | null;
  reference_type: string | null;
  reference_id: number | null;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SpecialJournalTable {
  id: number;
  entry_date: Date | null;
  vendor_id: number | null;
  amount: string | null;
  due_date: Date | null;
  paid_amount: string | null;
  paid_date: Date | null;
  invoice_number: string | null;
  department_id: number | null;
  account_id: number | null;
  description: string | null;
  voucher_type_id: number | null; // 11 payable, 12 receivable
  cost_center_id: number | null;
  customer_id: number | null;
  company_id: number;
  job_card_id: number | null;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SpecialJournalPaymentTable {
  id: Generated<number>;
  special_journal_id: number;
  company_id: number;
  amount: string;
  payment_account_id: number;
  payment_date: Date;
  description: string | null;
  status_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AccountBalanceTable {
  account_id: number;
  is_debit_balance: boolean | null;
  balance: string | null;
  company_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AccountingPeriodTable {
  id: Generated<number>;
  company_id: number;
  year: number;
  month: number;
  status: string;
  closed_at: Date | null;
  closed_by: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ItemTable {
  id: number;
  type: string | null;
  branch: string | null;
  size: string | null;
  material: string | null;
  process: string | null;
  quantity: Generated<number>; // system-maintained via stock_movements only
  reorder_level: number | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SupplyTable {
  id: number;
  description: string | null;
  quantity: number | null; // system-maintained via stock_movements only
  reorder_level: number | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface StockMovementTable {
  id: Generated<string>; // bigint identity -> string
  company_id: number;
  item_id: number | null;
  supply_id: number | null;
  direction: string; // 'in' | 'out'
  quantity: number;
  movement_date: Date;
  reference_type: string | null;
  reference_id: number | null;
  notes: string | null;
  status_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface VoucherTypeTable {
  id: number;
  company_id: number;
  description: string | null;
  acronym: string | null;
  number_counter: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface IdempotencyKeyTable {
  id: Generated<string>; // bigint identity -> string
  company_id: number;
  key: string;
  entity_type: string;
  entity_id: number;
  created_at: Generated<Date>;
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
  email: string | null;
  phone: string | null;
  force_password_reset: Generated<boolean>;
  password_changed_at: Date | null;
  totp_secret: string | null;
  totp_enabled: Generated<boolean>;
  account_status: Generated<string>;
  avatar: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RoleTable {
  id: Generated<number>;
  company_id: number;
  name: string;
  slug: string;
  description: string | null;
  is_system: Generated<boolean>;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface UserRoleTable {
  user_id: number;
  role_id: number;
  company_id: number;
}

export interface RolePermissionTable {
  role_id: number;
  object_id: number;
  can_view: Generated<boolean>;
  can_add: Generated<boolean>;
  can_edit: Generated<boolean>;
  can_delete: Generated<boolean>;
  can_export: Generated<boolean>;
  can_approve: Generated<boolean>;
}

export interface UserPermissionOverrideTable {
  user_id: number;
  object_id: number;
  company_id: number;
  can_view: boolean | null;
  can_add: boolean | null;
  can_edit: boolean | null;
  can_delete: boolean | null;
  can_export: boolean | null;
  can_approve: boolean | null;
}

export interface PasswordHistoryTable {
  id: Generated<number>;
  user_id: number;
  company_id: number;
  password_hash: string;
  created_at: Generated<Date>;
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

// ---- sales pipeline (migration 0012) ----------------------------------------

export interface QuotationTable {
  id: Generated<number>;
  customer_id: number;
  customer_reference: string | null;
  customer_reference_date: Date | null;
  quotation_reference: string | null;
  quotation_reference_date: Date | null;
  amount: string | null;
  payment_term_days: number | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface QuotationItemTable {
  id: Generated<number>;
  quotation_id: number;
  item_id: number;
  quantity: number | null;
  rate: string | null;
  description: string | null;
  version: Generated<number>;
  company_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SalesOrderTable {
  id: Generated<number>;
  customer_id: number;
  customer_account: string | null;
  number: string | null;
  order_date: Date | null;
  address: string | null;
  gst_amount: string | null;
  amount: string | null;
  delivery_date: Date | null;
  quotation_id: number;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface SalesOrderItemTable {
  id: Generated<number>;
  sales_order_id: number;
  item_id: number;
  quantity: number | null;
  rate: string | null;
  description: string | null;
  version: Generated<number>;
  company_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PrintJobTable {
  id: Generated<number>;
  description: string | null;
  job_type: string | null;
  vendor_id: number | null;
  company: string | null;
  board_size: string | null;
  press_size: string | null;
  cut_size: string | null;
  press_uploads: number | null;
  sheet_size: string | null;
  colors: number | null;
  sides: number | null;
  rate: string | null;
  status_id: number | null;
  version: Generated<number>;
  company_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface JobCardTable {
  id: Generated<number>;
  machine_id: number;
  vendor_id: number;
  invoice_id: number | null;
  company: string | null;
  print_job_id: number;
  press_size: string | null;
  press_quantity: string | null;
  cut_size: string | null;
  cut_quantity: string | null;
  bulk_quantity: string | null;
  colors: number | null;
  sides: number | null;
  impressions: string | null;
  rate: string | null;
  job_date: Date | null;
  start_date: Date | null;
  end_date: Date | null;
  makeready_1: number | null;
  makeready_2: number | null;
  customer_size: string | null;
  component_c_amount: string | null;
  component_p_amount: string | null;
  component_d_amount: string | null;
  component_s_amount: string | null;
  component_u_amount: string | null;
  component_l_amount: string | null;
  component_t_amount: string | null;
  total_amount: string | null;
  remarks: string | null;
  sales_order_id: number | null;
  stage: Generated<'design' | 'printing' | 'finishing' | 'delivery'>;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DeliveryChallanTable {
  id: Generated<number>;
  challan_reference: string | null;
  number: string | null;
  challan_date: Date | null;
  customer_id: number;
  sales_order_id: number;
  job_card_id: number | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DeliveryChallanItemTable {
  id: Generated<number>;
  delivery_challan_id: number;
  item_id: number;
  quantity: number | null;
  rate: string | null;
  description: string | null;
  version: Generated<number>;
  company_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface InvoiceTable {
  id: Generated<number>;
  customer_id: number;
  number: string | null;
  invoice_date: Date | null;
  gst_amount: string | null;
  amount: string | null;
  delivery_challan_id: number;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface InvoiceItemTable {
  id: Generated<number>;
  invoice_id: number;
  item_id: number;
  quantity: number | null;
  rate: string | null;
  description: string | null;
  version: Generated<number>;
  company_id: number;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface MachineTable {
  id: number;
  acronym: string | null;
  name: string | null;
  company_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface DelayReasonTable {
  id: Generated<number>;
  description: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface JobDelayTable {
  id: Generated<number>;
  delay_date: Date | null;
  delay_reason_id: number;
  job_card_id: number | null;
  machine_id: number;
  start_date: Date | null;
  end_date: Date | null;
  remarks: string | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface NotificationTable {
  id: Generated<number>;
  company_id: number;
  type: 'deadline' | 'delayed' | 'low_stock';
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: number | null;
  dedupe_key: string;
  read_at: Date | null;
  created_at: Generated<Date>;
}

export interface DepartmentTable {
  id: number;
  acronym: string | null;
  name: string | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface EmployeeTypeTable {
  id: number;
  name: string | null;
  created_at: Generated<Date>;
}

export interface EmployeeTable {
  id: Generated<number>;
  acronym: string | null;
  title: string | null;
  name: string | null;
  father_name: string | null;
  designation_id: number | null;
  ojds: string | null;
  employee_type_id: number | null;
  department_id: number | null;
  monthly_salary: string | null;
  overtime_factor: string | null;
  allowance: number | null;
  nic_number: string | null;
  address: string | null;
  contact: string | null;
  qualification: string | null;
  join_date: Date | null;
  resign_date: Date | null;
  default_shift_in: Date | null;
  default_shift_out: Date | null;
  weekly_hours: number | null;
  annual_leave_balance: number | null;
  casual_leave_balance: number | null;
  sick_leave_balance: number | null;
  total_leave_balance: number | null;
  company_id: number;
  status_id: number | null;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ShiftSlabTable {
  slab_date: Date;
  shift_in: Date | null;
  shift_out: Date | null;
  weekly_hours: number | null;
  is_off_day: boolean | null;
  company_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface AttendanceTable {
  employee_id: number;
  attendance_date: Date;
  punch_time: Date;
  punch_type: number | null;
  company_id: number;
  version: Generated<number>;
  created_at: Generated<Date>;
}

export interface EmployeeLoanTable {
  id: Generated<number>;
  employee_id: number;
  company_id: number;
  principal: string;
  installment_amount: string;
  total_installments: number;
  paid_installments: Generated<number>;
  remaining: string;
  loan_date: Date;
  description: string | null;
  status_id: Generated<number>;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PayrollRunTable {
  id: Generated<number>;
  company_id: number;
  period_month: Date;
  period_start: Date;
  period_end: Date;
  status_id: number;
  payment_account_id: number | null;
  pay_date: Date | null;
  total_gross: string;
  total_net: string;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface PayrollEntryTable {
  id: Generated<number>;
  payroll_run_id: number;
  employee_id: number;
  company_id: number;
  basic: string;
  allowance: string;
  overtime_minutes: Generated<number>;
  overtime_pay: string;
  gross: string;
  net: string;
  version: Generated<number>;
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
export type VoucherRow = Selectable<VoucherTable>;
export type JournalEntryRow = Selectable<JournalEntryTable>;
export type SpecialJournalRow = Selectable<SpecialJournalTable>;
export type SpecialJournalPaymentRow = Selectable<SpecialJournalPaymentTable>;
export type AccountBalanceRow = Selectable<AccountBalanceTable>;
export type AccountingPeriodRow = Selectable<AccountingPeriodTable>;
export type ItemRow = Selectable<ItemTable>;
export type SupplyRow = Selectable<SupplyTable>;
export type StockMovementRow = Selectable<StockMovementTable>;
export type QuotationRow = Selectable<QuotationTable>;
export type QuotationItemRow = Selectable<QuotationItemTable>;
export type SalesOrderRow = Selectable<SalesOrderTable>;
export type SalesOrderItemRow = Selectable<SalesOrderItemTable>;
export type PrintJobRow = Selectable<PrintJobTable>;
export type JobCardRow = Selectable<JobCardTable>;
export type DeliveryChallanRow = Selectable<DeliveryChallanTable>;
export type DeliveryChallanItemRow = Selectable<DeliveryChallanItemTable>;
export type InvoiceRow = Selectable<InvoiceTable>;
export type InvoiceItemRow = Selectable<InvoiceItemTable>;
export type MachineRow = Selectable<MachineTable>;
export type VoucherTypeRow = Selectable<VoucherTypeTable>;
export type IdempotencyKeyRow = Selectable<IdempotencyKeyTable>;
export type CustomerRow = Selectable<CustomerTable>;
export type VendorRow = Selectable<VendorTable>;
export type UserRow = Selectable<UserTable>;
export type UserPrivilegeRow = Selectable<UserPrivilegeTable>;
export type UserModuleRow = Selectable<UserModuleTable>;
export type UserLogRow = Selectable<UserLogTable>;
export type AuthRefreshTokenRow = Selectable<AuthRefreshTokenTable>;
export type DelayReasonRow = Selectable<DelayReasonTable>;
export type JobDelayRow = Selectable<JobDelayTable>;
export type NotificationRow = Selectable<NotificationTable>;
export type WhatsAppTemplateRow = Selectable<WhatsAppTemplateTable>;
export type WhatsAppMessageRow = Selectable<WhatsAppMessageTable>;

export interface WhatsAppTemplateTable {
  id: Generated<number>;
  company_id: number;
  kind: 'payment_reminder' | 'delivery_reminder';
  name: string;
  body: string;
  is_active: Generated<boolean>;
  version: Generated<number>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface WhatsAppMessageTable {
  id: Generated<number>;
  company_id: number;
  customer_id: number;
  template_id: number | null;
  kind: string;
  entity_type: string | null;
  entity_id: number | null;
  phone: string;
  body: string;
  dedupe_key: string;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'skipped'>;
  attempts: Generated<number>;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: Date | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}
export type DepartmentRow = Selectable<DepartmentTable>;
export type EmployeeTypeRow = Selectable<EmployeeTypeTable>;
export type EmployeeRow = Selectable<EmployeeTable>;
export type ShiftSlabRow = Selectable<ShiftSlabTable>;
export type AttendanceRow = Selectable<AttendanceTable>;
export type EmployeeLoanRow = Selectable<EmployeeLoanTable>;
export type PayrollRunRow = Selectable<PayrollRunTable>;
export type PayrollEntryRow = Selectable<PayrollEntryTable>;
export type RoleRow = Selectable<RoleTable>;
export type UserRoleRow = Selectable<UserRoleTable>;
export type RolePermissionRow = Selectable<RolePermissionTable>;
export type UserPermissionOverrideRow = Selectable<UserPermissionOverrideTable>;
export type PasswordHistoryRow = Selectable<PasswordHistoryTable>;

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
  vouchers: VoucherTable;
  voucher_types: VoucherTypeTable;
  journal_entries: JournalEntryTable;
  special_journals: SpecialJournalTable;
  special_journal_payments: SpecialJournalPaymentTable;
  account_balances: AccountBalanceTable;
  accounting_periods: AccountingPeriodTable;
  idempotency_keys: IdempotencyKeyTable;
  items: ItemTable;
  supplies: SupplyTable;
  stock_movements: StockMovementTable;
  quotations: QuotationTable;
  quotation_items: QuotationItemTable;
  sales_orders: SalesOrderTable;
  sales_order_items: SalesOrderItemTable;
  print_jobs: PrintJobTable;
  job_cards: JobCardTable;
  delivery_challans: DeliveryChallanTable;
  delivery_challan_items: DeliveryChallanItemTable;
  invoices: InvoiceTable;
  invoice_items: InvoiceItemTable;
  machines: MachineTable;
  delay_reasons: DelayReasonTable;
  job_delays: JobDelayTable;
  notifications: NotificationTable;
  departments: DepartmentTable;
  employee_types: EmployeeTypeTable;
  employees: EmployeeTable;
  shift_slabs: ShiftSlabTable;
  attendance: AttendanceTable;
  employee_loans: EmployeeLoanTable;
  payroll_runs: PayrollRunTable;
  payroll_entries: PayrollEntryTable;
  whatsapp_templates: WhatsAppTemplateTable;
  whatsapp_messages: WhatsAppMessageTable;
  roles: RoleTable;
  user_roles: UserRoleTable;
  role_permissions: RolePermissionTable;
  user_permission_overrides: UserPermissionOverrideTable;
  password_history: PasswordHistoryTable;
}
