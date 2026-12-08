# Reports Catalogue

RDLC reports live in `reference/Report/` (~33 files). Data comes from `spRpt*` procs or direct queries; all money columns are pre-formatted strings via the `LEFT(CONVERT(VARCHAR(15), x, 1), LEN(...)-3)` trick (see bugs).

## Financial statements
- `spRptBalanceSheet` — balance sheet (ACCHD/GLDGR balances).
- `spRptTrialBalance` / `spRptPostClosingTrialBalance` — trial balance; post-closing nets income/expense into retained figure.
- `spRptIncomeStatement` / `spRptIncomeStatementMonthwise` / `spRptIncomeStatementMonthwiseSummary` — P&L; monthwise variants pivot 12 months (same engine as spMonthlyIncomeStatement: INACTYPE 4/5, hardcoded account 2000 net profit/loss row).
- `spRptGeneralLedger` — GL detail per account.
- `spRptGjrnlDetail` — journal listing.
- `spRptExpenseReport` / `spRptRevenueReport` / `spRptRevenueReport1` — expense (GJRNL 500–599 excl 556) and revenue summaries, filterable by dept/account/month.
- `spRptCostCenter` — per cost-center cash/bank/total/temp/liability (spCostCenters engine).

## Vouchers & sub-ledgers
- `spRptTransDetail` — transaction voucher register.
- `spRptPayment` / `spRptReceipt` — payment/receipt registers (TRANS INVTCODE 1,3 / 2,4, excl acct 556).
- `spRptCashPaymentByHead` / `spRptBankPaymentByHead` / `spRptCashReceiptByHead` / `spRptBankReceiptByHead` — receipts/payments grouped by account head, split cash vs bank.
- `spRptSpecialJournal` — SPJNL listing.
- `spRptLiabilityByDepartment` / `spRptLiabilityByVendor` / `spRptLiabilityPaid` — payable ageing/by-party/paid register.
- `spRptTemporaryByHead` / `spRptTemporaryCleared` — temp voucher outstanding & cleared.

## Sales documents (single-doc prints)
- `spRptQuotnSingle` / `spRptDchlnSingle` / `spRptInvceSingle` — quotation/challan/invoice single prints. `spRptInvorDetail` — inventory order detail.
- `SalesTaxInvoiceReport.ascx` — GST invoice (uses MNICGSTX/MNPOGSTX tax fields).

## HR / production
- `spRptEmplyAttendance` / `spRptEmplyAttendance_0930` — attendance reports (two variants; _0930 likely shift-based).
- Impression reports via `spImpressionGrid` (DailyImpression/MonthlyImpression UCs).

## Report screens (UC wrappers)
BalanceSheet, IncomeStatement, IncomeStatementMonthwise, MonthlyExpense, MontlyIncomeStatement, TrialBalance, PostClosingTrialBalance, GeneralLedger, ExpenseReport, RevenueReport, RoutineReports, Temporary, Liability reports, EmployeeAttendanceReport(1), DeliveryReportSingle, InvoiceReportSingle, QuotationReportSingle, SalesTaxInvoiceReport, PrintVoucher, PrintJournalVoucher, PrintInventoryOrder.

## Functions feeding reports
`FNEXPNS` (expense by dept/account/month from GJRNL 500–599), `FNINCME` (income from HCMS.FEE_COLLECT by patient type), `FNLIABL` (unpaid liabilities aged by days), `FNPLIAB` (paid liabilities joined to TRANS), `FNRCPYM` (monthly receipts vs payments + opening balances row), `FNTMPRY` (outstanding temp vouchers), `fnNumberToWords` (amount in words for vouchers), `fnSplitString` (delimited list → table, used for privilege strings), `FNZFCON`/`FNZFREV`/views ZAKAT/ZFCON/ZFDTL (ZF/NZF schedules), `VWTRBAL` (trial-balance view over GLDGR), `WDF` (WDF expense schedule), `PHMCO/PHMCY/PHMMD` (pharmacy stock across linked server), `RECPN` (OPD receipts).
