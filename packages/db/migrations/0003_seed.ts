import { sql, type Kysely } from 'kysely';

// Fake seed data for local development. IDs mirror the legacy system's
// hardcoded accounts/cost centers where known (see docs/spec).
export const SEED_STATEMENTS = [
  // companies
  `insert into companies (id, name, gst_number, ntn_number, address, contact) values
    (1, 'Vision Enterprises', 'GST-001', 'NTN-001', 'Main Office', '0300-0000001'),
    (2, 'Vision Retail', 'GST-002', 'NTN-002', 'Branch Office', '0300-0000002')`,

  // statuses (legacy YSTTS codes)
  `insert into statuses (id, description) values
    (10, 'Entered'), (20, 'Approved'), (30, 'Edited'), (40, 'Discarded'),
    (50, 'Paid'), (60, 'Temp Cleared'), (70, 'Reversed'), (80, 'Receivable Generated')`,

  // modules / features / objects / operations (minimal menu skeleton)
  `insert into modules (id, name, sort_order) values
    (1, 'Accounts', 1), (2, 'Sales', 2), (3, 'Inventory', 3),
    (4, 'Production', 4), (5, 'HR', 5), (6, 'Security', 6)`,
  `insert into features (id, name, parent_name, module_id, is_menu_item, sort_order) values
    (1, 'Dashboard', null, 1, true, 1),
    (2, 'Vouchers', null, 1, true, 2),
    (3, 'Journal', null, 1, true, 3),
    (4, 'Quotations', null, 2, true, 1),
    (5, 'Sales Orders', null, 2, true, 2),
    (6, 'Delivery Challans', null, 2, true, 3),
    (7, 'Invoices', null, 2, true, 4),
    (8, 'Inventory Orders', null, 3, true, 1),
    (9, 'Job Cards', null, 4, true, 1),
    (10, 'Employees', null, 5, true, 1),
    (11, 'Users', null, 6, true, 1)`,
  `insert into objects (id, name, description, url, module_id, node_type, sort_order, status_id) values
    (1, 'Dashboard', 'Dashboard screen', 'Dashboard', 1, 1, 1, 10),
    (70, 'Account Restore', 'ACCHD restore', 'AcchdRestore', 1, 1, 2, 10),
    (130, 'Inventory', 'INVTY/INVOR', 'Invty', 3, 1, 1, 10),
    (310, 'Quotations', 'QUOTN', 'Quotn', 2, 1, 1, 10),
    (320, 'Quotation Items', 'QITEM', 'Qitem', 2, 1, 2, 10),
    (360, 'Delivery Challans', 'DCHLN', 'Dchln', 2, 1, 3, 10),
    (370, 'Challan Items', 'DITEM', 'Ditem', 2, 1, 4, 10),
    (390, 'Invoices', 'INVCE', 'Invce', 2, 1, 5, 10),
    (400, 'Sales Orders', 'PORDR', 'Pordr', 2, 1, 6, 10),
    (420, 'Invoice Items', 'IITEM', 'Iitem', 2, 1, 7, 10),
    (540, 'Job Cards', 'JCARD', 'Jcard', 4, 1, 1, 10),
    (560, 'Employees', 'EMPly', 'Emply', 5, 1, 1, 10),
    (570, 'Employee Slabs', 'EMSLB', 'Emslb', 5, 1, 2, 10),
    (580, 'Attendance', 'ATTND', 'Attnd', 5, 1, 3, 10),
    (590, 'Print Jobs', 'PRJOB', 'Prjob', 4, 1, 2, 10)`,
  `insert into operations (id, name, description, status_id) values
    (1, 'View', 'Read-only access', 10),
    (2, 'Add', 'Create records', 10),
    (3, 'Edit', 'Modify records', 10),
    (4, 'Delete', 'Delete records', 10),
    (5, 'Discard', 'Discard records', 10),
    (6, 'Print', 'Print reports', 10),
    (7, 'Approve', 'Approve records', 10),
    (8, 'Reverse', 'Reverse entries', 10)`,
  `insert into operation_codes (code, description) values
    ('VIEW', 'View'), ('ADD', 'Add'), ('EDIT', 'Edit'), ('DELETE', 'Delete'),
    ('DISCARD', 'Discard'), ('PRINT', 'Print'), ('APPROVE', 'Approve'), ('REVERSE', 'Reverse')`,
  `insert into user_types (id, name, module_list) values
    (1, 'Administrator', '1,2,3,4,5,6'),
    (2, 'Accountant', '1'),
    (3, 'Sales', '2,3'),
    (4, 'Production', '4'),
    (5, 'HR', '5')`,

  // departments
  `insert into departments (id, acronym, name, company_id, status_id) values
    (1, 'ADM', 'Administration', 1, 10),
    (2, 'PRD', 'Production', 1, 10),
    (3, 'SALES', 'Sales', 1, 10),
    (170, 'GEN', 'General', 1, 10)`,

  // chart of accounts — hardcoded codes from the legacy system
  `insert into accounts (id, name, parent_type, is_debit_nature, company_id, status_id) values
    (100, 'Cash in Hand', 2, true, 1, 10),
    (101, 'Petty Cash', 2, true, 1, 10),
    (110, 'Bank - Main', 2, true, 1, 10),
    (120, 'Accounts Receivable', 4, true, 1, 10),
    (200, 'Accounts Payable', 1, false, 1, 10),
    (300, 'Sales Revenue', 1, false, 1, 10),
    (301, 'Printing Income', 1, false, 1, 10),
    (310, 'Other Income', 1, false, 1, 10),
    (400, 'Printing Expense', 2, true, 1, 10),
    (401, 'Printing Income Contra', 2, true, 1, 10),
    (410, 'Salaries Expense', 2, true, 1, 10),
    (411, 'Utility Expense', 2, true, 1, 10),
    (412, 'Rent Expense', 2, true, 1, 10),
    (413, 'Zakat & Fitr Donation', 2, true, 1, 10),
    (500, 'Cost of Goods Sold', 2, true, 1, 10),
    (510, 'Freight Expense', 2, true, 1, 10),
    (520, 'Stationery Expense', 2, true, 1, 10),
    (530, 'Repairs Expense', 2, true, 1, 10),
    (540, 'Loss on Disposal', 2, true, 1, 10),
    (550, 'Miscellaneous Expense', 2, true, 1, 10),
    (560, 'Store Expense', 2, true, 1, 10),
    (563, 'Prepaid Expense', 2, true, 1, 10),
    (564, 'Store Expense Clearing', 2, true, 1, 10),
    (600, 'Opening Balance Equity', 1, false, 1, 10),
    (700, 'Retained Earnings', 1, false, 1, 10)`,

  // cost centers — 90/100 used by ZF/NZF fund adjustment
  `insert into cost_centers (id, acronym, name, opening_cash, cash_balance, opening_bank, bank_balance, company_id, status_id) values
    (1, 'HO', 'Head Office', 50000, 50000, 200000, 200000, 1, 10),
    (90, 'ZF', 'Zakat Fund', 0, 0, 0, 0, 1, 10),
    (100, 'NZF', 'Non-Zakat Fund', 0, 0, 0, 0, 1, 10)`,

  // voucher types (legacy VCTYP codes: 1-4 TRANS, 7 GJ, 11/12 SPJNL/INVTY)
  `insert into voucher_types (id, company_id, description, acronym, number_counter) values
    (1, 1, 'Cash Payment', 'CP', 0),
    (2, 1, 'Cash Receipt', 'CR', 0),
    (3, 1, 'Bank Payment', 'BP', 0),
    (4, 1, 'Bank Receipt', 'BR', 0),
    (7, 1, 'General Journal', 'GJ', 0),
    (11, 1, 'Payable / Stock Receipt', 'PAY', 0),
    (12, 1, 'Receivable / Stock Issue', 'REC', 0),
    (1, 2, 'Cash Payment', 'CP', 0),
    (2, 2, 'Cash Receipt', 'CR', 0),
    (7, 2, 'General Journal', 'GJ', 0)`,

  // delay reasons, employee types, machines
  `insert into delay_reasons (id, description) values
    (1, 'Machine Breakdown'), (2, 'Power Outage'), (3, 'Material Shortage'),
    (4, 'Operator Break'), (5, 'Maintenance')`,
  `insert into employee_types (id, name) values
    (1, 'Permanent'), (2, 'Contract'), (3, 'Daily Wage')`,
  `insert into machines (id, acronym, name, company_id) values
    (10, 'SORM', 'Sheetfed Offset - RM', 1),
    (20, 'SORK', 'Sheetfed Offset - RK', 1),
    (30, 'DIGI', 'Digital Press', 1)`,

  // items
  `insert into items (id, type, branch, size, material, process, company_id, status_id) values
    (1, 'Visiting Card', 'Standard', '90x55mm', '300gsm Art Card', 'Single Side Color', 1, 10),
    (2, 'Letterhead', 'Standard', 'A4', '80gsm Bond', 'Single Side B/W', 1, 10),
    (3, 'Flyer', 'A5', 'A5', '130gsm Gloss', 'Both Side Color', 1, 10),
    (4, 'Booklet', 'Saddle Stitch', 'A5', '80gsm Bond', 'Both Side B/W', 1, 10)`,

  // customers & vendors
  `insert into customers (id, acronym, title, name, address, contact, balance, term_days, company_id, status_id) values
    (1, 'REC', 'Mr', 'Al-Noor Traders', 'Main Market, Lahore', '0300-1111111', 0, 30, 1, 10),
    (2, 'REC', 'Ms', 'City Enterprises', 'Industrial Area, Karachi', '0300-2222222', 0, 15, 1, 10),
    (3, 'REC', 'Dr', 'City Clinic', 'DHA Phase 5, Lahore', '0300-3333333', 0, 30, 1, 10)`,
  `insert into vendors (id, acronym, title, name, address, balance, term_days, rate, company_id, status_id) values
    (1, 'PAY', 'Mr', 'Paper House', 'Paper Market, Lahore', 0, 30, 0, 1, 10),
    (2, 'PAY', 'Mr', 'Ink & Supplies Co', 'Import Zone, Karachi', 0, 15, 0, 1, 10),
    (3, 'REC', 'Mr', 'Al-Noor Traders', 'Main Market, Lahore', 0, 30, 0, 1, 10)`,

  // supplies
  `insert into supplies (id, description, quantity, company_id, status_id) values
    (1, 'A4 Bond 80gsm (ream)', 500, 1, 10),
    (2, 'Art Card 300gsm (ream)', 300, 1, 10),
    (3, 'CMYK Ink Set', 25, 1, 10),
    (4, 'Plate 20x24', 40, 1, 10)`,

  // print job template + job cards
  `insert into print_jobs (id, description, job_type, company, board_size, press_size, cut_size, press_uploads, sheet_size, colors, sides, rate, company_id, status_id) values
    (1, 'Standard Visiting Card', 'VC', 'Vision', '20x30', '20x30', '90x55', 2, 'SRA3', 4, 2, 350.00, 1, 10),
    (2, 'Letterhead A4', 'LH', 'Vision', '20x30', '20x30', 'A4', 1, 'SRA3', 1, 1, 500.00, 1, 10)`,
  `insert into job_cards (id, machine_id, vendor_id, company, print_job_id, press_size, press_quantity, cut_size, cut_quantity, bulk_quantity, colors, sides, impressions, rate, job_date, total_amount, remarks, company_id, status_id) values
    (1, 10, 3, 'Al-Noor Traders', 1, '20x30', 500, '90x55', 5000, 5000, 4, 2, 40000, 0.35, now(), 14000.00, 'Urgent order', 1, 10),
    (2, 20, 1, 'City Clinic', 2, '20x30', 200, 'A4', 2000, 2000, 1, 1, 2000, 0.50, now(), 1000.00, null, 1, 10)`,

  // employees + attendance + shift slabs
  `insert into employees (id, acronym, title, name, father_name, department_id, employee_type_id, monthly_salary, overtime_factor, allowance, join_date, weekly_hours, company_id, status_id) values
    (1, 'EMP001', 'Mr', 'Ahmed Khan', 'Muhammad Khan', 1, 1, 60000, 1.5, 5000, '2020-01-15', 9, 1, 10),
    (2, 'EMP002', 'Ms', 'Fatima Noor', 'Abdul Noor', 2, 1, 55000, 1.5, 4000, '2021-06-01', 9, 1, 10),
    (3, 'EMP003', 'Mr', 'Usman Ali', 'Ghulam Ali', 3, 2, 45000, 1.5, 3000, '2022-03-10', 9, 1, 10)`,
  `insert into shift_slabs (slab_date, shift_in, shift_out, weekly_hours, is_off_day, company_id) values
    (current_date, current_date + interval '9 hours', current_date + interval '18 hours', 9, false, 1),
    (current_date + 1, current_date + 1 + interval '9 hours', current_date + 1 + interval '18 hours', 9, false, 1),
    (current_date + 6, current_date + 6 + interval '9 hours', current_date + 6 + interval '13 hours', 4, true, 1)`,
  `insert into attendance (employee_id, attendance_date, punch_time, punch_type, company_id) values
    (1, current_date, current_date + interval '9 hours', 1, 1),
    (1, current_date, current_date + interval '18 hours 15 minutes', 2, 1),
    (2, current_date, current_date + interval '8 hours 55 minutes', 1, 1),
    (2, current_date, current_date + interval '18 hours', 2, 1),
    (3, current_date, current_date + interval '9 hours 5 minutes', 1, 1),
    (3, current_date, current_date + interval '17 hours 30 minutes', 2, 1)`,

  // sales cycle: quotation -> sales order -> challan -> invoice (+items)
  `insert into quotations (id, customer_id, customer_reference, quotation_reference, amount, payment_term_days, company_id, status_id) values
    (1, 1, 'PO-1001', 'QT-2024-001', 15000.00, 30, 1, 10)`,
  `insert into quotation_items (quotation_id, item_id, quantity, rate, description, company_id) values
    (1, 1, 5000, 2.50, 'Visiting cards 90x55 300gsm dual side', 1),
    (1, 3, 1000, 5.00, 'Flyers A5 130gsm gloss', 1)`,
  `insert into sales_orders (id, customer_id, customer_account, number, order_date, amount, gst_amount, delivery_date, quotation_id, company_id, status_id) values
    (1, 1, 'REC', 'SO-2024-001', now(), 15000.00, 0, now() + interval '7 days', 1, 1, 10)`,
  `insert into sales_order_items (sales_order_id, item_id, quantity, rate, description, company_id) values
    (1, 1, 5000, 2.50, 'Visiting cards 90x55 300gsm dual side -- auto generated', 1),
    (1, 3, 1000, 5.00, 'Flyers A5 130gsm gloss -- auto generated', 1)`,
  `insert into delivery_challans (id, challan_reference, number, challan_date, customer_id, sales_order_id, company_id, status_id) values
    (1, 'DC-2024-001', 'DC-001', now(), 1, 1, 1, 10)`,
  `insert into delivery_challan_items (delivery_challan_id, item_id, quantity, rate, description, company_id) values
    (1, 1, 5000, 2.50, 'Visiting cards 90x55 300gsm dual side -- auto generated', 1),
    (1, 3, 1000, 5.00, 'Flyers A5 130gsm gloss -- auto generated', 1)`,
  `insert into invoices (id, customer_id, number, invoice_date, gst_amount, amount, delivery_challan_id, company_id, status_id) values
    (1, 1, 'INV-2024-001', now(), 0, 15000.00, 1, 1, 10)`,
  `insert into invoice_items (invoice_id, item_id, quantity, rate, description, company_id) values
    (1, 1, 5000, 2.50, 'Visiting cards 90x55 300gsm dual side -- auto generated', 1),
    (1, 3, 1000, 5.00, 'Flyers A5 130gsm gloss -- auto generated', 1)`,

  // inventory order + transaction
  `insert into inventory_orders (id, voucher_type_id, order_date, invoice_number, title, description, department_id, amount, company_id, status_id) values
    (1, 11, now(), 'INV-2024-001', 'Stock Receipt', 'Material received against PO', 170, 8000.00, 1, 10)`,
  `insert into inventory_transactions (id, inventory_order_id, supply_id, voucher_type_id, transaction_date, title, description, department_id, quantity, rate, company_id, status_id) values
    (1, 1, 1, 11, now(), 'Stock Receipt', 'A4 Bond 80gsm (ream)', 170, 500, 16.00, 1, 10)`,

  // journal entries: balanced pair DR expense / CR cash (type 7 GJ)
  `insert into journal_entries (id, voucher_type_id, pair_number, entry_date, account_id, department_id, title, description, amount, month, company_id, status_id) values
    (1, 7, 'GJ-2024-001', now(), 411, 1, 'Utility Bill', 'Electricity bill January', 5000.00, '2024-01', 1, 10),
    (2, 7, 'GJ-2024-001', now(), 100, 1, 'Utility Bill', 'Electricity bill January', 5000.00, '2024-01', 1, 10)`,

  // vouchers: cash payment + receipt
  `insert into vouchers (id, voucher_type_id, number, voucher_date, account_id, department_id, title, description, amount, cost_center_id, company_id, status_id) values
    (1, 1, 'CP-2024-001', now(), 411, 1, 'Petty Expense', 'Office supplies', 2500.00, 1, 1, 10),
    (2, 2, 'CR-2024-001', now(), 120, 3, 'Customer Receipt', 'Al-Noor Traders INV-2024-001', 15000.00, 1, 1, 10)`,

  // special journals: payable + receivable
  `insert into special_journals (id, entry_date, vendor_id, amount, due_date, invoice_number, department_id, account_id, description, voucher_type_id, cost_center_id, company_id, status_id) values
    (1, now(), 1, 25000.00, now() + interval '30 days', 'PH-100', 1, 200, 'Paper purchase payable', 11, 1, 1, 10),
    (2, now(), 3, 15000.00, now() + interval '30 days', 'INV-2024-001', 3, 120, 'Al-Noor receivable', 12, 1, 1, 10)`,

  // temp vouchers
  `insert into temp_vouchers (id, number, voucher_date, account_id, department_id, title, description, amount, cost_center_id, company_id, status_id) values
    (1, 'TMP-2024-001', now(), 411, 1, 'Advance to Staff', 'Ahmed Khan advance', 10000.00, 1, 1, 10)`,

  // titles + title items
  `insert into titles (id, description, company_id) values
    (1, 'Mr', 1), (2, 'Ms', 1), (3, 'Dr', 1)`,
  `insert into title_items (id, name, company_id) values
    (1, 'Mr', 1), (2, 'Ms', 1), (3, 'Dr', 1), (4, 'Mrs', 1)`,

  // users: admin (id 10/1 mirrors legacy superuser) + staff
  // password_hash is argon2id of 'ChangeMe123!' (dev-only seed credential)
  `insert into users (id, username, name, password_hash, user_type_id, company_id, department_id, is_logged_in, status_id) values
    (10, 'admin', 'System Administrator', '$argon2id$v=19$m=65536,t=3,p=4$cda2IIszHpxMiDyX5rdblA$7VUwUFi61LoYr8JQZw0xv9Qe2Rw5SpvrjCHFz6FNGQ4', 1, 1, 1, false, 10),
    (11, 'accountant', 'Accounts User', '$argon2id$v=19$m=65536,t=3,p=4$cda2IIszHpxMiDyX5rdblA$7VUwUFi61LoYr8JQZw0xv9Qe2Rw5SpvrjCHFz6FNGQ4', 2, 1, 1, false, 10),
    (12, 'sales', 'Sales User', '$argon2id$v=19$m=65536,t=3,p=4$cda2IIszHpxMiDyX5rdblA$7VUwUFi61LoYr8JQZw0xv9Qe2Rw5SpvrjCHFz6FNGQ4', 3, 1, 3, false, 10)`,

  // privileges: admin gets all operations on all objects
  `insert into user_privileges (id, user_id, company_id, object_id, operation_code)
    select 1000 + o.id * 10 + op.id, 10, 1, o.id, oc.code
    from objects o
    cross join (select 1 as n union all select 2 union all select 3 union all select 4
                union all select 5 union all select 6 union all select 7 union all select 8) op(id)
    join operation_codes oc on oc.code = (array['VIEW','ADD','EDIT','DELETE','DISCARD','PRINT','APPROVE','REVERSE'])[op.id]`,

  // user modules
  `insert into user_modules (id, user_id, company_id, module_id) values
    (1, 10, 1, 1), (2, 10, 1, 2), (3, 10, 1, 3), (4, 10, 1, 4), (5, 10, 1, 5), (6, 10, 1, 6),
    (7, 11, 1, 1), (8, 12, 1, 2), (9, 12, 1, 3)`,

  // privilege matrix sample: Quotation object allows VIEW/ADD/EDIT/DELETE/DISCARD/PRINT
  `insert into privilege_matrix (object_id, operation_code) values
    (310, 'VIEW'), (310, 'ADD'), (310, 'EDIT'), (310, 'DELETE'), (310, 'DISCARD'), (310, 'PRINT'),
    (320, 'VIEW'), (320, 'ADD'), (320, 'EDIT'), (320, 'DELETE'),
    (360, 'VIEW'), (360, 'ADD'), (360, 'EDIT'), (360, 'DELETE'), (360, 'PRINT'),
    (370, 'VIEW'), (370, 'ADD'), (370, 'EDIT'), (370, 'DELETE'),
    (390, 'VIEW'), (390, 'ADD'), (390, 'EDIT'), (390, 'DELETE'), (390, 'PRINT'),
    (400, 'VIEW'), (400, 'ADD'), (400, 'EDIT'), (400, 'DELETE'),
    (420, 'VIEW'), (420, 'ADD'), (420, 'EDIT'), (420, 'DELETE'),
    (540, 'VIEW'), (540, 'ADD'), (540, 'EDIT'), (540, 'DELETE'),
    (560, 'VIEW'), (560, 'ADD'), (560, 'EDIT'), (560, 'DELETE'),
    (570, 'VIEW'), (570, 'ADD'), (570, 'EDIT'), (570, 'DELETE'),
    (580, 'VIEW'), (580, 'ADD'), (580, 'EDIT'), (580, 'DELETE'),
    (590, 'VIEW'), (590, 'ADD'), (590, 'EDIT'), (590, 'DELETE'),
    (1, 'VIEW'), (1, 'PRINT'),
    (130, 'VIEW'), (130, 'ADD'), (130, 'EDIT'), (130, 'DELETE')`,

  // account balances mirror (GLDGR)
  `insert into account_balances (account_id, is_debit_balance, balance, company_id) values
    (100, true, 0, 1), (110, true, 200000, 1), (120, true, 15000, 1),
    (200, false, 25000, 1), (300, false, 15000, 1), (410, true, 5000, 1)`,

  // fund adjustment staging example
  `insert into fund_adjustments (id, voucher_type_id, adjustment_date, account_id, cost_center_id, description, amount, company_id, status_id) values
    (1, 7, now(), 413, 90, 'Zakat fund adjustment', 5000.00, 1, 10)`,
];

export async function up(db: Kysely<unknown>): Promise<void> {
  for (const stmt of SEED_STATEMENTS) {
    await sql.raw(stmt).execute(db);
  }
}

export async function down(db: Kysely<unknown>): Promise<void> {
  // Seeds are fake dev data; truncate business tables in FK-safe order.
  const tables = [
    'user_logs', 'user_privileges', 'user_modules', 'privilege_matrix',
    'staging_excel', 'staging_payable', 'staging_receivable',
    'cash_transfer_log', 'cost_center_daily_totals', 'backup_logs',
    'due_installments', 'account_balances', 'fund_adjustments',
    'temp_vouchers', 'temp_vouchers_archive',
    'special_journals', 'special_journals_archive', 'journal_entries', 'vouchers',
    'inventory_transactions', 'inventory_orders', 'invoice_items', 'invoices',
    'delivery_challan_items', 'delivery_challans', 'sales_order_items', 'sales_orders',
    'quotation_items', 'quotations', 'job_delays', 'job_cards', 'print_jobs',
    'process_boards', 'attendance', 'employee_logs', 'shift_slabs',
    'employees', 'contacts', 'vendors', 'vendors_legacy', 'customers', 'supplies', 'items',
    'material_order_payments', 'material_orders', 'materials', 'machines',
    'delay_reasons', 'employee_type_details', 'employee_types', 'users',
    'departments', 'cost_centers', 'accounts', 'voucher_types', 'user_types',
    'operation_codes', 'operations', 'objects', 'features', 'modules',
    'titles', 'title_items', 'statuses', 'companies',
    'fatwa_entries', 'research_rows', 'stat_lookup',
  ];
  for (const t of tables) {
    await sql.raw(`delete from "${t}"`).execute(db);
  }
}
