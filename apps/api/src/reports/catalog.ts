import type { FilterDef, ReportDef } from './reports.types';
import {
  balanceSheet,
  trialBalance,
  postClosingTrialBalance,
  incomeStatement,
  incomeStatementMonthwise,
  generalLedger,
  gjrnlDetail,
  expenseReport,
  revenueReport,
  costCenterReport,
} from './queries-financial';
import {
  transDetail,
  paymentReport,
  receiptReport,
  cashPaymentByHead,
  bankPaymentByHead,
  cashReceiptByHead,
  bankReceiptByHead,
  specialJournalReport,
  liabilityByDepartment,
  liabilityByVendor,
  liabilityPaidReport,
  temporaryByHead,
  temporaryCleared,
} from './queries-vouchers';
import { quotationSingle, challanSingle, invoiceSingle, invorDetail } from './queries-sales';
import {
  employeeAttendance,
  employeeAttendanceDaily,
  impressionDaily,
  impressionMonthly,
} from './queries-hr';

const RANGE: FilterDef[] = [
  { key: 'from', label: 'From date', type: 'date' },
  { key: 'to', label: 'To date', type: 'date' },
];
const ACCOUNT: FilterDef = { key: 'account_id', label: 'Account id', type: 'int' };
const DEPT: FilterDef = { key: 'department_id', label: 'Department id', type: 'int' };
const PARTY: FilterDef = { key: 'vendor_id', label: 'Vendor/Customer id', type: 'int' };
const EMP: FilterDef = { key: 'employee_id', label: 'Employee id', type: 'int' };
const KIND: FilterDef = { key: 'kind', label: 'Kind (Payable/Receivable)', type: 'text' };
const DOCID: FilterDef = { key: 'id', label: 'Document id', type: 'int', required: true };

export const REPORTS: ReportDef[] = [
  // ---- financial statements (object 67) ----
  {
    id: 'balance-sheet',
    title: 'Balance Sheet',
    objectId: 67,
    description: 'Assets vs liabilities & equity from posted journal legs.',
    filters: [{ key: 'as_of', label: 'As of date', type: 'date' }],
    run: balanceSheet,
  },
  {
    id: 'trial-balance',
    title: 'Trial Balance',
    objectId: 67,
    description: 'Debit/credit totals per account for a period.',
    filters: RANGE,
    run: trialBalance,
  },
  {
    id: 'post-closing-trial-balance',
    title: 'Post-Closing Trial Balance',
    objectId: 67,
    description: 'Trial balance with P&L accounts closed to earnings.',
    filters: RANGE,
    run: postClosingTrialBalance,
  },
  {
    id: 'income-statement',
    title: 'Income Statement',
    objectId: 67,
    description: 'Revenue minus expenses for a period.',
    filters: RANGE,
    run: incomeStatement,
  },
  {
    id: 'income-statement-monthwise',
    title: 'Income Statement — Month-wise',
    objectId: 67,
    description: 'Monthly revenue/expense/net pivot for a year.',
    filters: [{ key: 'year', label: 'Year', type: 'text' }],
    run: incomeStatementMonthwise,
  },
  {
    id: 'general-ledger',
    title: 'General Ledger',
    objectId: 67,
    description: 'Posted legs for one account with running balance.',
    filters: [{ ...ACCOUNT, required: true }, ...RANGE],
    run: generalLedger,
  },
  {
    id: 'gjrnl-detail',
    title: 'Journal Entries Detail',
    objectId: 67,
    description: 'All journal legs with filters.',
    filters: [...RANGE, ACCOUNT, { key: 'status_id', label: 'Status id', type: 'int' }],
    run: gjrnlDetail,
  },
  {
    id: 'expense-report',
    title: 'Expense Report',
    objectId: 67,
    description: 'Debit totals per expense account.',
    filters: [...RANGE, DEPT],
    run: expenseReport,
  },
  {
    id: 'revenue-report',
    title: 'Revenue Report',
    objectId: 67,
    description: 'Credit totals per revenue account.',
    filters: RANGE,
    run: revenueReport,
  },
  {
    id: 'cost-center',
    title: 'Cost Center Balances',
    objectId: 67,
    description: 'Cash/bank/temp/liability balances per cost center.',
    filters: [],
    run: costCenterReport,
  },

  // ---- voucher & sub-ledger reports (object 68) ----
  {
    id: 'trans-detail',
    title: 'Transaction Register',
    objectId: 68,
    description: 'All cash/bank vouchers.',
    filters: [...RANGE, ACCOUNT, DEPT],
    run: transDetail,
  },
  {
    id: 'payment-register',
    title: 'Payment Register',
    objectId: 68,
    description: 'Cash + bank payment vouchers.',
    filters: [...RANGE, ACCOUNT, DEPT],
    run: paymentReport,
  },
  {
    id: 'receipt-register',
    title: 'Receipt Register',
    objectId: 68,
    description: 'Cash + bank receipt vouchers.',
    filters: [...RANGE, ACCOUNT, DEPT],
    run: receiptReport,
  },
  {
    id: 'cash-payment-by-head',
    title: 'Cash Payments by Account Head',
    objectId: 68,
    description: 'Cash payment vouchers grouped by account.',
    filters: [...RANGE, DEPT],
    run: cashPaymentByHead,
  },
  {
    id: 'bank-payment-by-head',
    title: 'Bank Payments by Account Head',
    objectId: 68,
    description: 'Bank payment vouchers grouped by account.',
    filters: [...RANGE, DEPT],
    run: bankPaymentByHead,
  },
  {
    id: 'cash-receipt-by-head',
    title: 'Cash Receipts by Account Head',
    objectId: 68,
    description: 'Cash receipt vouchers grouped by account.',
    filters: [...RANGE, DEPT],
    run: cashReceiptByHead,
  },
  {
    id: 'bank-receipt-by-head',
    title: 'Bank Receipts by Account Head',
    objectId: 68,
    description: 'Bank receipt vouchers grouped by account.',
    filters: [...RANGE, DEPT],
    run: bankReceiptByHead,
  },
  {
    id: 'special-journal',
    title: 'Special Journal Report',
    objectId: 68,
    description: 'Payables/receivables listing with outstanding.',
    filters: [...RANGE, KIND, PARTY],
    run: specialJournalReport,
  },
  {
    id: 'liability-by-department',
    title: 'Liabilities by Department',
    objectId: 68,
    description: 'Outstanding special journals grouped by department.',
    filters: [KIND],
    run: liabilityByDepartment,
  },
  {
    id: 'liability-by-vendor',
    title: 'Liabilities by Vendor',
    objectId: 68,
    description: 'Outstanding special journals grouped by party.',
    filters: [KIND],
    run: liabilityByVendor,
  },
  {
    id: 'liability-paid',
    title: 'Liability Payments',
    objectId: 68,
    description: 'Payments applied to special journals.',
    filters: RANGE,
    run: liabilityPaidReport,
  },
  {
    id: 'temporary-by-head',
    title: 'Temporary Vouchers by Account Head',
    objectId: 68,
    description: 'Open temporary vouchers grouped by account.',
    filters: [...RANGE, DEPT],
    run: temporaryByHead,
  },
  {
    id: 'temporary-cleared',
    title: 'Temporary Vouchers Cleared',
    objectId: 68,
    description: 'Cleared temporary vouchers.',
    filters: [...RANGE, DEPT],
    run: temporaryCleared,
  },

  // ---- sales document prints (object 135) ----
  {
    id: 'quotation-single',
    title: 'Quotation',
    objectId: 135,
    description: 'Single quotation print.',
    filters: [DOCID],
    run: quotationSingle,
  },
  {
    id: 'challan-single',
    title: 'Delivery Challan',
    objectId: 135,
    description: 'Single delivery challan print.',
    filters: [DOCID],
    run: challanSingle,
  },
  {
    id: 'invoice-single',
    title: 'Invoice',
    objectId: 135,
    description: 'Single invoice print.',
    filters: [DOCID],
    run: invoiceSingle,
  },
  {
    id: 'sales-tax-invoice',
    title: 'Tax Invoice',
    objectId: 135,
    description: 'Invoice print with tax fields.',
    filters: [DOCID],
    run: async (db, companyId, f) => {
      const r = await invoiceSingle(db, companyId, f);
      r.title = 'Tax Invoice';
      return r;
    },
  },
  {
    id: 'invor-detail',
    title: 'Inventory Order Detail',
    objectId: 135,
    description: 'Inventory orders with transaction lines.',
    filters: [{ key: 'id', label: 'Order id', type: 'int' }, ...RANGE],
    run: invorDetail,
  },

  // ---- production reports (object 545) ----
  {
    id: 'impression-daily',
    title: 'Impressions — Daily',
    objectId: 545,
    description: 'Job card impressions per day.',
    filters: RANGE,
    run: impressionDaily,
  },
  {
    id: 'impression-monthly',
    title: 'Impressions — Monthly',
    objectId: 545,
    description: 'Job card impressions per month.',
    filters: RANGE,
    run: impressionMonthly,
  },

  // ---- HR reports (object 582) ----
  {
    id: 'employee-attendance',
    title: 'Employee Attendance — Punch Detail',
    objectId: 582,
    description: 'Raw punch rows per employee.',
    filters: [...RANGE, EMP, DEPT],
    run: employeeAttendance,
  },
  {
    id: 'employee-attendance-daily',
    title: 'Employee Attendance — Daily Summary',
    objectId: 582,
    description: 'First in / last out / hours per employee per day.',
    filters: [...RANGE, EMP, DEPT],
    run: employeeAttendanceDaily,
  },
];
