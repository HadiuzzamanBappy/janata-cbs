# New Core Readiness: Workbench gRPC → REST

What the workbench needs from the new REST core before it can replace the gRPC core: every request it sends, every reply field it reads, the vocabulary that differs, the rules the core must guarantee, and the migration plan. Built from the code at `c5146bd`, the REST samples in `mock/db/.rawResponse/rest/` and the core's Java enums (`RequestType`, `RecordFunction`, `RecordStatus`, `ResponseStatus`, `AuditField`). As of 2026-11-29.

The new core confirms **6 of the 21** things the workbench asks for; **14 need an answer** from the core team and **1 (hold) has no equivalent**. Each gap is closed either by a core change or by one translation rule at the workbench's boundary; no screen changes.

---

## 1. Requests: what the workbench sends and its REST equivalent

The new core has 4 request types (`GET`, `PUT`, `DEL`, `REV`) and a `recordFunction` per type; the workbench uses its own verbs. **Confirmed** rows are backed by a saved REST request/reply sample. Every request is a `POST` with a `{ context, data }` body; login goes to `/auth/login`, everything else to `/transaction`.

| #   | What the workbench does                    | Sends today (gRPC)                               | New core (REST)                                                                   | Status          |
| --- | ------------------------------------------ | ------------------------------------------------ | --------------------------------------------------------------------------------- | --------------- |
| 1   | Sign in                                    | `LoginProcess` (username, password)              | `POST /auth/login`                                                                | Confirmed       |
| 2   | Open a record                              | `GET` + `S`, recordId                            | `GET` + `S`, `data.recordId`                                                      | Confirmed       |
| 3   | List records (lists, lookups, any control) | `GRL` + `L`, criteria                            | `GET` + `L`, `data.queryData { listMode: RECORDS, idQuery, perPage, curPage }`    | Confirmed       |
| 4   | Search record IDs (key field lookup)       | `SBI` + `L`, recordId pattern                    | `GET` + `L`, `queryData.listMode: IDS`                                            | Confirmed       |
| 5   | Save a new record                          | `PUT` + `I`, fields flat in `data`               | `PUT` + `N`, `data { recordId, record }`                                          | Confirmed       |
| 6   | Save an amended record                     | `PUT` + `I`, fields flat in `data`               | `PUT` + `U`, `data { recordId, record }`                                          | Confirmed       |
| 7   | Allocate a new record ID                   | `GNI` + `I`                                      | `GET` + `ID` (enum: "replacement for GNI"); reply shape unknown                   | Needs answer    |
| 8   | Delete a pending (UA) record               | `PUT` + `D`                                      | `DEL` + `D`; no sample                                                            | Needs answer    |
| 9   | Authorize a record (checker)               | `AUT` + `A`                                      | `GET` + `A` is "selection for authorization": which call commits it?              | Needs answer    |
| 10  | Reverse an authorized record               | `REV` + `R`                                      | `REV` + ? or `GET` + `R`?                                                         | Needs answer    |
| 11  | Hold a draft                               | `HLD` + `H`                                      | none; core `H` means history restore                                              | Missing in core |
| 12  | Read a model definition                    | `GMC` on `MODEL.CONFIG`                          | ?                                                                                 | Needs answer    |
| 13  | Save / authorize a model definition        | `SMC` / `AMC` on `MODEL.CONFIG`                  | ?                                                                                 | Needs answer    |
| 14  | Read a screen (form layout + model)        | `GFC` on `CONFIG.FORM`                           | ?                                                                                 | Needs answer    |
| 15  | Save a form layout                         | `SFC` on `CONFIG.FORM`                           | ?                                                                                 | Needs answer    |
| 16  | Read an inquiry definition                 | `GET` + `S` on `INQUIRY`                         | probably row 2 on `INQUIRY`: confirm                                              | Needs answer    |
| 17  | Run an inquiry (filters, paging)           | `INQ` + `S`, `queryString`, `curPage`, `perPage` | ?                                                                                 | Needs answer    |
| 18  | Load the user's menu                       | `GUM` on `MENU.TREE`                             | ?                                                                                 | Needs answer    |
| 19  | Branch list (branch switch, lookups)       | `GRL` + `L` on `BRANCH`                          | probably row 3 on `BRANCH`: confirm                                               | Needs answer    |
| 20  | Change password                            | `CPW` (`currPass`, `newPass`)                    | ?                                                                                 | Needs answer    |
| 21  | Save / delete menu tree entries            | `PUT` on `MENU.TREE`                             | probably rows 5, 6, 8 on `MENU.TREE`: confirm                                     | Needs answer    |

Rows 12–18 matter most: every screen, inquiry and menu is built from them, so no screen opens on the new core until they are answered. Rows 2–6 are confirmed as calls, but their replies still miss the audit block (§3).

Where each request is built today: `src/lib/cbs-client/payloads/` (`base-model.ts`, `model-config.ts`, `form-config.ts`, `inquiry.ts`, `menu-tree.ts`, `system-directories.ts`), plus `src/app/api/change-password/route.ts` (CPW) and `src/app/api/session/route.ts` (branch list).

---

## 2. Login reply: fields the workbench needs

The REST login reply has every field name the workbench uses, but sends 4 of them as `null`; one of those (`accessibility`) blocks all work. Two fields are renamed from the gRPC reply. Parsed by `parseAuthWirePayload()` in `src/lib/data-parsers/auth-parser.ts`.

| Field                               | REST sends                | What the workbench does with it                                                                              | Needed                                      |
| ----------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `jwtToken`                          | yes (was `token`)         | Bearer token on every later request                                                                          | Required: login fails without it            |
| `userId`                            | yes                       | Session user; compared with `recInputter` for Four-Eyes                                                      | Required                                    |
| `branchCode`                        | yes                       | Session branch, sent on every request                                                                        | Required                                    |
| `accessibility`                     | **null**                  | RIDASHL rights; the BFF refuses any request the user has no right for (403) and the UI disables its buttons  | Required: with null, every request is refused |
| `mustChangePassword`                | yes (was `initLogin`)     | Forces the password-change screen before the dashboard                                                       | Required (security)                         |
| `commandLine`                       | **null**                  | Allows typing commands in the command bar                                                                    | Should send `true` / `false`                |
| `userRole`                          | **null**                  | Shown in the sidebar and profile                                                                             | Nice to have                                |
| `userStatus`                        | **null**                  | Shown as Active / Inactive in the profile                                                                    | Nice to have                                |
| `fullName`, `branchName`, `txnDate` | yes                       | Sidebar, profile, business date                                                                              | Have                                        |

`accessibility` may be sent as `"RIDASHL"`, `["R","I",…]` or `"R, I, D"`. `userId` (`MA0329900`) differs from the sign-on name (`MA032990`): fine, as long as the core writes the same `userId` form into `recInputter`.

---

## 3. Reply contents the workbench reads

The biggest reply gap is the audit block: the REST record replies (`getListItem`, `putInsert`, `putUpdate`, `putUpsert`) carry no `auditData`, and without `recInputter` the BFF refuses every authorize (Four-Eyes fails closed, `verifyFourEyes` in `src/app/api/_lib/record-guards.ts`). Every reply is the envelope `status`, `statusCode`, `message`, `errors`, `idempotencyKey`, `timestamp`, `data`; the table lists what `data` must hold. Field lists come from the gRPC samples in `mock/db/.rawResponse/grpc/`.

| Reply to                    | `data` must hold                                                                                                                         | Used for                                                                    | REST today                                          |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------- |
| Open a record (row 2)       | the record's fields + `auditData { recStatus, recCurrNumber, recInputter, recInputTime, recAuthorizer, recAuthTime, recBranchCode }`     | Form values; status badge; which actions are allowed; Four-Eyes; version check | Fields under `data.record`; **no audit block**     |
| Save (rows 5, 6)            | the saved record + its new `auditData`                                                                                                   | Showing the new status (UA) and version after save                          | Record under `data.record`; **no audit block**     |
| List records (row 3)        | `records[]`, each with `recordId`, its fields and `auditData`                                                                            | Lists, lookups, row actions in inquiries                                    | `records[{ recordId, record }]`, **no audit block** |
| Search IDs (row 4)          | `recordIds[]` (was `records[{ recordId }]`)                                                                                              | Key-field lookup                                                            | Have                                                |
| New ID (row 7)              | `recordId`                                                                                                                               | Prefilling the key of a new record                                          | Unknown                                             |
| Model definition (row 12)   | `DESCRIPTION`, `TABLENAME`, `PREFIX`, `USERDEFINEID`, `AUTHORIZE`, `SERVICEPATH`, `IDDEF`, `PROPERTIES[]` (`SN`, `NAME`, `LABEL`, `TYPE`, `LENGTH`, `REQUIRED` …), `auditData` | Building every form and its validation                     | Unknown                                             |
| Screen (row 14)             | the model above + `FORMCONTROL { frmDescription, authNumber, frmElements, rtnValidate, rtnBeforeAuth, rtnAfterAuth, auditData }`         | Drawing every form                                                          | Unknown                                             |
| Inquiry definition (row 16) | `INQInfo` (controller, page size, branch-wise, fixed selection, service path), `INQSelectField[]`, `INQDef[]`, `INQCmds[]`, `auditData`  | Building every inquiry and pinning branch filters on the server             | Unknown                                             |
| Run inquiry (row 17)        | `records[]` (each with `recordId`, columns, `auditData`) + `total` (or `totalRecords` / `totalCount`)                                    | Result grid and paging                                                      | Unknown                                             |
| User menu (row 18)          | `records[]` tree: `id`, `menuId`, `label`, `command`, `isVisible`, `children[]`                                                          | Sidebar menu and command search                                             | Unknown                                             |
| Branch list (row 19)        | `records[]` with `recordId`, `branchTitle`, `isActive`                                                                                   | Branch switcher; the server checks a switched branch exists                 | Unknown                                             |

The workbench can flatten `{ recordId, record }` into the shape it reads, so that nesting needs no core change. The missing `auditData` does need one: it cannot be derived on the workbench side.

---

## 4. Vocabulary to align

Three vocabularies differ between the core and the workbench. The workbench can translate all of them at its boundary, but the mapping must be agreed, because two of them affect money and authorization.

### Response status

The workbench keeps the same idempotency key after an `ERROR` (a retry cannot double-post) and issues a fresh key after a `FAIL` (`src/components/cbs-screen/hooks/use-idempotent-send.ts`). So an outcome that is not final must arrive as "not final". The workbench knows `SUCCESS`, `FAIL`, `ERROR`, `RECORD_NOT_FOUND`, `RETRY`; today any other value is logged and read as `ERROR`.

| Core `ResponseStatus`             | Workbench should read it as | Why                                                           |
| --------------------------------- | --------------------------- | ------------------------------------------------------------- |
| `SUCCESS`                         | SUCCESS                     | —                                                             |
| `FAILED`, `REJECTED`, `CANCELLED` | FAIL                        | Final; the user may resubmit with a new key                   |
| `ERROR`                           | ERROR                       | Retry keeps the key                                           |
| `PENDING`, `PROCESSING`, `UNKNOWN` | ERROR                      | Outcome unknown: a retry must reuse the key, never a new one  |

### Record status

The workbench works with `NEW`, `UA` (pending), `AU` (authorized), `HLD`, `REV`, `DEL` (`src/types/status.ts`); the core's `RecordStatus` has only `REV` and `AUTH`.

| Core               | Workbench    | Question                                                                   |
| ------------------ | ------------ | -------------------------------------------------------------------------- |
| `AUTH`             | `AU`         | Map `AUTH` → `AU` (rule "Reverse only on AU", status badges)               |
| empty `recStatus`  | `UA`         | Is a pending record shown by an empty status? Old gRPC replies sent `""`   |
| `REV`              | `REV`        | Same                                                                       |
| —                  | `HLD`, `DEL` | No equivalent: is there hold or a deleted state?                           |

### Record-function letters

Inside the workbench `recordFunction` is the user's RIDASHL right and drives the rights check (`verifyUserRecordAccess`), the buttons (`evaluateCbsAccess`) and Four-Eyes, so it stays RIDASHL; the core letter is derived from it at the boundary.

| Letter                                     | Workbench (rights)              | Core                                            | Conflict                                         |
| ------------------------------------------ | ------------------------------- | ----------------------------------------------- | ------------------------------------------------ |
| `S`, `L`, `A`, `R`                         | See, List, Authorize, Reverse   | Same meaning, GET functions                     | None                                             |
| `D`                                        | Delete                          | Only with `DEL`                                 | Workbench sends it with `PUT` today              |
| `I`                                        | Input (sent on `PUT` to save)   | GET only: "selection for an update workflow"    | Save must become `PUT` + `N` / `U`               |
| `H`                                        | **Hold**                        | **History restore**                             | Same letter, different action: never pass through |
| `V`, `C`, `P`, `Q`, `A2`, `ID`, `N`, `U`, `M` | —                            | Core only                                       | None                                             |

The audit field names (`recStatus`, `recCurrNumber`, `recInputter`, `recInputTime`, `recAuthorizer`, `recAuthTime`, `recBranchCode`) match the core's `AuditField` enum exactly.

---

## 5. Behaviour the core must guarantee

These are not fields but rules the workbench relies on; each is either already true on the gRPC core or needed for banking safety.

| Rule                 | What the core must do                                                                                                                                       | Why                                                                                  |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Idempotency          | Accept the workbench's UUIDv4 key in `context.idempotencyKey` (samples show `URM-USERS-20261112-000001`); a repeated key returns the first result and never posts twice | The workbench resends the same key after an `ERROR`, a 5xx or a timeout             |
| Expired or bad token | Answer `statusCode` 401                                                                                                                                     | The BFF ends the session on 401 and sends the user to sign in                        |
| Version check        | Reject a save whose `recCurrNumber` is older than the stored record                                                                                         | Two users amending the same record must not overwrite each other                     |
| Four-Eyes            | Refuse an authorize by the record's `recInputter`                                                                                                           | The workbench checks it in the UI and the BFF; the core is the last line             |
| Identity             | Take `userId` and `branchCode` from `context` only when they match the token's user                                                                         | The BFF fills them from the server session; the core should not trust a body alone   |
| Failure codes        | Failures carry a `statusCode` in 400–599 (or a business code) and a non-empty `message`                                                                     | The BFF maps codes outside 400–599 to 400 / 502; an empty message shows the user nothing useful |
| Reply size           | Allow inquiry replies of 5,000 rows (the gRPC limit was 16 MB)                                                                                              | The BFF caps inquiries at 5,000 rows and pages them in the browser                   |
| Response time        | Answer within the BFF deadline (`GRPC_TIMEOUT_MS`: 8 s default)                                                                                             | A slower reply fails with 504, and a mutation retries with the same key              |

The JWT in the sample lives 24 hours, longer than the workbench session (10–60 minutes idle), so token expiry should only bite after a long day.

---

## 6. Workbench migration plan

Run REST beside gRPC until the new core passes a live maker–checker test, switch over with one environment change, and delete gRPC only after a stable period. A REST-only prototype was built and set aside, so steps 2–5 reuse proven code.

1. **Close this checklist.** Every row in §1 is Confirmed, with a saved request + reply sample per row in `mock/db/.rawResponse/rest/`, including one failure reply (`FAILED` / `REJECTED`) and one 401.
2. **Add the REST transport beside gRPC.** `DATA_SOURCE=grpc | rest | static`, plus `CORE_URL` (login at `/auth/login`, everything else at `/transaction`) and `CORE_TIMEOUT_MS`. Login reads `jwtToken` and `mustChangePassword`; unreachable / timeout / non-CBS replies become 503 / 504 / 502 as today.
3. **One boundary translator.** Workbench verb + RIDASHL letter → core `requestType` + `recordFunction` + `data` shape (§1, row by row); replies flattened from `{ recordId, record }`; the status mappings from §4. A verb with no agreed mapping fails with a clear error naming it, never a request the core would reject.
4. **Offline REST mock.** `DATA_SOURCE=static` answers in the REST shapes from the saved samples, so screens can be tested with no core.
5. **Verification.** A suite case per saved sample: the request is built exactly as the sample, the reply is read correctly. Then `pnpm verify:all`, `pnpm lint:fix` and `pnpm typecheck` clean.
6. **Live test on the new core** (test environment, `DATA_SOURCE=rest`): `pnpm verify:api`, then two users walk a record through create → amend → authorize (the maker is refused) → reverse, plus delete of a pending record, an inquiry with filters, the menu, a branch switch and a password change.
7. **Switch over.** Production `DATA_SOURCE=rest` + `CORE_URL`. Rollback = `DATA_SOURCE=grpc` and a restart; users sign in again, since a REST token is not valid on the gRPC core.
8. **Remove gRPC** after a stable period: `src/lib/infra-grpc` becomes `src/lib/infra-services`; delete `proto/`, `pnpm proto:gen`, the `@grpc/grpc-js`, `@bufbuild/protobuf` and `ts-proto` packages, protobuf decoding (`decodeProtobufValue`) and `verify:grpc`.

No temporary "grant full RIDASHL when rights are missing" fallback ships to production: the core sends `accessibility` before step 7.

---

## 7. Open questions for the core team

Answering 1–4 unblocks screens; the rest close the gaps above. A saved request + reply sample is the best answer to each.

- [ ] 1. Share `TransactionOperation.java`: the valid `requestType` × `recordFunction` combinations.
- [ ] 2. How are model definitions read, saved and authorized (`MODEL.CONFIG`)?
- [ ] 3. How is a screen read (form layout + model, `CONFIG.FORM`) and a form layout saved?
- [ ] 4. How is an inquiry run (filters, paging, total), and how is the user's menu loaded?
- [ ] 5. Authorize: is `GET` + `A` the commit, or only the selection before a separate commit call?
- [ ] 6. Reverse: `REV` with which function, and when is `GET` + `R` used?
- [ ] 7. `GET` + `ID`: the reply shape for a new record ID.
- [ ] 8. `DEL` + `D`: a sample request and reply.
- [ ] 9. Add `auditData` (all 7 fields) to every record reply: open, save, list and inquiry rows.
- [ ] 10. Send `accessibility` (RIDASHL) and `commandLine` in the login reply.
- [ ] 11. Is a pending record shown by an empty `recStatus`? Is there a hold or deleted state?
- [ ] 12. Accept a UUIDv4 `idempotencyKey` and return the first result for a repeated key.
- [ ] 13. Change password: request type, fields and reply.
- [ ] 14. Confirm 401 for an expired or invalid token, and the version check on `recCurrNumber`.
