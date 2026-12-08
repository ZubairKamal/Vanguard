# Vanguard ERP — Legacy System Specification

Documentation of the legacy ASP.NET WebForms system in `D:\VanguardERP\reference`,
reverse-engineered from its source code and the restored SQL Server database
(`PR.bak` → database `VanguardRef`). Purpose: blueprint for rebuilding the system
in the new stack (Next.js + NestJS + PostgreSQL) with identical business behaviour.

## Contents

- [modules-and-screens.md](modules-and-screens.md) — module list, every screen (UC/page), and workflows
- [data-model.md](data-model.md) — tables, relationships, lookup/status codes
- [procedures.md](procedures.md) — every stored procedure: parameters, rules, calculations
- [security.md](security.md) — login & permission logic
- [reports.md](reports.md) — report catalogue
- [bugs-and-open-questions.md](bugs-and-open-questions.md) — defects/flaws not to repeat + OPEN QUESTIONs

## Source material

- WebForms app: `reference/` (sln `OFHMS`, `App_Code`, `UC/*.ascx`, `Report/*.rdlc`, `Default.aspx`, `Login.aspx`, `Report.aspx`, `web.config`)
- Database: SQL Server backup `Reference/PR.bak`, restored as `VanguardRef`
- Extracted schema dump: `.restore/schema/` (procs/, funcs/, views/, tables/, all_tables.sql, proc_digest.txt)

## High-level architecture

- Single-page shell: `Default.aspx` loads user controls (`UC/*.ascx`) dynamically.
  Menu tree comes from `spYmodlList` / `spYfeatList`; feature code → UC name via `App_Code/Constants.resolveControlName`.
- Data access: `App_Code/DAL.cs` / `DB.cs` / `Common.cs` build `SqlCommand`s calling stored procedures by name; parameters prefixed `@p`.
- Every write proc: `BEGIN TRAN` → insert/update/delete → `spUslogAdd` audit → `COMMIT`; on failure `ROLLBACK`.
- Every business table carries `INAMCODE` (company/account master, hard-coded 10 = "VISION ENTERPRISE" in most places) and `INYSCODE` (status from `YSTTS`). Optimistic concurrency via a `*VRSN` int column.
- Return-value convention: `101` success, `2001` not found / nothing changed, `2003` version conflict ("another user modified"), `2004` user-log failure, `2011` receivable already generated, `1001` insufficient privilege, `1003` invalid user, `2002` insufficient fund.
- Money is `MONEY` everywhere; quantities like sheet counts are stored in "reams-like" units multiplied by 1000 in some displays (`MNJCPQTY * 1000` = sheets).
