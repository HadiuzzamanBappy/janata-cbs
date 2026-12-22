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

Built once per request by `toCoreRequest` (`src/lib/infra-core/rest-client.ts`). The user, branch and channel come from the server session, never from the browser.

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
> On a write the frontend also sends `auditData` beside `record` (only the version it edited, empty for a new record). The core's write samples carry no `auditData`. Which one the core expects is an open question (section 12).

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

The codes the frontend acts on:

| `statusCode`  | Name                            | Category                 | HTTP      | Meaning                                                  | The frontend should                        |
| ------------- | ------------------------------- | ------------------------ | --------- | -------------------------------------------------------- | ------------------------------------------ |
| 200           | `TWOZ0`                         | `SUCCESS`                | 200       | Done                                                     | Show the result                            |
| 201           | `TWOZ1`                         | `TRANSACTION`            | 200       | Transaction failed                                       | Treat as a failure (despite the 2xx code)  |
| 202           | `TWOZ2`                         | `TRANSACTION`            | 200       | Same idempotency key, already successful                 | Treat as done (a retried save that worked) |
| 204           | `TWOZ4`                         | `TRANSACTION`            | 202       | Same key still in progress                               | Wait; retry with the same key              |
| 207           | `TWOZ7`                         | (not in the branch copy) | ?         | `GET` + `I`: the typed ID is free ("New ID Provided")    | Open a new record in EDIT with that ID     |
| 400           | `FOURZ0`                        | `VALIDATION`             | 400       | Invalid request                                          | Show the message                           |
| 401           | `FOURZ1`                        | `AUTHENTICATION`         | 401       | Wrong user name or password (login)                      | Show the message on the login page         |
| 402           | `FOURZ2`                        | `AUTHENTICATION`         | 401       | Token mismatch                                           | End the session                            |
| 403           | `FOURZ3`                        | `AUTHENTICATION`         | 401       | Token expired                                            | End the session                            |
| **404**       | `FOURZ4`                        | `AUTHENTICATION`         | 401       | **Token not valid** (not "record not found")             | End the session                            |
| 406           | `FOURZ6`                        | `AUTHENTICATION`         | 400       | Bad authorization header                                 | End the session                            |
| 409           | `FOURZ9`                        | `VALIDATION`             | 400       | A field length does not match                            | Show the message                           |
| **413**       | `FOURZ13`                       | `BUSINESS`               | 404       | **Record not found**                                     | Stay IDLE, "Record not found"              |
| 417, 419, 422 | `FOURZ17`, `FOURZ19`, `FOURZ22` | `AUTHORIZATION`          | 403       | IP not allowed, user disabled, no permission for the app | Access denied, with the message            |
| 416, 418, 437 | `FOURZ16`, `FOURZ18`, `FOURZ37` | `VALIDATION`             | 400 / 422 | Body missing, mandatory field empty, invalid data        | Show the message                           |
| 500, 503      | `FIVEZ0`, `FIVEZ3`              | `SYSTEM`                 | 500 / 503 | Internal error, service unavailable                      | Outage: change nothing on screen           |

The other codes (203 duplicate key error, 405 method not allowed, 407, 408, 410 to 412, 414, 415, 420 to 436 account and transfer rules) need nothing special: the frontend shows the core's message.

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

`flattenCoreData` (`src/lib/data-parsers/core-record-parser.ts`) turns these into the flat shape the screens read, once, in the proxy. List rows can hold `null` values for fields the record never set.

---

## 8. Record statuses

`RecordStatus` is stored in the record's `auditData.recordStatus`:

| Value  | Core name | Meaning (from the core)                               | Frontend today |
| ------ | --------- | ----------------------------------------------------- | -------------- |
| `INAU` | `INAU`    | Awaiting authorisation                                | `UA`           |
| `VERF` | `VERF`    | Undergoing one or more verification steps             | none           |
| `IHLD` | `IHLD`    | Held, can't go through normal processing              | `HLD`          |
| `HNAU` | `HNAU`    | A historical record restored for lifecycle processing | none           |
| `REVE` | `REVE`    | Reversal                                              | `REV`          |
| `""`   | `LIVE`    | Fully authorised, the live record                     | `AU`           |

The core reads a `null`, blank or missing status as `LIVE` (`RecordStatus.fromValue`). `INAU`, `VERF`, `IHLD` and `HNAU` are the core's pending (unauthorized) statuses. The core has no deleted status; the frontend's `DEL` and `NEW` are its own (`NEW` is a record not saved yet).

---

## 9. The audit block

Every model carries a column `auditData` (`SN` `"0"`, `TYPE` `Array`) whose sub-columns are the core's `AuditDataField`. The core stamps every value; the browser never sends them, except the version it edited (`withoutClientAudit`, `src/app/api/_lib/record-guards.ts`).

In the table, `auditData` is a **list with one item**:

```json
"auditData": [
  {
    "recordStatus": "",
    "currNumber": 2,
    "inputter": "MA0329900",
    "inputDateTime": "2026-12-22T14:38:27.913098882",
    "inputChannel": "postman",
    "authorizer": "MA0329900",
    "authDateTime": "2026-12-22T14:38:27.913098882",
    "authChannel": "postman",
    "verifiers": [],
    "branchCode": "JB9999"
  }
]
```

| Field (`SN`)                                                                                                                                                              | Frontend use                                             | Frontend name today |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- | ------------------- |
| `recordStatus` (`0_1`)                                                                                                                                                    | Status badge, button rules, never caching a pending copy | `recStatus`         |
| `currNumber` (`0_2`)                                                                                                                                                      | The version sent back on a save                          | `recCurrNumber`     |
| `inputter` (`0_3`)                                                                                                                                                        | **Four-Eyes**: the maker                                 | `recInputter`       |
| `inputDateTime` (`0_4`)                                                                                                                                                   | Audit panel                                              | `recInputTime`      |
| `authorizer` (`0_6`)                                                                                                                                                      | Audit panel                                              | `recAuthorizer`     |
| `authDateTime` (`0_7`)                                                                                                                                                    | Audit panel                                              | `recAuthTime`       |
| `branchCode` (`0_13`)                                                                                                                                                     | Audit panel                                              | `recBranchCode`     |
| `inputChannel`, `authChannel`, `verifiers[]` (`verifier`, `verifiedDateTime`, `verificationChannel`), `auditor`, `auditDateTime`, `auditChannel`, `department`, `orgUnit` | Not used                                                 | none                |

Dates are local bank time with up to nine fractional digits and no offset (`2026-12-22T14:38:27.913098882`).

No reply sample carries an audit block yet, so where it sits in a reply (inside `record`, as the model declares, or beside it) is still open. `flattenRecord` reads both places.

---

## 10. Model Config against the core

Model Config edits `MODEL.DEFINITION`, whose record IDs are typed by the user. Each action, the core's answer, and what the frontend does with it today:

| Action                              | Request                            | Core answers                          | Frontend today                                                               |
| ----------------------------------- | ---------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------- |
| View a model                        | `GET` + `S` `{ recordId }`         | 200 `{ recordId, record }` (`getSee`) | Works                                                                        |
| Edit a model                        | `GET` + `I` `{ recordId }`         | 200 `{ recordId, record }`            | Works; the audit block is not read (section 11, item 8)                      |
| New model: type the ID, press Enter | `GET` + `I` `{ recordId }`         | 207 `TWOZ7` `FAILED`, `data: null`    | Fails: the reply is rejected and shows as "could not be loaded" (items 1, 5) |
| A model that doesn't exist (View)   | `GET` + `S`                        | 413 `FOURZ13` (expected)              | Not recognised as "not found" (item 3)                                       |
| Save a new model                    | `PUT` + `N` `{ recordId, record }` | 200 `{ recordId, record }`            | Sends `auditData: {}` too (section 12)                                       |
| Save an edited model                | `PUT` + `U` `{ recordId, record }` | 200                                   | Sends `auditData` with the version; it is empty today (item 8)               |
| A refused save                      | any write                          | `FAILED` with error objects           | Shows as a 502 instead of the core's message (item 1)                        |

---

## 11. Where the frontend differs from the core today

| #   | Difference                                                                                                                             | Where                                                        | Effect                                                                                                       |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| 1   | `errors` must be a list of strings; the core sends objects                                                                             | `coreReplySchema`                                            | Every core failure becomes a 502 "without a CBS response"; a wrong password shows "not signed in (HTTP 401)" |
| 2   | Status words are `SUCCESS`, `FAIL`, `ERROR`, `RECORD_NOT_FOUND`; the core sends `FAILED` and has no `FAIL` or `RECORD_NOT_FOUND`       | `CBS_API_STATUS`                                             | Each `FAILED` is logged as unrecognised and turned into `ERROR`                                              |
| 3   | "Not found" is code 404 or `RECORD_NOT_FOUND`; the core's not found is 413, and its 404 means "token not valid"                        | `isApiNotFound`                                              | Once item 1 is fixed, an invalid token on `GET` + `I` would start a new record                               |
| 4   | The session ends only on 401; the core's sign-in failures are 401 to 404 and 406                                                       | `src/app/api/proxy/route.ts`                                 | An expired token (403) leaves the user stuck                                                                 |
| 5   | 207 is not handled                                                                                                                     | `useRecordOpener`, `resolveLoadedState`, `failureHttpStatus` | A new record with a typed ID can't be opened                                                                 |
| 6   | Toast titles are keyed by HTTP meanings: 403 "Access Denied", 404 "Record Not Found", 409 "Duplicate Record", 422 "Operation Rejected" | `src/lib/cbs-client/transport/response-handler.ts`           | Wrong titles for the core's codes: its 403 is an expired token, 404 an invalid token, 409 a length mismatch  |
| 7   | Record statuses are `UA`, `AU`, `HLD`, `REV`, `DEL`                                                                                    | `CbsRecordStatus` (`src/types/status.ts`), `RECORD_ACTIONS`  | The core's statuses aren't recognised                                                                        |
| 8   | Audit fields use `rec*` names and must be an object; the core uses `AuditDataField` names in a list                                    | `auditDataSchema`, `cleanAuditData`                          | The audit block is dropped: no maker (Four-Eyes refuses every authorize), no version, no status              |
| 9   | Audit dates with fractional seconds and no offset aren't recognised                                                                    | `toIsoDateTime` (`src/lib/core-utils/date.ts`)               | Shown as raw text                                                                                            |
| 10  | A write always sends `auditData`; the core's samples send none                                                                         | `coreDataOf` (`rest-client.ts`), `withoutClientAudit`        | Open question (section 12)                                                                                   |

---

## 12. Open questions for the core team

1. **Request pairs.** Is Hold `GET` + `H` or `PUT` + `H`? Does the core take Authorize as `PUT` + `A` and Reverse as `REV` + `R`? (The core's transaction handlers would settle it.)
2. **The audit block in a reply.** Inside `record` or beside it, and a list or an object?
3. **The audit block in a write.** Does the core want `auditData` (with `currNumber`) on `PUT` + `U`, and where? Must a new record send an empty one, or none?
4. **207.** `TWOZ7` is missing from `Status.java` on the branch. Which HTTP status does it answer with?
5. **`GET` + `I` on an unknown ID of a model without typed IDs** (`USERDEFINEID: false`). Is the answer 413?
6. **`PUT` + `N` on an ID that exists.** Which code?
7. **`TWOZ2` (a repeated idempotency key that already succeeded).** Does the reply carry the original `data`?
8. **Stack traces.** Can `errors[].message` carry a short readable message instead of a stack trace?
