# Bugs, Security Flaws & OPEN QUESTIONs

## Security flaws — must NOT repeat
1. **Plaintext DB credentials in `web.config`** — multiple connection strings contain `sa`/`apex` in clear text. New system: secrets manager/env only.
2. **Unsalted SHA1 passwords** in `USERS.VCUSPSWD`. → bcrypt/argon2.
3. **`spBackup` enables `xp_cmdshell`** and executes `CreateDirectory.bat` — OS-level command execution from SQL. Never expose OS shell from DB layer.
4. **Session-only auth, `@pINUSCODE` trusted from client code-behind** — any caller can pass another user's code; procs don't re-verify. New system: server-side auth context, fail-closed permission checks on every endpoint.
5. **CHARINDEX substring privilege check** — `VCOPCODE` string matched by substring, so code `10` matches `100`,`101`,… and `20` matches `120`. Must use exact set membership.
6. **Linked-server cross-database reads** (`[DATABASE\SQL2008].HCMS…`, `WDF.dbo`, `ACCNT09`) with hardcoded server names — breaks on any other host; also bypasses company scoping.
7. **No parameterization risk noted** (SqlCommand params used — good) but raw `@SEARCH` LIKE concatenation inside procs is safe only because it's a parameter; keep that pattern.

## Bugs / fragile logic — do not replicate
8. **Money formatted via `LEFT(CONVERT(VARCHAR(15), x, 1), LEN(...)-3)`** everywhere — chops last 3 chars assuming ".00"; breaks on thousands separators/negatives/decimals. Use real decimal + format in UI.
9. **`spQuikView` references WDF../RESEARCH../PHMMD cross-DB objects** — will fail outside original topology.
10. **`SELECT @pVCSJDESC = …` overwrites description** in SPJNL flows (variable reuse).
11. **Commented-out cost-center check** in `spSpjnlRecAdd` — receivable creation skips a validation payable enforces.
12. **`COMMIT` instead of `ROLLBACK` on some edit error paths** (e.g. version-conflict branches commit an empty transaction — harmless but sloppy; some paths commit partial work).
13. **Missing `SET NOCOUNT ON`** in several procs → extra result sets confuse readers.
14. **Dead code**: `Default - Copy.aspx`, `JobCard - Copy.ascx`, `Customer1.ascx`, `*1` proc/table variants (SPJNL1, VCTMP1, TRANS Grid1, Users Edit1/Grid1, Attnd Add1/Grid1, TITLE1, VENDR1, MORDR/MORDR1/MATRL legacy) — do not port.
15. **`spInvtyAdd`**: `@INVTCODE` selected twice in same SELECT (harmless dup); GJ only for issue (12), receipt relies on prior payment voucher — undocumented assumption.
16. **`spJcardAdd`**: impressions `MNJCIMPR = MNJCSBQT × INJCCOLR × INJCSIDE` computed from PRJOB values, ignoring passed `@pMNJCIMPR` param (param unused — likely bug or intentional).
17. **`spDchlnAdd` bug**: `SET @ROWCNT = @@ROWCOUNT` after `SELECT TOP 1` re-reads rowcount of the SELECT (always 1) instead of tracking table rows — loop termination relies on `DELETE FROM @DITEM`; works but fragile.
18. **`spFundAdjustmentUpdate`**: `UPDATE CSTCN SET MNCCBANK = MNCCBANK + MNZNAMNT … FROM ZFNZF` — `MNZNAMNT` is not a CSTCN column; relies on ZFNZF join exposing it. Also debit side inserts negative amount (ZF) — sign conventions confusing.
19. **`spCostCenters`**: liability join maps `INDPCODE` account codes (100,150,120,70,210,380) to cost-center codes via hardcoded CASE — hospital legacy remnant.
20. **Overtime**: `DIFFRENCE` can go negative (early leave) and is still paid? — `SUM(DIFFRENCE)` includes negatives; night shift hardcodes 900 min; salary assumed /30 days /9 hrs regardless of EMSLB.
21. **`spMonthlyExpenses` period builder** constructs dates via string concat (`'0'` padding hacks, February/leap-year special-casing) — error-prone; replace with proper date math.
22. **Status semantics unclear**: INYSCODE 20/30 meaning unknown; edit procs map 30→20 silently.
23. **Hardcoded account codes everywhere**: 100/101 cash/bank contra, 401 printing income, 413 donation, 556 excluded contra, 563/564 store/prepaid, 2000 P&L, dept 20 production, dept 170 inventory-receipt, cost centers 90/100/150/160/170 ZF pools — must become configurable seed data, not literals.
24. **`spUsersDelete`/privilege procs**: privilege rows deleted by string ops on VCOPCODE — corruption risk.
25. **Report procs return pre-formatted strings** — UI can't re-sort/re-calculate; return numerics.

## OPEN QUESTIONs (cannot determine from source)
- Exact `YSTTS` seed rows (meanings of INYSCODE 20, 30, 50, 60, 70, 80 per document type).
- `VCTYP` seed rows: full voucher-type list, counters, prefixes per INAMCODE.
- `YOBJT/YFEAT/YMODL` seed data: complete feature→screen→permission matrix (partially in Constants.cs/MyEnums.cs — needs DB dump).
- Whether INAMCODE is truly single-company (10) or multi-company in production; all procs accept it but many hardcode 10.
- `MNJC*C/P/D/S/U/L/TAMT` component amount meanings on JCARD (C= ?, likely Consumables/Paper/Die/etc. — confirm with user).
- `VENDR` vs `CUSTM` duplication: which is authoritative for sales customers (QUOTN uses INCSCODE→CUSTM; JCARD uses INVNCODE→VENDR).
- `EXCEL/EXCEP/EXCER` staging tables: which import feature uses them (no matching proc found).
- `EMLOG`, `MATRL`, `MORDR`, `PGDIP`, `RSRCH`, `FATWA`, `STATS`, `DELAY` usage — some appear orphaned/legacy.
- `spAttndAdd1`, `spUsersEdit1`, `spUsersGrid1`, `spTransGrid1`, `spJcardGenGrid` "1" variants — which are live.
- Whether invoices/challans are intentionally non-editable (no Edit/Delete procs for INVCE/DCHLN items exist? — DCHLN has Edit/Delete; INVCE does not).
- Multi-user/session timeout behaviour, password reset flow (none found).
- `TICSTERM`/`TIVNTERM` usage in due-date calculations (SPJNL.DTSJDUED appears unused).
- Exact RDLC↔proc parameter mapping per report (Report.aspx host passes params; per-report wiring not fully traced).
- Whether `MNJCPQTY`/`MNJCSQTY` ream→sheet ×1000 convention is consistent (planning grid multiplies by 1000 for display).
