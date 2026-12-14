import type { AuthUser } from '@vanguard/shared';

export interface LoginInput {
  username: string;
  password: string;
  companyId: number;
  totpCode?: string;
}

export interface LoginResponse {
  user: AuthUser;
}

export interface UserListItem {
  id: number;
  username: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  avatar: string | null;
  user_type_id: number | null;
  company_id: number;
  department_id: number | null;
  is_logged_in: boolean | null;
  status_id: number | null;
  account_status: string;
  force_password_reset: boolean;
  password_changed_at: string | null;
  totp_enabled: boolean;
  failed_login_attempts: number;
  locked_until: string | null;
  last_login_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  roles?: UserRole[];
  overrides?: UserOverride[];
}

export interface UserRole {
  id: number;
  name: string;
  slug: string;
  is_system: boolean;
}

export interface UserOverride {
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

export interface UserPatch {
  name?: string;
  email?: string | null;
  phone?: string | null;
  avatar?: string | null;
  status_id?: number;
}

export interface Role {
  id: number;
  company_id: number;
  name: string;
  slug: string;
  description: string | null;
  is_system: boolean;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  assigned_users?: number;
  permission_objects?: number;
  permissions?: RoleGrant[];
}

export interface RoleGrant {
  object_id: number;
  can_view: boolean;
  can_add: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_export: boolean;
  can_approve: boolean;
}

export interface MatrixObject {
  id: number;
  name: string | null;
  url: string | null;
  icon: string | null;
  module_id: number | null;
  module_name: string | null;
  module_sort: number | null;
  parent_id: number | null;
  sort_order: number | null;
}

export interface MatrixResponse {
  objects: MatrixObject[];
  roles: Role[];
}

export interface AuditLogEntry {
  id: number;
  user_id: number | null;
  username: string | null;
  user_name: string | null;
  object_id: number | null;
  object_name: string | null;
  operation_id: number | null;
  operation_name: string | null;
  entity_key: number | null;
  description: string | null;
  occurred_at: string | null;
  created_at: string;
}

export interface AuditLogPage {
  items: AuditLogEntry[];
  total: number;
  page: number;
  pageSize: number;
}

export interface UserSession {
  id: string;
  ip: string | null;
  user_agent: string | null;
  family_id: string;
  created_at: string;
  expires_at: string;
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
  credit_limit: string | null;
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

// ---- accounting core (vouchers / journals / ledger) ----

export interface VoucherItem {
  id: number;
  voucher_type_id: number | null;
  number: string | null;
  voucher_date: string | null;
  account_id: number | null;
  department_id: number | null;
  title: string | null;
  description: string | null;
  amount: string | null;
  cost_center_id: number | null;
  invoice_number: string | null;
  cheque_number: string | null;
  month: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface JournalEntryItem {
  id: number;
  voucher_type_id: number | null; // 11 debit leg, 12 credit leg
  pair_number: string | null;
  entry_date: string | null;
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
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SpecialJournalItem {
  id: number;
  entry_date: string | null;
  vendor_id: number | null;
  amount: string | null;
  due_date: string | null;
  paid_amount: string | null;
  paid_date: string | null;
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
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SpecialJournalPayment {
  id: number;
  special_journal_id: number;
  company_id: number;
  amount: string;
  payment_account_id: number;
  payment_date: string;
  description: string | null;
  status_id: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AgingParty {
  party_id: number | null;
  party_name: string | null;
  current: string;
  days_1_30: string;
  days_31_60: string;
  days_61_90: string;
  days_90_plus: string;
  total: string;
}

export interface AgingReport {
  as_of: string;
  voucher_type_id: number;
  parties: AgingParty[];
  totals: Omit<AgingParty, 'party_id' | 'party_name'>;
}

export interface OverdueRow {
  id: number;
  invoice_number: string | null;
  description: string | null;
  voucher_type_id: number;
  entry_date: string;
  due_date: string;
  amount: string;
  paid_amount: string | null;
  outstanding: string;
  party_id: number | null;
  party_name: string | null;
}

export interface CreditStatus {
  customer_id: number;
  credit_limit: string | null;
  open_receivables: number;
  available: number | null;
  exceeds_limit: boolean;
  projected_total: number | null;
}

export interface TrialBalanceRow {
  account_id: number;
  account_name: string;
  parent_type: number | null;
  debit: string;
  credit: string;
  net: string;
}

export interface AccountLedgerRow {
  entry_id: number;
  entry_date: string;
  pair_number: string | null;
  direction: string;
  amount: string;
  title: string | null;
  description: string | null;
  reference_type: string | null;
  running_balance: string;
}

export interface AccountingPeriod {
  id: number;
  company_id: number;
  year: number;
  month: number;
  status: string;
  closed_at: string | null;
  closed_by: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

// ---- inventory (items / supplies / stock) ----

export interface ItemItem {
  id: number;
  type: string | null;
  branch: string | null;
  size: string | null;
  material: string | null;
  process: string | null;
  quantity: number;
  reorder_level: number | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface SupplyItem {
  id: number;
  description: string | null;
  quantity: number | null;
  reorder_level: number | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StockMovement {
  id: string; // bigint identity
  company_id: number;
  item_id: number | null;
  supply_id: number | null;
  direction: 'in' | 'out';
  quantity: number;
  movement_date: string;
  reference_type: string | null;
  reference_id: number | null;
  notes: string | null;
  status_id: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface StockLevel {
  kind: 'item' | 'supply';
  id: number;
  label: string | null;
  on_hand: number;
  reorder_level: number | null;
}

// ---- sales pipeline ----

export interface PipelineLine {
  id: number;
  item_id: number;
  quantity: number | null;
  rate: string | null; // numeric -> string
  description: string | null;
}

export interface Quotation {
  id: number;
  customer_id: number;
  customer_reference: string | null;
  customer_reference_date: string | null;
  quotation_reference: string | null;
  quotation_reference_date: string | null;
  amount: string | null;
  payment_term_days: number | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  items?: PipelineLine[];
}

export interface SalesOrder {
  id: number;
  customer_id: number;
  customer_account: string | null;
  number: string | null;
  order_date: string | null;
  address: string | null;
  amount: string | null;
  delivery_date: string | null;
  quotation_id: number;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  items?: PipelineLine[];
  job_card_id?: number | null;
}

export interface JobCard {
  id: number;
  machine_id: number;
  vendor_id: number;
  print_job_id: number;
  sales_order_id: number | null;
  stage: JobStage;
  press_size: string | null;
  bulk_quantity: string | null;
  colors: number | null;
  sides: number | null;
  impressions: string | null;
  rate: string | null;
  total_amount: string | null;
  job_date: string | null;
  remarks: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface DeliveryChallan {
  id: number;
  number: string | null;
  challan_reference: string | null;
  challan_date: string | null;
  customer_id: number;
  sales_order_id: number;
  job_card_id: number | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  items?: PipelineLine[];
}

export interface Invoice {
  id: number;
  customer_id: number;
  number: string | null;
  invoice_date: string | null;
  amount: string | null;
  delivery_challan_id: number;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
  items?: PipelineLine[];
}

export type JobStage = 'design' | 'printing' | 'finishing' | 'delivery';

export interface BoardCard {
  id: number;
  stage: JobStage;
  status_id: number | null;
  job_name: string | null;
  order_number: string | null;
  customer_name: string | null;
  machine: string | null;
  start_date: string | null;
  end_date: string | null;
  bulk_quantity: string | null;
  impressions: string | null;
  total_amount: string | null;
  remarks: string | null;
  version: number;
}

export interface DelayReason {
  id: number;
  description: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobDelay {
  id: number;
  delay_date: string | null;
  delay_reason_id: number;
  job_card_id: number | null;
  machine_id: number;
  start_date: string | null;
  end_date: string | null;
  remarks: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
}

export interface AppNotification {
  id: number;
  company_id: number;
  type: 'deadline' | 'delayed' | 'low_stock';
  title: string;
  body: string | null;
  entity_type: string | null;
  entity_id: number | null;
  dedupe_key: string;
  read_at: string | null;
  created_at: string;
}

export interface DepartmentItem {
  id: number;
  acronym: string | null;
  name: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface EmployeeTypeItem {
  id: number;
  name: string | null;
  created_at: string;
}

export interface EmployeeItem {
  id: number;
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
  join_date: string | null;
  resign_date: string | null;
  default_shift_in: string | null;
  default_shift_out: string | null;
  weekly_hours: number | null;
  annual_leave_balance: number | null;
  casual_leave_balance: number | null;
  sick_leave_balance: number | null;
  total_leave_balance: number | null;
  department_name?: string | null;
  employee_type_name?: string | null;
  company_id: number;
  status_id: number | null;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface ShiftSlabItem {
  slab_date: string;
  shift_in: string | null;
  shift_out: string | null;
  weekly_hours: number | null;
  is_off_day: boolean | null;
  company_id: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface AttendanceItem {
  employee_id: number;
  attendance_date: string;
  punch_time: string;
  punch_type: number | null;
  employee_name?: string | null;
  employee_acronym?: string | null;
  company_id: number;
  version: number;
  created_at: string;
}

export interface EmployeeLoanItem {
  id: number;
  employee_id: number;
  employee_name?: string | null;
  employee_acronym?: string | null;
  principal: string;
  installment_amount: string;
  total_installments: number;
  paid_installments: number;
  remaining: string;
  loan_date: string;
  description: string | null;
  company_id: number;
  status_id: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PayrollRunItem {
  id: number;
  company_id: number;
  period_month: string;
  period_start: string;
  period_end: string;
  status_id: number;
  payment_account_id: number | null;
  pay_date: string | null;
  total_gross: string;
  total_net: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PayrollEntryItem {
  id: number;
  payroll_run_id: number;
  employee_id: number;
  employee_name?: string | null;
  employee_acronym?: string | null;
  basic: string;
  allowance: string;
  overtime_minutes: number;
  overtime_pay: string;
  gross: string;
  net: string;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface PayrollDetail {
  run: PayrollRunItem;
  entries: PayrollEntryItem[];
  account_name: string | null;
}

export interface WhatsAppTemplate {
  id: number;
  company_id: number;
  kind: 'payment_reminder' | 'delivery_reminder';
  name: string;
  body: string;
  is_active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface WhatsAppOptIn {
  id: number;
  name: string | null;
  acronym: string | null;
  contact: string | null;
  whatsapp_phone: string | null;
  whatsapp_opt_in: boolean;
  status_id: number | null;
}

export interface WhatsAppMessage {
  id: number;
  company_id: number;
  customer_id: number;
  template_id: number | null;
  kind: string;
  entity_type: string | null;
  entity_id: number | null;
  phone: string;
  body: string;
  dedupe_key: string;
  status: 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';
  attempts: number;
  last_error: string | null;
  provider_message_id: string | null;
  sent_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssistantIntent {
  id: string;
  label: string;
  examples: string[];
}

export interface AssistantCapabilities {
  intents: AssistantIntent[];
}

export interface AssistantAnswer {
  answer: string;
  intent: string | null;
  allowed: boolean;
  data?: unknown;
}
