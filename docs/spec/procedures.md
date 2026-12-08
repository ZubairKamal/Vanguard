# Stored Procedures

~250 procs dumped to `.restore/schema/procs/`. Naming: `sp<Table><Verb>`; read procs `*Grid` (list), `*Detail` (single/search), `*Combo`/`*Filter` (dropdowns), write procs `*Add`/`*Edit`/`*Delete`/`*Discard`. All return `@pRetVal` codes; writes wrap in `BEGIN TRAN`/`COMMIT`, call `spUslogAdd`, use `*VRSN` optimistic concurrency (2003 on mismatch, 2001 on missing).

## Security / session
- **spUsersLogin** — validates login: looks up USERS by ID, compares SHA1(password) to VCUSPSWD; on success returns user fields used to set Session `@pINUSCODE`/`@pINAMCODE`.
- **spAuthenticateUser / spUsersAuthenticate** — checks USPRV VCOPCODE string contains requested feature+operation code (CHARINDEX substring match — fragile, see bugs). Returns 101 allowed / 1001 denied.
- **spCheckVersionNo** — version helper.
- **spYmodlList / spYfeatList / spYobjtCombo / spYobjtDetail / spYoprnCombo / spYsttsCombo / spYsttsSpjnlCombo / spYsttsReverseSpjnlCombo** — menu/lookup feeds.
- **spUslogAdd / spUslogDetail** — audit insert/select on USLOG.
- **spUsmodGrid, spUsprvGrid/Detail/Detail1/Add/Delete/UpdateAll/UpdateNone/UpdateSingle, spUsTypCombo, spUserCombo, spUsersGrid/Grid1/Detail/Add/Edit/Edit1/Delete** — user & privilege admin. spUsersAdd/Edit hash passwords (SHA1); delete blocks INUSCODE=10/INAMCODE=10 superuser.
- **spSiteMap, spGlobalSearch** — navigation helpers.
- **spBackup** — enables `xp_cmdshell`, runs `CreateDirectory.bat` (security flaw), logs BKLOG.

## Masters CRUD (all follow Add/Edit/Delete/Discard/Grid/Filter/Combo pattern)
- **spAcchd*** (Add, Edit, Delete, Discard, Grid, Detail, Filter, Combo, GjrnlCombo, DrGjrnlCombo, CrGjrnlCombo, PayCombo, RecCombo, SpjnlCombo, TransCombo) — chart of accounts. Discard sets INYSCODE=40 (soft delete); restore via spRestoreDiscardedItems.
- **spDeptt*** (Add, Edit, Delete, Discard, Grid, Detail, Filter, Combo) — departments.
- **spCstcnAdd/Edit/Delete/Grid/Detail/Combo/Amount/Transfer/TransferDetail** — cost centers. Transfer moves cash↔bank between CSTCN rows, writes CCLOG, updates counters.
- **spVendrAdd/Edit/Delete/Grid/CustGrid/Detail, spVendorCombo/PayCombo/RecCombo** — VENDR parties ('REC'/'PAY'), balance MNVNAMNT.
- **spCustmCombo/Grid** — customers (read-only list; customer master UI may be incomplete — OPEN QUESTION).
- **spItemsAdd/Edit/Delete/Grid/Combo, spSupplAdd/Edit/Delete/Grid/Detail/Filter/Combo, spMachnCombo, spPrcboCombo, spEntypCombo, spAcmstCombo, spTitleFilter, spVctypCombo/SpjnlCombo/InvtyCombo, spYodes?** — item types, supplies stock, machines, process combos, employee types, account master, titles, voucher types.
- **spEmplyAdd/Edit/Grid/Combo, spEmslbAdd/Grid/Combo/Delete, spAttndAdd/Add1/Grid/Grid1/Combo/Delete, spPrjobAdd/Edit/Grid/Combo, spJdlayGrid** — HR & production masters. EMSLB.INEMWKHR = DATEDIFF(HH, in, out). ATTND insert maps punch pairs (1→2, 4→5; type 3 night = single row).

## Accounting writes (business-critical)
- **spTransAdd** — voucher create: validates cost-center funds (2002), numbers via VCTYP (prefix+counter+dept acronym), INSERT TRANS, auto-GJ via spGjrnlAdd (contra 556 → DR 100/CR 101 hardcoded), updates CSTCN cash/bank, auto TITLE insert, USLOG.
- **spTransEdit** — version-checked update; INYSCODE=70 path creates reversal voucher then marks original reversed. Reversal adjusts CSTCN balances back.
- **spTransGrid / spTransGrid1 / spTransDetail** — voucher lists/search.
- **spGjrnlAdd** — paired journal: INVTCODE 11 debit + 12 credit sharing VCGJNMBR; counter VCTYP type 7; validates accounts/dept.
- **spGjrnlEdit/Grid/Detail** — manual journal maintenance.
- **spSpjnlAdd / spSpjnlEdit / spSpjnlGrid / spSpjnlDetail / spSpjnlPayGrid / spSpjnlRecGrid / spSpjnlRecAdd / spSpjnlPayReverseEdit / spSpjnlRecReverseEdit** — liabilities/receivables. Creation rules: payable needs INVTCODE 11 + cost-center 0? + expense parent 5; payment needs INVTCODE 12 + CC≠0 + account in {100,101} + vendor balance check (2005–2011 param/balance errors). Payment posts TRANS+GJRNL and updates VENDR.MNVNAMNT. RecAdd mirrors for receivable (account 115, parent 4 income). Reverse edits create reversing entries.
- **spVctmpAdd/Edit/GridAdvance/Detail** — temporary vouchers: debit CSTCN.MNCCCASH at entry; clear (status 60) refunds and posts TRANS.
- **spFundAdjustmentGrid / spFundAdjustmentUpdate** — ZF/NZF: reads HCMS.FEE_COLLECT (fee modes 5=ZF,6=NZF), DR donation acct 413 against CSTCN 90/100, CR section accounts 150/160/170; inserts ZFNZF, updates CSTCN.MNCCBANK, marks rows 40. Uses linked server + last-sync DTCCZFNZ.
- **spDiscardedItemsDetail / spRestoreDiscardedItems** — list & restore INYSCODE=40 ACCHD rows.
- **spWdfExpenseSummary** — WDF view expense summary.
- **spLiabilityDetail / spTemporaryDetail / spBklogDetail / spPaymentDetail / spReceiptDetail / spOverTimeDetail** — aged/search lists with TOTAL union rows and days-past-due.
- **spPaymentToday / spReceiptToday / spPaymentByDeptDetail / spPaymentByDeptSummary / spPaymentByHeadDetail / spPaymentByHeadSummary / spReceiptNPaymentConsolidated / spReceiptNPaymentConsolidatedResearch / spReceiptNPaymentDailyReport / spReceiptNPaymentToday** — daily/periodic receipt & payment analytics over TRANS.
- **spMonthlyExpenses / spMonthlyIncomeStatement / spDashboard / spCostCenters** — heavy cursor-based report procs. Common calc: pull GJRNL per account per month; credits negated; debit/credit split by INACPRNT (debit parents 2,3,4; credit parents 1,5,7); income statement keeps INACTYPE 4,5 with debit≠credit; ABS() credits; hardcoded loss account 2000 gets NET PROFIT/NET LOSS balancing row; monthly income pivots 12 month columns. Dashboard adds: working-days (excl. Sundays), salary+overtime per employee (salary/30 daily, /9 hourly, OT ×1.5; night shift 900 min; off-day full span), receivable/payable sums, SORM/SORK impressions & revenue (MNJCRATE×MNJCIMPR), customer balances (REC SPJNL 12 minus 11).

## Sales cycle procs
- **spQuotnAdd/Edit/Delete/Grid/Combo, spQitemAdd/Delete/Grid** — quotation CRUD; amount = Σ(QITEM qty×rate); edit maps status 30→20.
- **spPordrAdd/Edit/Delete/Grid/Combo, spPitemAdd/Delete/Grid** — PO; Add copies QITEM→PITEM rows via spPitemAdd loop; address auto-filled from CUSTM; VCPOSACC forced ''.
- **spDchlnAdd/Edit/Delete/Grid/Combo, spDitemAdd/Delete/Grid** — challan; Add copies PITEM→DITEM.
- **spInvceAdd/Grid/Combo, spIitemAdd/Delete/Grid, spInvceJobCombo** — invoice; Add copies DITEM→IITEM. (No spInvceEdit/Delete — OPEN QUESTION: invoices may be immutable.)
- **spInvorAdd/Edit/Delete/Grid, spInvtyAdd/Edit/Delete/Grid/Detail** — inventory orders & stock moves. INVTY issue posts GJ (DR 564 / CR 563) and decrements SUPPL; receipt increments only.

## Production procs
- **spJcardAdd/Edit/Grid/Combo/PlanningGrid/GenGrid/GenReceivable** — job cards. Add pulls spec from PRJOB (INSERT…SELECT), impressions = BQT×COLR×SIDE. Edit with INYSCODE=80 generates receivable inline (same as GenReceivable). GenReceivable: amount = MNJCSBQT×INJCCOLR×INJCSIDE×MNJCRATE → spSpjnlRecAdd (dept 20, acct 401 Printing Income, INVTCODE 12), links SPJNL.INJCCODE, sets JCARD status 80.
- **spImpressionGrid** — daily impressions/amount pivoted by machine acronym (SORKZ79/SORMZ87 amounts; SORKZ791/SORMZ871 impressions) + ACCUMULATED row.
- **spPrjobAdd/Edit/Grid/Combo** — printing-job master CRUD.

## Reports (spRpt* + report feeds)
All `spRpt*` return formatted rows for .rdlc reports — see reports.md. `spQuikView` cross-DB quick view (broken linked-server refs). `sp_alterdiagram*`/`sp_*diagram*` are SSMS diagram helpers — ignore.

## Conventions to replicate in PostgreSQL
1. One PL/pgSQL function per operation; `company_id` (=INAMCODE) param on every call.
2. Transaction + row lock (`FOR UPDATE`) + version check → error codes.
3. Audit insert into audit table inside same tx.
4. Paired GJ rows in one function; counters via `SELECT … FOR UPDATE` on a counters table (replace VCTYP.INVTCNTR / CSTCN.*CNTR).
5. Status transitions as explicit functions, not free-form status writes.
