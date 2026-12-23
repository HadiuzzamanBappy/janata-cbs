# Core Contract: what the Workbench needs from FinX Core

The Workbench talks to one backend, FinX Core, through `/api/proxy`. This page lists the parts of the core the frontend depends on, in the core's own names: the endpoints, the request and reply shapes, the response codes, the record statuses and the audit block. Each section says what the frontend does with it today and where the two differ.

> [!IMPORTANT]
> The core is still being built. This page follows the core's enums on branch `feature/finx_record_lifecycle` (commit `318783b471`) and the REST samples in `mock/db/.rawResponse/rest/`. When the core changes, update this page first, then the code. Section 11 lists the places where the frontend does not follow the core yet.

---

## 1. Sources

| Source                                           | What it gives                                                                                                                                                                      |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core enums, package `com.jb.finx.enums`          | `RequestType`, `RecordFunction`, `ResponseStatus`, `Status`, `StatusCategory`, `RecordStatus`, `AuditDataField`, `ListMode`                                                        |
| REST samples, `mock/db/.rawResponse/rest/*.json` | One real request and reply per file: `login`, `getSee`, `getInsert`, `getNewId`, `getListIds`, `getListRecords`, `getCustomQuery`, `putInsert`, `putUpdate`, `putUpsert`, `logout` |

Not needed by the frontend: `DataType`, `FieldType`, `IdPatternToken`, `SqlExecutionStatus`, `TransactionEventType`, `TransactionSide` and the `lifecycle` enums. They describe the core's own processing.

---

## 2. Endpoints

| Path           | Body                     | Token  | Called from                                       |
| -------------- | ------------------------ | ------ | ------------------------------------------------- |
| `/auth/login`  | `{ username, password }` | none   | `restLogin` (`src/lib/infra-core/rest-client.ts`) |
| `/auth/logout` | `{}`                     | bearer | `restLogout`                                      |
| `/transaction` | `{ context, data }`      | bearer | `dispatch` (`src/lib/infra-core/dispatch.ts`)     |

A microservice is the same `/transaction` call at its own base URL (`SERVICE_<NAME>_URL`), chosen by `context.servicePath`. The paths are `CbsCorePath` in `src/types/protocol.ts`.

A login reply carries `data: { userId, user, userActivity, authenticated, jwtToken }`. The token is kept in the server session and sent as the bearer on every later call; the browser never sees it.

---

## 3. The request

### `context`

The browser sends the request in this shape, `{ context, data }`, without the session fields. `/api/proxy` checks it (`cbsWirePayloadSchema`, `src/lib/data-schemas/request-schema.ts`: both objects strict, `data` by record function, record IDs and control names trimmed and upper-cased), adds the user, branch, channel, time and address from the server session and config (`buildCoreRequest`, `src/app/api/_lib/core-request.ts`), never from the browser, and posts it as it is.

| Field                  | Value                                                             |
| ---------------------- | ----------------------------------------------------------------- |
| `controlName`          | The table (model), for example `MODEL.DEFINITION` or `USERS`      |
| `servicePath`          | `default` (the core) or a microservice name                       |
| `requestType`          | `GET`, `PUT`, `DEL` or `REV` (section 4)                          |
| `recordFunction`       | A record function code (section 4)                                |
| `userId`, `branchCode` | From the session                                                  |
| `authLevel`            | The screen's authorization level                                  |
| `channel`              | `CLIENT_ID` from the environment                                  |
| `dateTime`, `ip`       | Request time and client address                                   |
| `idempotencyKey`       | Writes only (`PUT`, `DEL`, `REV`): a UUIDv4 from `sendMutation()` |

### `data`, by record function

| Function                      | `data` sent                                                                                             | Sample                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| `S`, `I`, `A`, `D`, `R`, `ID` | `{ recordId }`; `""` on `ID` with no typed candidate                                                    | `getSee`, `getNewId`                  |
| `L`                           | `{ queryData: { listMode, idQuery, perPage, curPage } }`; `listMode` is `IDS` or `RECORDS` (`ListMode`) | `getListIds`, `getListRecords`        |
| `Q`                           | `{ inqType, perPage, curPage, queryData: [{ queryField, queryOperator, queryValue }] }`                 | `getCustomQuery`                      |
| `N`, `U`, `M`, `H`            | `{ recordId, record }`                                                                                  | `putInsert`, `putUpdate`, `putUpsert` |

> [!NOTE]
> A write carries no `auditData`, as in the core's write samples: the proxy drops whatever the browser left in the record's audit block (`withoutClientAudit`), so the core stamps all of it. An inquiry search (`Q`) is the one request the browser doesn't send in the core's shape. It sends `{ recordId, queryString, curPage }`, the saved inquiry's ID and the operator's filters, and the proxy builds the search above from the saved inquiry (`resolveInquiryRequest`), so a tampered request can't pick another table or branch.

---

## 4. Request types and record functions

`RequestType` is `GET`, `PUT`, `DEL`, `REV`, the same four the frontend sends (`CbsRequestType`).

`RecordFunction` has 18 codes. The frontend uses 12 of them (`CbsRecordFunction` in `src/types/access.ts`), each one also a user right:

| Code | Core name   | Frontend               | Code | Core name         | Frontend |
| ---- | ----------- | ---------------------- | ---- | ----------------- | -------- |
| `S`  | `SEE`       | yes                    | `H`  | `HOLD`            | yes      |
| `I`  | `INSERT`    | yes (open for editing) | `HR` | `HISTORY_RESTORE` | no       |
| `A`  | `AUTHORIZE` | yes                    | `P`  | `PRINT`           | no       |
| `V`  | `VERIFY`    | no                     | `AR` | `AUDITOR_REVIEW`  | no       |
| `R`  | `REVERSE`   | yes                    | `N`  | `INSERT_ONLY`     | yes      |
| `C`  | `COPY`      | no                     | `U`  | `UPDATE`          | yes      |
| `L`  | `LIST`      | yes                    | `M`  | `UPSERT`          | yes      |
| `ID` | `ID`        | yes                    | `B`  | `BATCH`           | no       |
| `Q`  | `QUERY`     | yes                    | `D`  | `DELETE`          | yes      |

Which request type may carry which function is `CBS_REQUEST_PAIRS` (`src/types/protocol.ts`); the proxy refuses any other pair with 400:

| Request type | Functions the frontend sends                                                            |
| ------------ | --------------------------------------------------------------------------------------- |
| `GET`        | `S`, `I`, `A`, `D`, `R`, `L`, `ID`, `Q` (`A`, `D`, `R` open the record for that action) |
| `PUT`        | `N`, `U`, `M`, `H`, `A`                                                                 |
| `DEL`        | `D`                                                                                     |
| `REV`        | `R`                                                                                     |

The core's enum groups `H` with its GET functions and lists only `N`, `U`, `M`, `B` as PUT functions. The enums don't define the pairs, so whether Hold is `GET` + `H` or `PUT` + `H`, and whether the core takes `PUT` + `A`, is an open question (section 12).

---

## 5. The reply

Every reply, success or failure, has the same envelope (`coreReplySchema` in `src/lib/data-schemas/common-schema.ts`):

```json
{
  "status": "FAILED",
  "statusCode": 207,
  "idempotencyKey": null,
  "message": "New ID Provided MODEL.TEST",
  "data": null,
  "errors": [
    {
      "code": "TWOZ7",
      "field": null,
      "message": "com.jb.finx.exception.TransactionServiceException: ..."
    }
  ],
  "timestamp": "2026-12-22T11:49:42.235695916Z"
}
```

| Field        | Meaning                                                                                                                                                     |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`     | A `ResponseStatus` word: `SUCCESS`, `FAILED`, `PENDING`, `PROCESSING`, `REJECTED`, `CANCELLED`, `ERROR`, `UNKNOWN`. The samples show `SUCCESS` and `FAILED` |
| `statusCode` | The core's **response code** from `Status` (section 6). It is not an HTTP status                                                                            |
| `errors`     | A list of `{ code, field, message }`. `code` is the `Status` name (`TWOZ7`, `FOURZ1`)                                                                       |
| `data`       | The result (section 7), or `null` on a failure                                                                                                              |

> [!WARNING]
> `errors[].message` can hold a full Java stack trace. It must never reach the browser, and is logged only at `debug`. The operator sees the top-level `message`.

---

## 6. Response codes

`Status` gives each code four parts: a name, the response code sent in `statusCode`, the HTTP status the core answers with, and a `StatusCategory`. Several codes share one HTTP status, so the frontend decides by `statusCode` (or its category), never by the HTTP status alone.

In the frontend this table is `CoreStatus` (`src/types/core-status.ts`), and `coreOutcome` turns a code into what the Workbench does: the four codes with a meaning of their own (202, 204, 207, 413) by name, every other code by its category. A new core code is one row there.

The Workbench answers in the same envelope. `/api/proxy` passes the core's reply on as it came (minus the error details), and every refusal of its own uses the matching row: no session `FOURZ3`, a right or Four-Eyes refusal `FOURZ22`, an invalid body `FOURZ0`, a save that breaks the config rules `FOURZ37`, an unreachable core `FIVEZ3`. The browser decides by `statusCode` alone. The HTTP status only tells the network layer (`httpStatusOf` in `src/app/api/_lib/response.ts`): 200 when the request went through (done, 207, 204), 401 when the session ended (an `AUTHENTICATION` code, after the proxy ends the session), else the row's HTTP status.

The codes the frontend acts on:

| `statusCode`  | Name                            | Category                | HTTP      | Meaning                                                  | The frontend should                        |
| ------------- | ------------------------------- | ----------------------- | --------- | -------------------------------------------------------- | ------------------------------------------ |
| 200           | `TWOZ0`                         | `SUCCESS`               | 200       | Done                                                     | Show the result                            |
| 201           | `TWOZ1`                         | `TRANSACTION`           | 200       | Transaction failed                                       | Treat as a failure (despite the 2xx code)  |
| 202           | `TWOZ2`                         | `TRANSACTION`           | 200       | Same idempotency key, already successful                 | Treat as done (a retried save that worked) |
| 204           | `TWOZ4`                         | `TRANSACTION`           | 202       | Same key still in progress                               | Wait; retry with the same key              |
| 207           | `TWOZ7`                         | `TRANSACTION` (assumed) | 500 (?)   | `GET` + `I`: the typed ID is free ("New ID Provided")    | Open a new record in EDIT with that ID     |
| 400           | `FOURZ0`                        | `VALIDATION`            | 400       | Invalid request                                          | Show the message                           |
| 401           | `FOURZ1`                        | `AUTHENTICATION`        | 401       | Wrong user name or password (login)                      | Show the message on the login page         |
| 402           | `FOURZ2`                        | `AUTHENTICATION`        | 401       | Token mismatch                                           | End the session                            |
| 403           | `FOURZ3`                        | `AUTHENTICATION`        | 401       | Token expired                                            | End the session                            |
| **404**       | `FOURZ4`                        | `AUTHENTICATION`        | 401       | **Token not valid** (not "record not found")             | End the session                            |
| 406           | `FOURZ6`                        | `AUTHENTICATION`        | 400       | Bad authorization header                                 | End the session                            |
| 409           | `FOURZ9`                        | `VALIDATION`            | 400       | A field length does not match                            | Show the message                           |
| **413**       | `FOURZ13`                       | `BUSINESS`              | 404       | **Record not found**                                     | Stay IDLE, "Record not found"              |
| 417, 419, 422 | `FOURZ17`, `FOURZ19`, `FOURZ22` | `AUTHORIZATION`         | 403       | IP not allowed, user disabled, no permission for the app | Access denied, with the message            |
| 416, 418, 437 | `FOURZ16`, `FOURZ18`, `FOURZ37` | `VALIDATION`            | 400 / 422 | Body missing, mandatory field empty, invalid data        | Show the message                           |
| 500, 503      | `FIVEZ0`, `FIVEZ3`              | `SYSTEM`                | 500 / 503 | Internal error, service unavailable                      | Outage: change nothing on screen           |

The other codes (405 method not allowed, 407, 408, 410 to 412, 414, 415, 420 to 436 account and transfer rules) need nothing special: the frontend shows the core's message. 203 `TWOZ3` (duplicate key error) is a row too, since the mock answers it for a taken ID; its HTTP status (200) and category (`TRANSACTION`) are assumed (section 12, question 6).

---

## 7. `data` in a reply

| Request                                          | `data`                                | Sample                |
| ------------------------------------------------ | ------------------------------------- | --------------------- |
| `GET` + `S` / `I` / `A` / `D` / `R`, and a write | `{ recordId, record }`                | `getSee`, `putInsert` |
| `GET` + `L`, `IDS`                               | `{ recordIds: [...] }`                | `getListIds`          |
| `GET` + `L`, `RECORDS`                           | `{ records: [{ recordId, record }] }` | `getListRecords`      |
| `GET` + `Q`                                      | `{ records: [{ recordId, record }] }` | `getCustomQuery`      |
| `GET` + `ID`                                     | `{ recordId }`                        | `getNewId`            |
| `GET` + `I` on a free ID                         | `null` (code 207)                     | `getInsert`           |

The frontend reads these shapes as they come, with nothing reshaped on the way: `readCoreRecord`, `readCoreRecords` and `readCoreRecordIds` (`src/lib/data-parsers/core-record-parser.ts`) check them, a screen reads columns from `record` and the key from `recordId`, and a JSON tab shows `data` as it came. A row that isn't `{ recordId, record }` (no record, a blank or non-text ID) is left out. List rows can hold `null` values for fields the record never set.

---

## 8. Record statuses

`RecordStatus` is stored in the record's `auditData.recordStatus`. The frontend's `CbsRecordStatus` (`src/types/status.ts`) uses the same values:

| Value  | Core name | Meaning (from the core)                               | Frontend buttons (`RECORD_ACTIONS`)                  |
| ------ | --------- | ----------------------------------------------------- | ---------------------------------------------------- |
| `INAU` | `INAU`    | Awaiting authorisation                                | Authorize, reject; Delete (also by its maker on `A`) |
| `VERF` | `VERF`    | Undergoing one or more verification steps             | None yet (section 12)                                |
| `IHLD` | `IHLD`    | Held, can't go through normal processing              | Commit or hold again; not Authorize                  |
| `HNAU` | `HNAU`    | A historical record restored for lifecycle processing | None yet (section 12)                                |
| `REVE` | `REVE`    | Reversal                                              | None                                                 |
| `""`   | `LIVE`    | Fully authorised, the live record                     | Delete, Reverse; not Hold                            |

The core reads a `null`, blank or missing status as `LIVE` (`RecordStatus.fromValue`), and so does the frontend (`recordStatusOf`). `INAU`, `VERF`, `IHLD` and `HNAU` are the core's pending (unauthorized) statuses: the proxy never caches a copy in one of them, or one whose audit it can't read (`isPendingCopy`). The core has no deleted status; the frontend's `DEL` and `NEW` are screen-only (`NEW` is a record not saved yet).

---

## 9. The audit block

Every model ends with a column `auditData` (`SN` `"0"`, `TYPE` `Array`, `STRUCTURE` `S`) whose sub-columns are the core's `AuditDataField`. The core stamps every value; none of them reaches the core from the browser: the proxy drops a write's `auditData` (`withoutClientAudit`, `src/app/api/_lib/record-guards.ts`).

In the table and in a reply, `auditData` is **a list of one stamp** inside `record`:

```json
"auditData": [
  {
    "recordStatus": "",
    "currNumber": 2,
    "inputter": "MA0329900",
    "inputDateTime": "2026-12-22T14:38:27.913098882+06:00",
    "inputChannel": "postman",
    "authorizer": "MA0329900",
    "authDateTime": "2026-12-22T14:38:27.913098882+06:00",
    "authChannel": "postman",
    "verifiers": [],
    "branchCode": "JB9999"
  }
]
```

| Field (`SN`)                                                                                                                                                              | Frontend use                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `recordStatus` (`0_1`)                                                                                                                                                    | Status badge, button rules, never caching a pending copy |
| `currNumber` (`0_2`)                                                                                                                                                      | Audit panel (revision number)                            |
| `inputter` (`0_3`)                                                                                                                                                        | **Four-Eyes**: the maker                                 |
| `inputDateTime` (`0_4`)                                                                                                                                                   | Audit panel                                              |
| `authorizer` (`0_6`)                                                                                                                                                      | Audit panel                                              |
| `authDateTime` (`0_7`)                                                                                                                                                    | Audit panel                                              |
| `branchCode` (`0_13`)                                                                                                                                                     | Audit panel                                              |
| `inputChannel`, `authChannel`, `verifiers[]` (`verifier`, `verifiedDateTime`, `verificationChannel`), `auditor`, `auditDateTime`, `auditChannel`, `department`, `orgUnit` | Not used (dropped when read)                             |

Dates are bank time with up to nine fractional digits, with an offset (`2026-12-22T14:38:27.913098882+06:00`) or without one. The frontend reads both, a time with no offset as bank time (`toIsoDateTime`), and converts them only to show them in the audit panel.

The frontend keeps the list as it came and reads its one stamp with `readAuditStamp` (`auditDataSchema`). An audit block beside `record`, a bare object instead of the list, a list of more than one stamp, or a stamp in other names reads as none: no status (so `LIVE`), no maker (so Four-Eyes refuses every authorize and reverse), no version.

In a form layout, a condition on `auditData.inputter` (or any `auditData.*` field) tests that stamp. The `auditData` column of a model isn't edited: Model Config sends it back as the core sent it, and a form without a layout leaves it out.

---

## 10. Model Config against the core

Model Config edits `MODEL.DEFINITION`, whose record IDs are typed by the user. Each action, the core's answer, and what the frontend does with it today:

| Action                              | Request                            | Core answers                          | Frontend today                                             |
| ----------------------------------- | ---------------------------------- | ------------------------------------- | ---------------------------------------------------------- |
| View a model                        | `GET` + `S` `{ recordId }`         | 200 `{ recordId, record }` (`getSee`) | Works                                                      |
| New model: type the ID, press Enter | `GET` + `I` `{ recordId }`         | 207 `TWOZ7` `FAILED`, `data: null`    | Works: a new record opens in EDIT with the typed ID        |
| A model that doesn't exist (View)   | `GET` + `S`                        | 413 `FOURZ13` (expected)              | Works: stays IDLE with "Record not found"                  |
| Save a new model                    | `PUT` + `N` `{ recordId, record }` | 200 `{ recordId, record }`            | Sends the sample's request, no `auditData` (section 12)    |
| Save an edited model                | `PUT` + `U` `{ recordId, record }` | 200                                   | Sends the sample's request, no `auditData` (section 12)    |
| A refused save                      | any write                          | `FAILED` with error objects           | Works: the core's message, one toast by the code's outcome |

---

## 11. Where the frontend differs from the core today

- **The length of a `DateTime` column.** The core's `auditData` sub-columns store `LENGTH` 20; Model Config writes 19 on a `DateTime` column (`FIXED_PROPERTY_LENGTHS`). A `Boolean` column is 1.

The request, the reply, the response codes and the audit block follow the core's samples. Section 12 lists what the samples don't settle.

---

## 12. Open questions for the core team

1. **Request pairs.** Is Hold `GET` + `H` or `PUT` + `H`? Does the core take Authorize as `PUT` + `A` and Reverse as `REV` + `R`? (The core's transaction handlers would settle it.)
2. **More than one stamp.** The samples carry one item in `auditData`. Can the core ever send more, and which one is the current? (The frontend refuses a list of two or more.)
3. **The audit block in a write.** The frontend sends none, as the samples do (`putInsert`, `putUpdate`, `putUpsert`). An older core answered 500 without one: does any write still need it, or `currNumber` to refuse a save of a stale version, and where?
4. **207.** `TWOZ7` is missing from `Status.java` on the branch. Which HTTP status and category does it answer with? (The frontend assumes 500 and `TRANSACTION` for now.) The same for 416, 418 and 437, listed together as "400 / 422": the frontend assumes 400, 400 and 422.
5. **`GET` + `I` on an unknown ID of a model without typed IDs** (`USERDEFINEID: false`). Is the answer 413?
6. **`PUT` + `N` on an ID that exists.** Which code? (The frontend assumes 203 `TWOZ3`, duplicate key error, answered with HTTP 200 in the `TRANSACTION` category.)
7. **`TWOZ2` (a repeated idempotency key that already succeeded).** Does the reply carry the original `data`?
8. **Stack traces.** Can `errors[].message` carry a short readable message instead of a stack trace?
9. **`VERF` and `HNAU`.** Which actions does the core allow on a record in verification, or on a restored historical record? The frontend shows both statuses but enables no Delete, Authorize or Reverse on them.
10. **Case.** Are control names and record IDs case-sensitive? The frontend sends both trimmed and upper-cased (`ACCOUNT`, `AC1001`), and the mock matches them exactly.
