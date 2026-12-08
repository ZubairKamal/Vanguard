# Login & Permission Logic

## Login flow
1. `Login.aspx` → `spUsersLogin`: SELECT USERS by `VCUSIDNT`; compare `VCUSPSWD` to `HASHBYTES`-equivalent — actually **SHA1 hex** of the password computed in app code (`Common.cs`/`DAL.cs`). Success returns user row; page sets `Session["INUSCODE"]`, `Session["INAMCODE"]` (and similar keys).
2. `Default.aspx` shell: calls `spYmodlList` (modules), `spYfeatList` (features per module), builds menu; each feature maps to a UC via `Constants.resolveControlName`; UC loads on demand.
3. Every UC calls `spUsersAuthenticate`/`spAuthenticateUser` before showing data and before writes — the check queries `USPRV.VCOPCODE` for the object+operation code.

## Permission model
- Objects: `YOBJT.INOBCODE` (numeric object ids seen: 70 ACCHD-restore?, 130 INVTY/INVOR, 310 QUOTN, 320 QITEM, 360 DCHLN, 370 DITEM, 390 INVCE, 400 PORDR, 420 IITEM, 540 JCARD, 560 EMPLY, 570 EMSLB, 580 ATTND, 590 PRJOB …). `VCOBIURL` stores UC/page name.
- Operations (`YOPRN`/`MyEnums.Objects`×`Operations`): VIEW=10, ADD=20, DELETE=30, EDIT=40, DISCARD=50, RESTORE=60.
- `USPRV.VCOPCODE` is a concatenated string of granted codes; `spAuthenticateUser` does `CHARINDEX(code, VCOPCODE)` — substring match (see bugs).
- `USMOD`/`USTYP` gate module-level access.
- Session is the only identity carrier — no per-request token; every proc trusts `@pINUSCODE` passed from code-behind (server-trusted in WebForms, but must become server-verified auth in new system).

## Passwords
- Stored as unsalted SHA1 hex in `USERS.VCUSPSWD` — trivially reversible via rainbow tables. New system: bcrypt/argon2 + salt.

## Audit
- `USLOG` written by `spUslogAdd` inside every write transaction: user, account, object code, operation code, key value, timestamp, description.
