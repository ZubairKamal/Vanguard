# Modules, Screens & Workflows

App modules are driven by DB lookup tables: `YMODL` (module) → `YFEAT` (feature/screen) → `YOBJT` (object = UC name) → `YOPRN`/`YPRVL` (operations). Privileges per user are stored in `USPRV` as a `VCOPCODE` string of feature+operation codes checked by `spAuthenticateUser`.

## Module / screen map (UC controls)

| UC | Module | Purpose |
|---|---|---|
| Transaction.ascx | Accounting → Vouchers | Cash/bank payment & receipt vouchers (TRANS table) |
| GeneralJournal.ascx | Accounting → Journal | Manual journal entries (GJRNL), debit/credit accounts |
| SpecialJournal.ascx | Accounting → Payables | Liability/payable vouchers (SPJNL, INVTCODE 11) |
| SpecialJournalReceivable.ascx | Accounting → Receivables | Receivable vouchers (SPJNL, INVTCODE 12) |
| SpecialJournals.ascx | Accounting → Vendor balances | Vendor list/balance lookup |
| ReversePayable.ascx / ReverseReceivable.ascx | Accounting → Reversal | Reverse unpaid/paid liability & receivable vouchers |
| Temporary.ascx | Accounting → Temp vouchers | Temporary/imprest vouchers cleared to cash (VCTMP) |
| AccountHead.ascx | Accounting → Chart of accounts | ACCHD CRUD, discard/restore |
| Department.ascx | Accounting → Departments | DEPTT cost-centre-like departments CRUD |
| Customer.ascx / Customer1.ascx | Masters → Customers | CUSTM + contacts VCONT |
| Vendor.ascx | Masters → Vendors | VENDR (customers & payees: VCVNACRN 'REC'/'PAY') |
| Category.ascx | Masters → Item types | ITEMS (print item types: brand/type/size/material/process) |
| Supplies.ascx | Inventory → Supplies | SUPPL stock items with qty |
| Inventory.ascx | Inventory → Stock movement | INVOR (order header) + INVTY (issue/receipt lines) |
| PrintInventoryOrder.ascx | Inventory → Print | Print inventory order report |
| Quotation.ascx | Sales → Quotation | QUOTN header + QITEM lines |
| PurchaseOrder.ascx | Sales → PO | PORDR header + PITEM lines (auto-copied from quotation) |
| DeliveryChallan.ascx | Sales → Challan | DCHLN header + DITEM lines (auto-copied from PO) |
| Invoice.ascx | Sales → Invoice | INVCE header + IITEM lines (auto-copied from challan) |
| SalesTaxInvoiceReport.ascx | Sales → Tax invoice | GST invoice report |
| JobCard.ascx | Production → Job card | JCARD print job records (machine, qty, impressions, rates) |
| JobCardGenerateReceivable.ascx | Production → Billing | Generate receivable SPJNL from finished job cards |
| PrintingJob.ascx | Production → Job types | PRJOB printing-job master |
| JobDelay.ascx | Production → Delays | JDLAY machine/job delays (DELAY reasons, MACHN machines) |
| Planning.ascx | Production → Planning | Forward job-card schedule (spJcardPlanningGrid) |
| DailyImpression / MonthlyImpression.ascx | Production → Impressions | spImpressionGrid: daily SORM/SORK impressions & amounts |
| Employee.ascx | HR → Employees | EMPLY CRUD |
| EmployeeSlab.ascx | HR → Salary slabs | EMSLB daily in/out + weekly hours + off-day flag |
| EmployeeAttendance.ascx | HR → Attendance | ATTND sign-in/out records |
| EmployeeAttendanceReport.ascx / Report1 | HR → Reports | Attendance reports |
| Overtime.ascx | HR → Overtime | spOverTimeDetail overtime calc |
| Users.ascx | Admin → Users | USERS CRUD |
| UserPrivilege.ascx | Admin → Privileges | USPRV per-user feature/operation grants |
| UserModule.ascx | Admin → Modules | USMOD module access |
| Dashboard.ascx | Home | spDashboard: income/expense, OT, receivable/payable, impressions, customer balances |
| BalanceSheet / IncomeStatement / IncomeStatementMonthwise / MonthlyExpense / MontlyIncomeStatement / TrialBalance / PostClosingTrialBalance / GeneralLedger / ExpenseReport / RevenueReport / RoutineReports / Temporary / Liability reports | Reports | rdlc-backed report screens |
| PrintVoucher / PrintJournalVoucher / *ReportSingle | Print | Single-document print views |
| Default - Copy.aspx, JobCard - Copy.ascx, Customer1.ascx | Dead code | "Copy of" duplicates — do not port |

## Core workflows

### Sales cycle (print shop)
`Quotation (QUOTN+QITEM)` → customer accepts → `PurchaseOrder (PORDR+PITEM)` auto-copies QITEM rows (`-- auto generated` desc suffix) → `DeliveryChallan (DCHLN+DITEM)` auto-copies PITEM rows → `Invoice (INVCE+IITEM)` auto-copies DITEM rows. Header amounts = SUM(qty × rate) of child items; GST tax field `MN*GSTX` stored separately. All statuses via INYSCODE (10 entered, 20 ?, 30 ?, 40 discarded, 50 ?). Deletes are hard DELETEs guarded by version (`*VRSN`) — OPEN QUESTION whether sales docs should be reversible-only in new system.

### Production cycle
`PrintingJob (PRJOB)` defines job type: description, type, vendor, company, board size, press size, cut size, no. up, sheet size, colors, sides, rate. `JobCard (JCARD)` instantiates a job: machine (MACHN: 10=SORM, 20=SORK), customer/vendor, optional invoice, job spec, press sheet qty `MNJCPQTY`, cut sheet qty `MNJCSQTY`, bulk qty `MNJCSBQT`, colors `INJCCOLR`, sides `INJCSIDE`, impressions `MNJCIMPR` (= bulkQty × colors × sides computed at add), rate `MNJCRATE`, per-component amounts `MNJC*C/P/D/S/U/L/TAMT` (C=?, P=?, D=?, S=?, U=?, L=?, T=?), dates, remarks. `JobDelay (JDLAY)` logs machine downtime per job.

**Job-card billing**: `spJcardGenReceivable` computes amount = `MNJCSBQT × INJCCOLR × INJCSIDE × MNJCRATE`, calls `spSpjnlRecAdd` (INVTCODE 12 credit, dept 20 Production, account 401 Printing Income), links `SPJNL.INJCCODE → JCARD`, sets JCARD `INYSCODE=80` (generated). `spJcardEdit` with `INYSCODE=80` does the same inline.

### Accounting cycle
`Transaction` (TRANS): payment vouchers INVTCODE 1 (cash) / 3 (bank); receipt vouchers 2 / 4. `spTransAdd` checks cost-center balance, numbers voucher via VCTYP counters, inserts TRANS, auto-creates paired GJRNL rows via `spGjrnlAdd`, updates CSTCN cash/bank balances, auto-inserts TITLE, logs USLOG. Contra account 556 special-cased (hardcoded DR 100 / CR 101). `spTransEdit` with status 70 creates a reversal voucher then marks original reversed (posted entries reversed, not deleted).
`GeneralJournal` (GJRNL): manual entries; `spGjrnlAdd` writes paired rows INVTCODE 11 (debit) / 12 (credit) sharing `VCGJNMBR`, counter from VCTYP INVTCODE=7.
`SpecialJournal` payables/receivables (SPJNL): creation validates account/dept/cost-center rules; payment updates `VENDR.MNVNAMNT` balance and creates TRANS+GJRNL; `spSpjnlPayReverseEdit`/`spSpjnlRecReverseEdit` handle reversals.
`Temporary` (VCTMP): temporary vouchers debit CSTCN.MNCCCASH; clearing (status 60) refunds and posts TRANS.
`FundAdjustment` (ZFNZF): pulls Zakat/Fitr (ZF/NZF) fee collections from external HCMS DB and posts adjustments to CSTCN banks.

### HR cycle
`Employee` (EMPly) master → `EmployeeSlab` (EMSLB: per-date shift in/out, computed weekly hours `DATEDIFF(HH,in,out)`, off-day flag) → `EmployeeAttendance` (ATTND rows TIATTYPE 1=sign-in, 2=sign-out, 3=night shift, 4=off-day in, 5=off-day out; one ATTND row per punch). Overtime report computes OT pay = minutes/60 × (salary/30/9) × 1.5; night shift = fixed 900 min; off-day = full span minutes.

## External integrations
- `HCMS` database (linked server `[DATABASE\SQL2008]` / `[DATABASE]`): fee collection data for ZF/NZF fund adjustment, Zakat views, income-by-patient-type. Views PHMCO/PHMCY/PHMMD (pharmacy stock), RECPN, WDF, ZAKAT, ZFCON, ZFDTL, VWTRBAL all read across linked servers — fragile, server-name dependent.
- `WDF.dbo` database: view WDF expense schedule (61.83 multiplier — gold rate legacy).
