# Data Model

All tables live in one database (original name `VSION20`/`Accounts_dat`, restored as `VanguardRef`). Naming: `IN*` = int key, `VC*` = varchar, `MN*` = money, `DT*` = datetime, `BT*` = bit, `TI*` = tinyint. Most business tables have `INAMCODE` (company; 10 = Vision Enterprise) and `INYSCODE` (status) and a `*VRSN` version int.

## Core accounting

| Table | Key columns | Notes |
|---|---|---|
| ACCHD | INACCODE PK, VCACNAME, INACPRNT (parent account type), VCACDESC, BTACDEBT, MNACBALN, INYSCODE, INACVRSN | Chart of accounts. INACPRNT nature drives debit/credit bifurcation in reports: parents 1,5,7 → credit-nature; 2,3,4 → debit-nature (per spDashboard/spMonthly*). GLDGR mirrors balances for trial balance view. |
| DEPTT | INDPCODE PK, VCDPACRN, VCDPDESC, INDPVRSN | Departments (also used as cost-centre-ish dimension on vouchers). |
| CSTCN | INCCCODE PK, VCCCACRN, VCCCDESC, MNCCOCSH/MNCCCASH (opening/current cash), MNCCOBNK/MNCCBANK (opening/current bank), INCCTRCN (trans counter), INCCTMCN (temp counter), INCCGJCN (GJ counter), DTCCZFNZ (last ZF/NZF sync), INCCVRSN | Cost centers / cash pools. CCLOG logs transfers. |
| TRANS | INTRCODE PK, INVTCODE (1 cash pay, 2 cash rec, 3 bank pay, 4 bank rec), VCTRNMBR, BITRVNMB, DTTRDATE, INACCODE, INDPCODE, VCTRTITL/DESC, MNTRAMNT, MNTRCBAL/MNTRBBAL (running balances), INCCCODE, VCTRINVC/CHQD/MNTH, INTRVRSN | Payment/receipt vouchers. |
| GJRNL | INGJCODE PK, INVTCODE (11 debit, 12 credit), VCGJNMBR (pair number), BIGJVNMB, DTGJDATE, INACCODE, INDPCODE, VCGJTITL/DESC, MNGJAMNT, VCGJMNTH, INAMCODE, INVNCODE, INETCODE (employee type?), VCGJRTYP, INGJREFR, INGJVRSN | General journal — always balanced pairs. |
| SPJNL | INSJCODE PK, DTSJENTD/DTSJDUED/DTSJPDAT, INVNCODE, MNSJAMNT, MNSJPAID, VCSJINVC, INDPCODE, INACCODE, VCSJDESC, INVTCODE (11 payable, 12 receivable), INCCCODE, INJCCODE (links to JCARD), INSJVRSN | Special journal = liabilities & receivables sub-ledger. SPJNL1 is an older/backup copy. |
| VCTMP | INTMCODE PK, VCTMNMBR, BITMVNMB, DTTMDATE, INACCODE, INDPCODE, VCTMTITL/DESC, MNTMAMNT, MNTMPAID, DTTMPDAT, INCCCODE, INTMVRSN | Temporary vouchers; cleared (status 60) converts to TRANS. VCTMP1 legacy copy. |
| VCTYP | INVTCODE+INAMCODE, VCVTDESC, VCVTACRN (voucher prefix), INVTCNTR | Voucher-type counters: TRANS types, GJ type=7, INVTY types 11/12. |
| TITLE | INTLCODE PK, VCTLDESC | Cheque/title register (auto-inserted by spTransAdd). TITLE1 legacy. |
| ZFNZF | INZNCODE PK, INVTCODE, DTZNDATE, INACCODE, INCCCODE, VCZNDESC, MNZNAMNT, INYSCODE | Zakat/Fitr adjustment staging. |
| BKLOG | INBKCODE PK, DTBKDATE, INUSCODE, VCBKDESC | Backup log (spBackup). |
| EXCEL/EXCEP/EXCER | staging tables | Excel import staging for TRANS/SPJNL. |
| GLDGR | INACCODE, BTTBDEBT, MNTBBALN | General-ledger balances for VWTRBAL view. |

## Sales documents (print shop)

| Table | Notes |
|---|---|
| QUOTN | INQTCODE PK, INCSCODE (customer), VCQTOREF/VCQTYREF + dates, MNQTAMNT, TICSTERM (payment days), INQTVRSN. QITEM: INQICODE PK, INQTCODE, INITCODE (item type), INQIQNTY, MNQIRATE, VCQIDESC, INQIVRSN. |
| PORDR | INPOCODE PK, INCSCODE, VCPOSACC, VCPONMBR, DTPODATE, VCPOADDR, MNPOGSTX, MNPOAMNT, DTPODLVR, INQTCODE (source quotation), INPOVRSN. PITEM mirrors QITEM shape. |
| DCHLN | INDCCODE PK, VCDCYREF/VCDCNMBR, DTDCDATE, INCSCODE, INPOCODE, INDCVRSN. DITEM mirrors. |
| INVCE | INICCODE PK, INCSCODE, VCICNMBR, DTICDATE, MNICGSTX, MNICAMNT, INDCCODE (source challan), INICVRSN. IITEM mirrors. |
| Items header chain rule: each level copies the previous level's lines with `desc + ' -- auto generated'`. |

## Inventory

| Table | Notes |
|---|---|
| INVOR | INODCODE PK, INVTCODE (11 receipt / 12 issue), DTODDATE, VCODINVC/DTODINVC, VCODTITL/DESC, INDPCODE, MNODAMNT, INODVRSN | Inventory order header. For INVTCODE=11, dept forced to 170 (hardcoded in spInvorAdd). |
| INVTY | INIVCODE PK, INODCODE, INSPCODE (supply), INVTCODE, DTIVDATE, VCIVINVC/DTIVINVC, VCIVTITL/DESC, INDPCODE, INIVQNTY, MNIVRATE, INIVVRSN | Stock movement line. Issue (12) decrements SUPPL.INSPQNTY and posts GJ DR 564 store expense / CR 563 prepaid expense (rate×qty); receipt (11) only increments. |
| SUPPL | INSPCODE PK, VCSPDESC, INSPQNTY, INSPVRSN | Consumable stock with quantity. |
| ITEMS | INITCODE PK, VCITTYPE, VCITBRAN, VCITSIZE, VCITMATR, VCITPROC, INITVRSN | Sellable item types used on quotation/PO/challan/invoice lines. |

## Production

| Table | Notes |
|---|---|
| PRJOB | INPJCODE PK, VCPJDESC/TYPE, INVNCODE, VCPJCOMP, VCPJBORD, VCPJPSIZ, VCPJCSIZ, INPJPRUP, VCPJSSIZ, INPJCOLR, INPJSIDE, MNPJRATE, INPJVRSN | Printing-job master/spec template. |
| JCARD | INJCCODE PK, INMCCODE (machine), INVNCODE, INICCODE, VCJCCOMP, INPCCODE (→PRJOB), VCJCPSIZ/MNJCPQTY (press size/qty, reams→×1000 sheets), VCJCSSIZ/MNJCSQTY, MNJCSBQT (bulk qty), INJCCOLR, INJCSIDE, MNJCIMPR (=BQT×COLR×SIDE impressions), MNJCRATE, DTJCDATE/SDAT/EDAT, INJCMKR1/2 (makeready?), VCJCCSIZ, MNJC*C/P/D/S/U/L/TAMT component amounts, MNJCAMNT total, VCJCREMK, INJCVRSN | Job card. INYSCODE 80 = receivable generated. |
| JDLAY | INJDCODE PK, DTJDDATE, INDLCODE (→DELAY reason), INJCCODE, INMCCODE, DTJDSDAT/DEDAT, VCJDREMK, INJDVRSN | Job/machine delay log. |
| MACHN | INMCCODE PK, VCMCACRN, VCMCNAME | Machines; acronyms SORM/SORK drive impression pivots and GJ accounts. |
| DELAY | INDLCODE PK, INDLDESC | Delay reasons. PRCBO: INPCCODE, VCPCDESC (process/board combos for JDLAY display). |

## HR

| Table | Notes |
|---|---|
| EMPLY | INEMCODE PK, VCEMACRN/TITL/NAME/FNAM, INDSCODE (designation?), VCEMOJDS, INETCODE (→ENTYP/EMTYP), INDPCODE (dept), MNEMSALR (monthly salary), MNEMFSAL (OT factor, default 1.5), INEMALLW (allowance), NIC/ADDR/CONT/QLFC, DTEMJOIN/RSGN, DTEMSIIN/DTEMSIOF (default shift), INEMWKHR (weekly hrs, default 9), INEMALEV/CLEV/SLEV/STLEV (leave balances), INEMVRSN | Employee master. |
| EMSLB | DTEMDATE PK, DTEMSIIN/DTEMSIOF, INEMWKHR (computed DATEDIFF HH), BTEMOFFD | Daily shift slab calendar; one row per date. |
| ATTND | INEMCODE+DTATDATE+DTATTIME+TIATTYPE | Punch records: 1 in, 2 out, 3 night shift, 4 off-day in, 5 off-day out. No version col. |
| EMLOG | INELCODE PK, INEMCODE, DTELSIIN/DTELSIOF, TISGCODE, TILTCODE | Employee log (unused by current procs — OPEN QUESTION). |
| ENTYP | INETCODE PK, VCETNAME | Employee type. EMTYP: INETCODE, VCETTYPE (type detail). |

## Masters / parties

| Table | Notes |
|---|---|
| VENDR | INVNCODE PK, VCVNACRN ('REC' customer / 'PAY' payable), VCVNTITL/NAME/ADDR, MNVNAMNT (running balance), TIVNTERM (terms days), MNVNRATE, INVNVRSN | Single party master for customers & vendors. VENDR1 legacy. |
| CUSTM | INCSCODE PK, VCCSACRN/TITL/NAME/ADDR/CONT, MNCSAMNT, TICSTERM, VCCSGSTN/NTNN, INCSVRSN | Sales customers (distinct from VENDR 'REC'?). VCONT: contacts per customer/vendor (INVNCODE or INCSCODE). |
| ACMST | INAMCODE PK, VCAMDESC, VCAMGSTN, VCAMNTNN, VCAMADDR/CONT | Account master (companies). |
| USTYP | INUTCODE, VCUTNAME, VCUTMODL | User types → module list string. |

## Security / audit

| Table | Notes |
|---|---|
| USERS | INUSCODE+INAMCODE PK-ish, VCUSIDNT (login id), VCUSNAME, VCUSPSWD (SHA1 hex), INUTCODE (type), INDPCODE, BTUSLOGN, INOBCODE, INUSVRSN | Users. Superuser = INUSCODE 10 / INAMCODE 10 protected from privilege delete. |
| USPRV | INUPCODE PK, INUSCODE, INAMCODE, INOBCODE (object), VCOPCODE (ops string) | Per-user privileges. |
| USMOD | INUMCODE PK, INUSCODE, INAMCODE, TIYMCODE | Per-user module grants. |
| USLOG | INULCODE PK, INUSCODE, INAMCODE, INOBCODE, INOPCODE, DTULTIME, INULKEYV, VCULDESC | Audit trail written by every write proc. |
| YMODL/YFEAT/YOBJT/YOPRN/YODES/YPRVL/YSTTS/YOB* | lookup | Module tree, features, objects (UC names + URLs), operations (codes+descs), privilege matrix, statuses. |

## Status codes (INYSCODE via YSTTS)
Observed: 10 entered, 20 ?, 30 ? (edit maps 30→20), 40 discarded, 50 cleared/paid?, 60 temp cleared, 70 reversed, 80 receivable generated (JCARD). Exact YSTTS seed data: OPEN QUESTION (dump rows to confirm).

## Relationships (logical; few enforced FKs)
QUOTN→CUSTM; QITEM→QUOTN,ITEMS. PORDR→QUOTN,CUSTM; PITEM→PORDR. DCHLN→PORDR,CUSTM; DITEM→DCHLN. INVCE→DCHLN,CUSTM; IITEM→INVCE. INVTY→INVOR,SUPPL; INVOR→DEPTT. SPJNL→VENDR,DEPTT,ACCHD,CSTCN,JCARD(optional). TRANS/GJRNL→ACCHD,DEPTT,CSTCN,VCTYP. JCARD→MACHN,PRJOB,VENDR,INVCE. JDLAY→JCARD,MACHN,DELAY. ATTND/EMSLY→EMPly→DEPTT,ENTYP. USPRV→USERS,YOBJT,YOPRN.
