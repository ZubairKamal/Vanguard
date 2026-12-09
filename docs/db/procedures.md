# Stored Procedure Port Catalog

Every legacy SQL Server procedure (`sp*`, 255 files in `.restore/schema/procs/`) and its
PostgreSQL PL/pgSQL function equivalent. Naming: `sp<Entity><Op>` -> `<entity>_<op>` using
the new table names from `mapping.md`. `RETVAL` output params are kept as `OUT` parameters;
result sets become `RETURNS record` (OUT params) or `RETURNS TABLE`.

Conventions applied to every port:
- `GETDATE()` -> `now()`, `HASHBYTES('SHA1', x)` -> `upper(encode(digest(x, 'sha1'), 'hex'))` (pgcrypto),
  `ISNULL` -> `coalesce`, `@@ROWCOUNT` -> `GET DIAGNOSTICS`, `BEGIN TRAN/COMMIT/ROLLBACK` -> function body transaction,
  `#temp` tables -> `CREATE TEMP TABLE` or CTEs, cursors -> set-based rewrites where practical.
- Every write keeps the legacy audit call to `user_log_add` and the same return codes
  (101 success, 1001 insufficient privileges, 1003 bad login, 2001 not found, 2003 version conflict, 2004 log failure).
- `company_id` is taken from the caller-supplied `p_inamcode` exactly as the legacy `INAMCODE` was;
  new writes also populate `company_id`, `created_at`, `updated_at`, `version`.

## Dispositions requiring approval

### DROP — SQL Server diagramming internals (7)
`sp_alterdiagram`, `sp_creatediagram`, `sp_dropdiagram`, `sp_helpdiagramdefinition`,
`sp_helpdiagrams`, `sp_renamediagram`, `sp_upgraddiagrams` — operate on `sysdiagrams`,
a SQL Server-only artifact not ported. **No replacement.**

### PROPOSED DROP — dead duplicate variants (6)
Spec flags these as dead "*1"/`0930` copies of live procs:
`spAttndAdd1` (dup of `spAttndAdd`), `spAttndGrid1` (dup of `spAttndGrid`),
`spTransGrid1` (dup of `spTransGrid`), `spUsersEdit1` (dup of `spUsersEdit`),
`spUsersGrid1` (dup of `spUsersGrid`), `spRptEmplyAttendance_0930` (variant of
`spRptEmplyAttendance`). **Pending approval** — ported anyway unless you say drop.

### PROPOSED MERGE — per-entity Combo/Grid/Filter/Detail families
Each master has 3-6 near-identical lookup procs (`*Combo`, `*Grid`, `*Filter`, `*Detail`,
`*PayCombo`, `*RecCombo`...). Proposal: keep them as separate functions for parity now;
optionally consolidate later into `list(entity, filters)` once the API layer exists.
**No action taken.**

### PROPOSED CHANGE — security & platform
1. `spBackup` uses `xp_cmdshell` + `sqlcmd` — cannot port. Proposed: replace with a
   `pg_dump`-based admin function or drop in favour of external backup tooling.
2. `spUsersLogin`/`spUsersAdd`/`spUsersEdit` use unsalted SHA1 (`HashBytes`) — a security
   flaw we must not repeat, but changing it alters stored hashes. Proposed: keep SHA1 hex
   for parity in this port, migrate to `crypt()`/argon2 in a follow-up. **Needs your call.**
3. `spFundAdjustmentGrid/Update` read the external HCMS fee database via linked-server
   queries — no linked servers in Postgres. Proposed: port the logic against a local
   `hcms_fee_collect` staging table (schema TBD) or mark OPEN QUESTION. **Needs your call.**
4. `spUsersDetail` parses an XML blob (`VCUSMODL`) with `OPENXML` — ported using
   `xmltable`/json functions; the `VCUSMODL` column itself was dropped (commented out in
   legacy USERS), so assigned-objects parsing is kept only if data exists — flagged.

## Catalog by domain

### Security / auth / audit / lookups
| Legacy proc | New function | Type | Notes |
|---|---|---|---|
| spUsersLogin | users_login | auth | SHA1 password check, sets is_logged_in |
| spAuthenticateUser | authenticate_user | auth | USPRV op-string match (flawed substring match kept? see security.md) |
| spUsersAuthenticate | users_authenticate | auth | same + company scope |
| spUslogAdd | user_log_add | write | audit insert -> user_logs |
| spCheckVersionNo | check_version_no | read | optimistic-lock check (ACCHD/TRANS only in legacy) |
| spUsersAdd | users_add | write | user code = max+10, SHA1 pwd |
| spUsersDelete | users_delete | write | version-checked delete + log |
| spUsersEdit | users_edit | write | version check, status 30->20 rule, pwd rehash only if changed |
| spUsersEdit1 | users_edit_1 | write | duplicate variant (proposed drop) |
| spUsersDetail | users_detail | read | joins dept/user_type/status/object + assigned objects |
| spUsersGrid | users_grid | read | users list excl. status 40/50 |
| spUsersGrid1 | users_grid_1 | read | duplicate variant (proposed drop) |
| spUserCombo | user_combo | read | user dropdown |
| spUslogDetail | user_log_detail | read | audit trail query |
| spUsmodGrid | user_module_grid | read | per-user module grants |
| spUsprvAdd | user_privilege_add | write | grant op-string to user/object |
| spUsprvDelete | user_privilege_delete | write | revoke |
| spUsprvDetail | user_privilege_detail | read | grants for object |
| spUsprvDetail1 | user_privilege_detail_1 | read | variant |
| spUsprvGrid | user_privilege_grid | read | privilege matrix grid |
| spUsprvUpdateAll | user_privilege_update_all | write | grant all ops on object |
| spUsprvUpdateNone | user_privilege_update_none | write | revoke all ops on object |
| spUsprvUpdateSingle | user_privilege_update_single | write | toggle single op |
| spUsTypCombo | user_type_combo | read | user type dropdown |
| spYfeatList | feature_list | read | menu features for user type |
| spYmodlList | module_list | read | modules list |
| spYobjtCombo | object_combo | read | object dropdown |
| spYobjtDetail | object_detail | read | object detail |
| spYoprnCombo | operation_code_combo | read | operation dropdown |
| spYsttsCombo | status_combo | read | status dropdown |
| spYsttsSpjnlCombo | status_spjnl_combo | read | statuses valid for SPJNL |
| spYsttsReverseSpjnlCombo | status_reverse_spjnl_combo | read | statuses valid for reversal |
| spSiteMap | site_map | read | menu tree for user |
| spQuikView | quick_view | read | dashboard quick links |
| spGlobalSearch | global_search | read | cross-entity search |
| spDashboard | dashboard | read | KPI dashboard (largest proc, 17k) |

### Account masters / parties / cost centers
| spAcmstCombo | companies_combo | read |
| spAcchdAdd/Edit/Delete/Discard/Grid/Detail/Filter | accounts_* | CRUD+discard |
| spAcchd*Combo (11 variants) | accounts_*_combo | filtered account dropdowns per voucher context |
| spDepttAdd/Edit/Delete/Discard/Grid/Detail/Filter/Combo | departments_* | CRUD+discard |
| spCstcnAdd/Edit/Delete/Grid/Detail/Combo/Amount/Transfer/TransferDetail | cost_centers_* | CRUD + cash/bank transfer (writes cash_transfer_log, GJ) |
| spCostCenters | cost_center_list | read | cost center balances |
| spCustmCombo/spCustmGrid | customers_combo/customers_grid | read |
| spVendrAdd/Edit/Delete/Grid/Detail | vendors_* | CRUD |
| spVendrCustGrid | vendors_customers_grid | read | party list |
| spVendorCombo/PayCombo/RecCombo | vendor_*_combo | read | vendor dropdowns per context |
| spTitleFilter | title_filter | read | cheque/title lookup |
| spDiscardedItemsDetail | discarded_items_detail | read | status-40 rows |
| spRestoreDiscardedItems | restore_discarded_items | write | restore discarded docs |

### Accounting vouchers / journals
| spTransAdd/Edit/Grid/Grid1/Detail | vouchers_* | payment/receipt vouchers (11k proc) |
| spGjrnlAdd/Edit/Grid/Detail | journal_entries_* | balanced GJ pairs (voucher numbering, fund checks) |
| spSpjnlAdd/Edit/Grid/Detail | special_journals_* | payable/receivable sub-ledger |
| spSpjnlRecAdd/RecGrid/RecReverseEdit | special_journals_receivable_* | receivable generation (JCARD link) |
| spSpjnlPayGrid/PayReverseEdit | special_journals_payable_* | payable side |
| spVctmpAdd/Edit/GridAdvance/Detail | temp_vouchers_* | temporary vouchers -> clear to TRANS |
| spVctypCombo/InvtyCombo/SpjnlCombo | voucher_type_*_combo | voucher type dropdowns |
| spFundAdjustmentGrid/Update | fund_adjustment_* | ZF/NZF (HCMS linked-server -> OPEN QUESTION) |
| spBackup | backup_run | write | xp_cmdshell -> proposed change |
| spBklogDetail | backup_log_detail | read |
| spEXCEL/EXCEP/EXCER | (no procs found) | — | staging tables unused by procs (OPEN QUESTION) |

### Sales documents
| spQuotnAdd/Edit/Delete/Grid/Combo | quotations_* | CRUD |
| spQitemAdd/Delete/Grid | quotation_items_* | line CRUD |
| spPordrAdd/Edit/Delete/Grid/Combo | sales_orders_* | CRUD (copies QITEM->PITEM) |
| spPitemAdd/Delete/Grid | sales_order_items_* | line CRUD |
| spDchlnAdd/Edit/Delete/Grid/Combo | delivery_challans_* | CRUD (copies PITEM->DITEM) |
| spDitemAdd/Delete/Grid | delivery_challan_items_* | line CRUD |
| spInvceAdd/Grid/Combo/JobCombo | invoices_* | CRUD (copies DITEM->IITEM) |
| spIitemAdd/Delete/Grid | invoice_items_* | line CRUD |
| spRptQuotnSingle/DchlnSingle/InvceSingle | report_*_single | single-document prints |

### Inventory / production
| spInvorAdd/Edit/Delete/Grid | inventory_orders_* | CRUD (dept 170 rule on type 11) |
| spInvtyAdd/Edit/Delete/Grid/Detail | inventory_transactions_* | CRUD (stock in/out + GJ posting) |
| spItemsAdd/Edit/Delete/Grid/Combo | items_* | sellable item types |
| spSupplAdd/Edit/Delete/Grid/Detail/Filter/Combo | supplies_* | consumable stock |
| spPrjobAdd/Edit/Grid/Combo | print_jobs_* | job templates |
| spPrcboCombo | process_board_combo | read |
| spMachnCombo | machine_combo | read |
| spJcardAdd/Edit/Grid/PlanningGrid/GenGrid/GenReceivable | job_cards_* | job cards + receivable generation (BQT×colors×sides×rate) |
| spJdlayGrid | job_delay_grid | read |
| spImpressionGrid | impression_grid | read | machine impressions report |
| spRptInvorDetail | report_inventory_order_detail | read |

### HR
| spEmplyAdd/Edit/Grid/Combo | employees_* | CRUD |
| spEmslbAdd/Delete/Grid/Combo | shift_slabs_* | daily shift calendar |
| spAttndAdd/Add1/Delete/Grid/Grid1/Combo | attendance_* | punch records (+dups proposed drop) |
| spOverTimeDetail | overtime_detail | OT pay calc (mins/60 × salary/30/9 × factor) |
| spRptEmplyAttendance(/_0930) | report_employee_attendance | attendance report (+dup proposed drop) |

### Reports (spRpt* + analytical)
| spRptBalanceSheet | report_balance_sheet | BS from account_balances |
| spRptTrialBalance / PostClosingTrialBalance | report_trial_balance / report_post_closing_trial_balance | GL trial balance |
| spRptGeneralLedger | report_general_ledger | GL detail |
| spRptGjrnlDetail | report_journal_detail | GJ listing |
| spRptIncomeStatement(+Monthwise+Summary) | report_income_statement* | P&L engine |
| spRptExpenseReport / RevenueReport(/1) | report_expense / report_revenue* | expense & revenue |
| spRptCash/BankPaymentByHead, Cash/BankReceiptByHead | report_*_by_head | head-wise vouchers |
| spRptPayment / Receipt / TransDetail | report_payment / report_receipt / report_voucher_detail | voucher listings |
| spRptCostCenter / LiabilityByDept / LiabilityByVendor / LiabilityPaid / SpecialJournal | report_* | sub-ledger reports |
| spRptTemporaryByHead / TemporaryCleared | report_temporary_* | temp voucher reports |
| spMonthlyExpenses / MonthlyIncomeStatement | monthly_expenses / monthly_income_statement | month-wise P&L |
| spPaymentByHead/Dept Detail+Summary, PaymentDetail/Today, ReceiptDetail/Today/NPayment* | payment_*/receipt_* | cash-book style reports |
| spLiabilityDetail / TemporaryDetail | liability_detail / temporary_detail | aging details |
| spWdfExpenseSummary | wdf_expense_summary | WDF schedule |

## Return-code contract (unchanged)
101 success · 1001 insufficient privileges · 1003 invalid login ·
2001 record not found · 2003 version/concurrency conflict · 2004 user-log failure ·
2005+ domain-specific (see each function header).

## Port status (PL/pgSQL, migration 0004+)

**Conventions adopted**
- Write/auth procs: `OUT` params + `RETURNS record`/`integer`; `p_retval` keeps legacy codes (101/1001/1003/2001/2003/2004).
- Read procs: `RETURNS TABLE` with a trailing `retval` column (101 per row); empty set == legacy 2001.
- `sp` prefix dropped; names snake_cased per `docs/db/mapping.md`. T-SQL `@@ERROR`/`@@ROWCOUNT` -> `GET DIAGNOSTICS`; `spUslogAdd` -> `user_log_add(...)`; `HashBytes(''SHA1'')` -> `upper(encode(digest(p,'''sha1''),''hex''))` (requires `pgcrypto`).
- Legacy `BEGIN TRAN`/`COMMIT`/`ROLLBACK` -> single PL/pgSQL function = one transaction; log-failure path raises errcode `VGR01` caught to return 2004 with writes rolled back to the block savepoint.
- `CHARINDEX(x||'','',col)>0` privilege substring match -> `position((x||'','') in col) > 0`.

**Ported so far (migration `0004_functions_security.sql`, 32 functions)**
users_login, authenticate_user, users_authenticate, user_log_add, check_version_no,
users_add/delete/edit/edit_1, users_detail/grid/grid_1, user_combo, user_log_detail,
user_module_grid, user_privilege_add/delete/detail/grid/update_all/update_none/update_single,
user_type_combo, companies_combo, feature_list, module_list, object_combo, object_detail,
operation_code_combo, status_combo, status_spjnl_combo, status_reverse_spjnl_combo.

**Porting notes / deviations**
- `spUsprvDetail1.sql` actually contains a *VENDR* detail query (legacy copy-paste bug) -> dropped, covered by `vendor_detail`.
- `spUsersEdit1.sql` contains `CREATE PROC spUsersEdit` (full version) -> ported as `users_edit_1`; plain `spUsersEdit` kept as the simpler legacy variant.
- `YOPRN.VCYNCODE/VCYNDESC` referenced by legacy privilege procs does not exist in the schema dump -> mapped to `operation_codes.code/description`.
- `USERS.VCUSMODL` (assigned-objects XML) has no column -> `users_detail.vcasobjt` returns NULL; `user_privilege_update_all` falls back to module-grant coverage.
- `authenticate_user` legacy ignored `p_inamcode`; `company_id` filter added (security fix, same class as spec bug list).

**Pending approval � proposed drops**
- `sp*Diagram*` (7 files): SQL Server diagram-layout helpers, no business logic -> drop.
- `spAttndAdd1`, `spRptEmplyAttendance_0930`, `spRevenueReport1`: duplicate/alt variants -> merge into base function with a flag param or drop (pending your call).
- `spBackup`: uses `xp_cmdshell` + hardcoded `sa` password -> drop; replace with `pg_dump` tooling outside the DB.

**Remaining to port** (~218): all master-data CRUD (mechanical pattern already established), voucher/ledger write procs (trans_*, fund_*, gjrnl_*, spjnl_*, vctmp_*), print cycle (quotn/pordr/dchln/invce/jcard), HR/payroll, imports (hcms/zf*/invtyimp), and ~35 report functions. Porting continues in domain batches.

## Accounting core (migration `0010_functions_accounting.sql`, 17 functions)

Ported business procedures for vouchers (TRANS), general journals (GJRNL),
special journals (SPJNL), period closing and ledger reports.

**Functions**
- `assert_period_open(company, date)` — rejects writes into closed periods (errcode VGR04).
- `check_journal_pair_balance()` + deferred constraint trigger on `journal_entries` — every `pair_number` must net to zero at commit (VGR02).
- `resolve_account(company, name, fallback)` — control accounts by name, seeded-id fallback (replaces legacy hardcoded 100/101/200/120).
- `journal_document_create(...)` — spGjrnlAdd core: validates legs (amount>0, account exists, direction), requires debit=credit, allocates `GJ-n` pair numbers under advisory lock, inserts legs, applies balances when status=90.
- `apply_leg_to_balance(leg)` — upserts `account_balances` (debit +, credit -).
- `voucher_create_draft/transition/post/reverse` — spTransAdd core: VCTYP counter numbering (`ACR-0001`), draft->approved->posted->reversed; posting books balanced legs + moves cost-center cash/bank; reversal creates `REV-` mirror voucher + swapped legs.
- `journal_approve/post/reverse` — pair-level transitions; post applies balances; reverse creates mirror document.
- `special_journal_create_draft/transition/post/reverse` — spSpjnlAdd/Pay/Rec cores: payable DR expense/CR AP, receivable DR AR/CR income.
- `accounting_period_close(company, year, month, user)` — upserts closed period.
- `trial_balance(company, from, to)` / `account_ledger(company, account, from, to)` — report queries over posted legs.

**Deliberate deviations from legacy**
- Single-transaction functions; no COMMIT inside procs.
- ids via `max(id)+1` under `pg_advisory_xact_lock` (legacy used IDENTITY-style counters inconsistently).
- debit=credit enforced in DB (function check + deferred trigger), not just app code.
- Period closing enforced at the DB layer for all document types.
- Hardcoded control-account ids replaced by name resolution with fallback.
