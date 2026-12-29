# Core Contract: what the Workbench needs from FinX Core

The Workbench talks to one backend, FinX Core, through `/api/proxy`. This page lists the parts of the core the frontend depends on, in the core's own names: the endpoints, the request and reply shapes, the response codes, the record statuses and the audit block. Each section says what the frontend does with it today and where the two differ.

> [!IMPORTANT]
> The core is still being built. This page follows the core's source on branch `dev` (commit `a1d5d43`, 24 December 2026) and the REST samples in `mock/db/.rawResponse/rest/`. What the core does was read from its source, not tried on a running core. When the core changes, update this page first, then the code. Section 11 lists what the frontend translates for the core and what still waits for the core: read it before you save anything on a live core.

---

## 1. Sources

| Source                                                                                    | What it gives                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core enums, package `com.jb.finx.enums`                                                   | `RequestType`, `RecordFunction`, `ResponseStatus`, `Status`, `StatusCategory`, `RecordStatus`, `AuditDataField`, `ListMode`                                                                        |
| Core handlers, `GetTransactionHandler`, `PutTransactionHandler`, `RecordLifecycleService` | What each request really does: which copy it reads, what it saves, who may authorize                                                                                                               |
| REST samples, `mock/db/.rawResponse/rest/*.json`                                          | One real request and reply per file: `login`, `getSee`, `getInsert`, `getInsertNew`, `getNewId`, `getListIds`, `getListRecords`, `getCustomQuery`, `putInsert`, `putUpdate`, `putUpsert`, `logout` |

The write samples (`putInsert`, `putUpdate`, `putUpsert`) are older than the core's record lifecycle. They show the shape of a write, not what the core does with it now (section 9).

Three more enums matter to one screen each. `DataType` is what Model Config may write as a column's `TYPE` (`String`, `Number`, `Date`, `DateTime`, `Time`, `Boolean`, `Array`). `IdPatternToken` is what it may join with `#` in `IDPATTERN` (`PF`, `BS`, `IS`, `JD`, `RN`). `QueryOperator` (`com.jb.finx.db.query`) is what an inquiry may send (section 3).

Not needed by the frontend: `FieldType`, `SqlExecutionStatus`, `TransactionEventType`, `TransactionSide` and the `lifecycle` enums. They describe the core's own processing.

---

## 2. Endpoints

| Path           | Body                     | Token  | Called from                                       |
| -------------- | ------------------------ | ------ | ------------------------------------------------- |
| `/auth/login`  | `{ username, password }` | none   | `restLogin` (`src/lib/infra-core/rest-client.ts`) |
| `/auth/logout` | `{}`                     | bearer | `restLogout`                                      |
| `/transaction` | `{ context, data }`      | bearer | `dispatch` (`src/lib/infra-core/dispatch.ts`)     |

A microservice is the same `/transaction` call at its own base URL (`SERVICE_<NAME>_URL`), chosen by `context.servicePath`. The paths are `CbsCorePath` in `src/types/protocol.ts`.

A login reply carries `data: { userId, user, userActivity, authenticated, jwtToken }`. The token is kept in the server session and sent as the bearer on every later call; the browser never sees it.

A token lasts 24 hours and can't be refreshed. A user has one session at the core: signing in again ends the earlier one, whose token then gets 404 `FOURZ4`. A wrong password is 401 `FOURZ1`, but a user name the core doesn't know is 413 `FOURZ13`, and so is a user with no `USER.ACTIVITY.ASSIGNMENT` record. `/api/login` answers both with the same 401 and message, so the login page never tells which user names exist.

---

## 3. The request

### `context`

The browser sends the request in this shape, `{ context, data }`, without the session fields. `/api/proxy` checks it (`cbsWirePayloadSchema`, `src/lib/data-schemas/request-schema.ts`: both objects strict, `data` by record function, record IDs and control names trimmed and upper-cased), adds the user, branch, channel, time and address from the server session and config (`buildCoreRequest`, `src/app/api/_lib/core-request.ts`), never from the browser, and posts it as it is.

| Field                  | Value                                                                                                                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `controlName`          | The table (model), for example `USERS`. For Model Config see section 10                                                                                                                                                                            |
| `servicePath`          | `default` (the core) or a microservice name                                                                                                                                                                                                        |
| `requestType`          | `GET`, `PUT`, `DEL` or `REV` (section 4)                                                                                                                                                                                                           |
| `recordFunction`       | A record function code (section 4)                                                                                                                                                                                                                 |
| `userId`, `branchCode` | From the session                                                                                                                                                                                                                                   |
| `authLevel`            | 0 from a trailing-comma screen, the form's level on a form's write, else left out. The core uses the lower of this and the model's, 0 to 5 (section 8)                                                                                             |
| `channel`              | `CLIENT_ID` from the environment                                                                                                                                                                                                                   |
| `dateTime`, `ip`       | Request time and client address                                                                                                                                                                                                                    |
| `idempotencyKey`       | Writes only (`PUT`, `DEL`, `REV`): a UUIDv4 from `sendMutation()`. The core requires it but doesn't check it for repeats yet (section 6)                                                                                                           |
| `association`          | Which copy of the record: `LIVE`, `UNA` (pending), `HIS` (history) or `DEL` (deleted). Optional on `S`, `I` and `L`; on `Q` it goes in `data`. The frontend sends only `LIVE` and `UNA`, and only to read (section 11); a write never names a copy |

The core refuses a request without `controlName`, `servicePath`, `requestType`, `recordFunction`, `channel` or `ip` (400), one without `userId` (418), and one whose `userId` isn't the token's user (422).

**Which copy a read returns.** With no `association`, `S` and `I` look in `UNA`, `LIVE`, `HIS` and `DEL`, in that order, and return the first copy they find, so a pending copy comes before the live one. The frontend's own `S` always names the copy, live first (section 11). `L` and `Q` read `LIVE`. Naming an association the model doesn't list in its `ASSOCIATES` is a 500 (`LIVE` never needs listing, and `HIS` only for `Q`). Since `UNA` is looked in first, a model that doesn't list `UNA` can't be read with `S` or `I` unless the request names `LIVE`; one that lists `UNA` but not `DEL` can be read, but a missing record is a 500 instead of 413 or 207.

### `data`, by record function

| Function                 | `data` sent                                                                                                                                                                    | Sample                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- |
| `S`, `I`, `D`, `R`, `ID` | `{ recordId }`; `""` on `ID` with no typed candidate (the core ignores the ID and always makes a new one)                                                                      | `getSee`, `getNewId`                  |
| `A`, `V`                 | `{ recordId, record: {} }` on `PUT`: the core refuses any `PUT` without a `record` object, and doesn't read it here. The browser sends `{ recordId }`; `askCore` adds the rest | none                                  |
| `L`                      | `{ queryData: { listMode, idQuery, perPage, curPage } }`; `listMode` is `IDS` or `RECORDS` (`ListMode`)                                                                        | `getListIds`, `getListRecords`        |
| `Q`                      | `{ inqType, perPage, curPage, queryData: [{ queryField, queryOperator, queryValue }] }`, and `association` for another copy than `LIVE`                                        | `getCustomQuery`                      |
| `N`, `U`, `M`, `H`       | `{ recordId, record }`                                                                                                                                                         | `putInsert`, `putUpdate`, `putUpsert` |

> [!NOTE]
> A write carries no `auditData`, as in the core's write samples: the proxy drops whatever the browser left in the record's audit block (`withoutClientAudit`), so nobody can name another user as the maker. The core stamps the block again on `N`, but not on `U` (section 9). Two more things differ between the browser and the core: the requests `askCore` translates (section 11), and an inquiry search (`Q`). For a search the browser sends `{ recordId, queryString, curPage }`, the saved inquiry's ID and the operator's filters, and the proxy builds the search above from the saved inquiry (`resolveInquiryRequest`), so a tampered request can't pick another table or branch.

### Lists and searches

- **Pages** (`L` and `Q`): `curPage` starts at 1, `perPage` is at most 2000, both are numbers, and the reply carries no total count.
- **`idQuery`** (`L`) matches anywhere in the record ID, not only at its start.
- **Pending records** are listed only with `association: "UNA"`. The record finder's "Show pending" sends it; the proxy refuses an `association` from the browser on anything but `L`, and any value but `UNA`. On a model without `UNA` the core refuses the list, and the finder says it could not load it.
- **`queryData`** (`Q`) needs at least one condition, and a record must meet all of them. A condition is on a single-value column or on an `auditData` field (`auditData.recordStatus`).

| `queryOperator`                    | `queryValue`                                                            |
| ---------------------------------- | ----------------------------------------------------------------------- |
| `eq`, `ne`, `gt`, `ge`, `lt`, `le` | One value                                                               |
| `bt` (between)                     | A list of two values                                                    |
| `in`                               | A list of 1 to 1000 values                                              |
| `lk` (like)                        | Text with `%` where anything may stand (`%ali%`); `String` columns only |
| `nu` (empty), `nn` (not empty)     | None                                                                    |

A `Date` value is `yyyy-MM-dd`, a `DateTime` is UTC and ends in `Z`, and a `Time` is `HH:mm:ss`. A `Boolean` column takes only `eq`, `ne`, `in`, `nu` and `nn`. Anything else is a 500.

---

## 4. Request types and record functions

`RequestType` is `GET`, `PUT`, `DEL`, `REV`, the same four the frontend sends (`CbsRequestType`).

`RecordFunction` has 18 codes. The frontend uses 13 of them (`CbsRecordFunction` in `src/types/access.ts`), each one also a user right:

| Code | Core name   | Frontend               | Code | Core name         | Frontend |
| ---- | ----------- | ---------------------- | ---- | ----------------- | -------- |
| `S`  | `SEE`       | yes                    | `H`  | `HOLD`            | yes      |
| `I`  | `INSERT`    | yes (open for editing) | `HR` | `HISTORY_RESTORE` | no       |
| `A`  | `AUTHORIZE` | yes                    | `P`  | `PRINT`           | no       |
| `V`  | `VERIFY`    | yes                    | `AR` | `AUDITOR_REVIEW`  | no       |
| `R`  | `REVERSE`   | yes                    | `N`  | `INSERT_ONLY`     | yes      |
| `C`  | `COPY`      | no                     | `U`  | `UPDATE`          | yes      |
| `L`  | `LIST`      | yes                    | `M`  | `UPSERT`          | yes      |
| `ID` | `ID`        | yes                    | `B`  | `BATCH`           | no       |
| `Q`  | `QUERY`     | yes                    | `D`  | `DELETE`          | yes      |

Which request type may carry which function is `CBS_REQUEST_PAIRS` (`src/types/protocol.ts`); the proxy refuses any other pair with 400. The core has its own list (`TransactionOperation`), and the two don't match yet:

| Request type | Functions the frontend sends | What the core does with them today                                                                   |
| ------------ | ---------------------------- | ---------------------------------------------------------------------------------------------------- |
| `GET`        | `S`, `I`, `L`, `ID`, `Q`     | Reads                                                                                                |
| `GET`        | `A`                          | **Authorizes the record**, like `PUT` + `A`, so the frontend turns it into a read first (section 11) |
| `GET`        | `D`, `R`                     | Refuses the pair, 400 `FOURZ0`                                                                       |
| `PUT`        | `N`, `U`, `M`                | Saves (section 9)                                                                                    |
| `PUT`        | `A`                          | Authorizes the pending copy (section 8)                                                              |
| `PUT`        | `V`                          | Verifies the pending copy, one step at level 2 to 5 (section 8)                                      |
| `PUT`        | `H`                          | Refuses the pair, 400 `FOURZ0`                                                                       |
| `DEL`        | `D`                          | Takes the pair but nothing handles it yet, 500 `FIVEZ0`                                              |
| `REV`        | `R`                          | Takes the pair but nothing handles it yet, 500 `FIVEZ0`                                              |

The core also takes `GET` + `V`, which verifies the record like `PUT` + `V`; the frontend never sends it. It lists `GET` + `C`, `HR`, `P` and `AR` too, with nothing behind them yet.

> [!WARNING]
> `GET` + `A` is a write. It was a read when this page was first written; since 22 December 2026 the core authorizes the record on it. To read a pending record without changing it, send `GET` + `S` with `association: "UNA"`: the pending copy, or 413 when there is none. The frontend does this: its own `GET` + `A` never reaches the core as that (`askCore`, section 11).

The frontend's rule is that a read is always `GET`, and a submit is the request type of what it changes: `GET` + `A`, `GET` + `D` and `GET` + `R` to open the record for that action, then `PUT` + `V`, `PUT` + `A`, `PUT` + `H`, `DEL` + `D` and `REV` + `R` when the operator submits. The core doesn't follow that rule for `A` and `V`, and doesn't have hold, delete or reverse yet.

What the frontend means by the last two:

- **`REV` + `R` is a reject.** It drops the pending copy (`INAU` or `VERF`), and a live record stays as it is. The frontend never sends it to reverse a live record.
- **`DEL` + `D` carries only the record ID.** The core picks the copy: the frontend doesn't know which copies a model keeps. The Delete button sends it on a live record, and as "Discard Draft" on a held one (`IHLD`), where the screen enables it for the maker only.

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

| Field            | Meaning                                                                                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`         | A `ResponseStatus` word: `SUCCESS`, `FAILED`, `PENDING`, `PROCESSING`, `REJECTED`, `CANCELLED`, `ERROR`, `UNKNOWN`. The samples show `SUCCESS` and `FAILED` |
| `statusCode`     | The core's **response code** from `Status` (section 6). It is not an HTTP status                                                                            |
| `idempotencyKey` | On a failure, copied from an `Idempotency-Key` HTTP header, not from `context`. The frontend doesn't send that header, so it is `null`                      |
| `errors`         | A list of `{ code, field, message }`. `code` is the `Status` name (`TWOZ7`, `FOURZ1`)                                                                       |
| `data`           | The result (section 7), or `null` on a failure                                                                                                              |

> [!WARNING]
> `errors[].message` can hold a full Java stack trace. It must never reach the browser, and is logged only at `debug`. The operator sees the top-level `message`.

---

## 6. Response codes

`Status` gives each code four parts: a name, the response code sent in `statusCode`, the HTTP status the core answers with, and a `StatusCategory`. Several codes share one HTTP status, so the frontend decides by `statusCode` (or its category), never by the HTTP status alone.

In the frontend this table is `CoreStatus` (`src/types/core-status.ts`), and `coreOutcome` turns a code into what the Workbench does: the four codes with a meaning of their own (202, 204, 207, 413) by name, every other code by its category. A new core code is one row there.

The Workbench answers in the same envelope. `/api/proxy` passes the core's reply on as it came (minus the error details), and every refusal of its own uses the matching row: no session `FOURZ3`, a right or Four-Eyes refusal `FOURZ22`, an invalid body `FOURZ0`, a save that breaks the config rules `FOURZ37`, an unreachable core `FIVEZ3`. The browser decides by `statusCode` alone. The HTTP status only tells the network layer (`httpStatusOf` in `src/app/api/_lib/response.ts`): 200 when the request went through (done, 207, 204), 401 when the session ended (an `AUTHENTICATION` code, after the proxy ends the session), else the row's HTTP status.

The core sends only these today: 200, 207, 400, 401, 403, 404, 406, 413, 416, 418, 422, 437 and 500. The rest are in `Status` with nothing sending them yet.

The codes the frontend acts on:

| `statusCode`  | Name                            | Category         | HTTP      | Meaning                                                                                                                | The frontend should                        |
| ------------- | ------------------------------- | ---------------- | --------- | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| 200           | `TWOZ0`                         | `SUCCESS`        | 200       | Done                                                                                                                   | Show the result                            |
| 201           | `TWOZ1`                         | `TRANSACTION`    | 200       | Transaction failed                                                                                                     | Treat as a failure (despite the 2xx code)  |
| 202           | `TWOZ2`                         | `TRANSACTION`    | 200       | Same idempotency key, already successful (not sent yet)                                                                | Treat as done (a retried save that worked) |
| 204           | `TWOZ4`                         | `TRANSACTION`    | 202       | Same key still in progress (not sent yet)                                                                              | Wait; retry with the same key              |
| 207           | `TWOZ7`                         | `TRANSACTION`    | 202       | `GET` + `I`: the typed ID is free ("New ID Provided")                                                                  | Open a new record in EDIT with that ID     |
| 400           | `FOURZ0`                        | `VALIDATION`     | 400       | Invalid request                                                                                                        | Show the message                           |
| 401           | `FOURZ1`                        | `AUTHENTICATION` | 401       | Wrong user name or password (login)                                                                                    | Show the message on the login page         |
| 402           | `FOURZ2`                        | `AUTHENTICATION` | 401       | Token mismatch                                                                                                         | End the session                            |
| 403           | `FOURZ3`                        | `AUTHENTICATION` | 401       | Token expired                                                                                                          | End the session                            |
| **404**       | `FOURZ4`                        | `AUTHENTICATION` | 401       | **Token not valid** (not "record not found")                                                                           | End the session                            |
| 406           | `FOURZ6`                        | `AUTHENTICATION` | 400       | Missing or bad authorization header                                                                                    | End the session                            |
| 409           | `FOURZ9`                        | `VALIDATION`     | 400       | A field length does not match                                                                                          | Show the message                           |
| **413**       | `FOURZ13`                       | `BUSINESS`       | 404       | **Record not found**                                                                                                   | Stay IDLE, "Record not found"              |
| 417, 419, 422 | `FOURZ17`, `FOURZ19`, `FOURZ22` | `AUTHORIZATION`  | 403       | IP not allowed, user disabled, no permission for the app. Only 422 is sent today, when `userId` isn't the token's user | Access denied, with the message            |
| 416, 418      | `FOURZ16`, `FOURZ18`            | `VALIDATION`     | 400       | Body missing, mandatory field empty                                                                                    | Show the message                           |
| 437           | `FOURZ37`                       | `VALIDATION`     | 422       | Invalid data                                                                                                           | Show the message                           |
| 500, 503      | `FIVEZ0`, `FIVEZ3`              | `SYSTEM`         | 500 / 503 | Internal error, service unavailable. 500 is also many refusals, see below                                              | Outage: change nothing on screen           |

The other codes (405 method not allowed, 407, 408, 410 to 412, 414, 415, 420 to 436 account and transfer rules) need nothing special: the frontend shows the core's message. 203 `TWOZ3` is a row too (HTTP 200, `TRANSACTION`): "Duplicate API Transaction Unique ID Error", a repeated request ID like 202 and 204, not a record ID that is already taken. The mock answers it for a taken record ID, on `GET` + `ID` and on `PUT` + `N`; the core doesn't (section 12).

**A 500 is not always an outage.** The core also answers 500 `FIVEZ0` when it refuses a request it understood. The message is then only "Internal Server Error!", and the reason is inside `errors[0].message`, which the operator never sees. These are refusals, not outages:

- `GET` + `S` on a record that doesn't exist, when no `association` was sent
- `GET` + `I` on a record that is only in history or deleted
- `PUT` + `U` that changes nothing ("Live record has not been changed.")
- `GET` + `ID` on a model whose IDs are typed (`USERDEFINEID: true`)
- an unknown model, an association the model doesn't list, a wrong inquiry field or operator, `perPage` over 2000
- `DEL` + `D` and `REV` + `R`, which nothing handles yet

**A repeated save is not caught.** The core doesn't compare idempotency keys, so a retry runs the write again. Never retry a save automatically after a timeout: read the record first.

---

## 7. `data` in a reply

| Request                          | `data`                                                         | Sample                             |
| -------------------------------- | -------------------------------------------------------------- | ---------------------------------- |
| `GET` + `S` / `I`, and a write   | `{ recordId, record }`                                         | `getSee`, `getInsert`, `putInsert` |
| `GET` + `A` (a write, section 4) | `{ recordId, record: { recordId, record } }`, one level deeper | none                               |
| `GET` + `L`, `IDS`               | `{ recordIds: [...] }`                                         | `getListIds`                       |
| `GET` + `L`, `RECORDS`           | `{ records: [{ recordId, record }] }`                          | `getListRecords`                   |
| `GET` + `Q`                      | `{ records: [{ recordId, record }] }`                          | `getCustomQuery`                   |
| `GET` + `ID`                     | `{ recordId }`                                                 | `getNewId`                         |
| `GET` + `I` on a free ID         | `null` (code 207)                                              | `getInsertNew`                     |

The frontend reads these shapes as they come, with nothing reshaped on the way: `readCoreRecord`, `readCoreRecords` and `readCoreRecordIds` (`src/lib/data-parsers/core-record-parser.ts`) check them, a screen reads columns from `record` and the key from `recordId`, and a JSON tab shows `data` as it came. A row that isn't `{ recordId, record }` (no record, a blank or non-text ID) is left out. List rows can hold `null` values for fields the record never set.

---

### `Array` columns

An `Array` column has its own fields in `PROP`. The form engine reads and writes it as a list of objects, and `STRUCTURE` says how many:

| `STRUCTURE`  | Value                          | On the form                                          |
| ------------ | ------------------------------ | ---------------------------------------------------- |
| `S` (single) | `[{ "city": "Dhaka" }]`        | One group of fields                                  |
| `M` (multi)  | `[{ "city": "Dhaka" }, { … }]` | One group per object, with buttons to add and remove |

Every column with fields in `PROP` is an `Array`, and its value is always a list, never a plain object: `auditData`, `ASSOCIATES` and `IDDEF` hold one object, `PROPERTIES` holds many (the core's model of `MODEL.SCHEMA` still declares it `S`). `IDDEF` was a plain object before, and models saved then can still hold it that way: Model Config reads both and writes the list. A path into such a column needs no row number for its first item (`IDDEF.IDPREFIX`, `auditData.inputter`): `path-utils.ts` in `cbs-form-spec` reads and writes it there, for every column. A form built on a column that holds a plain object shows it empty. Section 12, question 14.

---

## 8. Record statuses

`RecordStatus` is stored in the record's `auditData.recordStatus`. The frontend's `CbsRecordStatus` (`src/types/status.ts`) uses the same values:

| Value  | Core name | Meaning (from the core)                               | Frontend buttons (`RECORD_ACTIONS`)                                           |
| ------ | --------- | ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `INAU` | `INAU`    | Awaiting authorisation                                | Verify, Authorize, Reject (`REV` + `R`)                                       |
| `VERF` | `VERF`    | Undergoing one or more verification steps             | Verify, Authorize, Reject                                                     |
| `IHLD` | `IHLD`    | Held, can't go through normal processing              | Commit or hold again; Discard Draft by its maker (`DEL` + `D`); not Authorize |
| `HNAU` | `HNAU`    | A historical record restored for lifecycle processing | None: nothing in the core sets it yet                                         |
| `REVE` | `REVE`    | Reversal                                              | None                                                                          |
| `""`   | `LIVE`    | Fully authorised, the live record                     | Delete (`DEL` + `D`); not Hold                                                |

The core reads a `null`, blank or missing status as `LIVE` (`RecordStatus.fromValue`), and so does the frontend (`recordStatusOf`). `INAU`, `VERF`, `IHLD` and `HNAU` are the core's pending (unauthorized) statuses: the proxy never caches a copy in one of them, or one whose audit it can't read (`isPendingCopy`). The core has no deleted status; the frontend's `DEL` and `NEW` are screen-only (`NEW` is a record not saved yet). Nothing in the core sets `IHLD`, `HNAU` or `REVE` yet.

### From saved to live

The level that counts is the lower of the model's `AUTHLEVEL` and the request's `authLevel`:

| Level                                           | After `PUT` + `N` | What makes it live                                                                                                                                                               |
| ----------------------------------------------- | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0, or a model without `UNA` in its `ASSOCIATES` | `LIVE` at once    | Nothing more                                                                                                                                                                     |
| 1                                               | `INAU`, in `UNA`  | `PUT` + `A` by anyone but the maker                                                                                                                                              |
| 2 to 5                                          | `INAU`, in `UNA`  | `PUT` + `V` by as many different users as the level minus one, none of them the maker (the status becomes `VERF`), then `PUT` + `A` by someone who is neither maker nor verifier |

Authorizing copies the old live record to history as `<recordId>;<version>`, moves the pending copy to live, and removes it from `UNA`. A step taken by the wrong user, or out of order, is 437 `FOURZ37` with a readable message. With no pending copy it is 413.

**The level the frontend sends** (`resolveAuthLevel`, `src/app/api/_lib/auth-level.ts`):

- A write from a trailing-comma screen (`CUSTOMER,`) carries 0. The core refuses to authorize a pending record at that level (437), so a checker opens it without the comma.
- A write from a form carries the form's own level, `authNumber` in FORM.SCHEMA. The core never reads that field. The browser names its form (`formName`), and the proxy reads the level from the saved form and doesn't pass the name on.
- Any other write, and every read, carries none, so the core uses the model's. So does a write from a form whose level is empty, or that is itself waiting for approval. A new form starts empty.

A form can only lower the model's level, never raise it: a form saved with 1 needs one checker even on a model at level 3, so set a form's level only to ask for fewer steps. The core works the level out again on every step, so a record must be verified and authorized through a form with the same level it was saved with.

---

## 9. The audit block

Every model ends with a column `auditData` (`SN` `"0"`, `TYPE` `Array`, `STRUCTURE` `S`) whose sub-columns are the core's `AuditDataField`, plus three for a delete (`0_16` to `0_18`) that the core's model of `MODEL.SCHEMA` declares and the enum doesn't have yet. None of the values reaches the core from the browser: the proxy drops a write's `auditData` (`withoutClientAudit`, `src/app/api/_lib/record-guards.ts`). Whether the core then stamps a new one depends on the save:

| Save                                 | Where it goes                             | Audit block                                             |
| ------------------------------------ | ----------------------------------------- | ------------------------------------------------------- |
| `N` (not `MODEL.SCHEMA`, section 10) | `UNA` or `LIVE`, by the level (section 8) | A new stamp, version 1                                  |
| `U`                                  | `LIVE` at once                            | **None**: the record is stored as sent, without a stamp |
| `M` on `MODEL.SCHEMA`                | `UNA` or `LIVE`, by the level             | A new stamp, next version                               |
| `M` on any other model               | `LIVE` at once                            | **None**, as for `U`                                    |
| `A` and `V`                          | `LIVE` (`A`), `UNA` (`V`)                 | The checker or verifier, time and channel are added     |

> [!WARNING]
> Today a `U` replaces the live record with no approval, no history copy and no check that someone else changed it in between, and it erases the record's audit stamp. After that the record names no maker, and the core can't replace it with a newly authorized copy: the authorize is refused with 437, because the live record it must archive has no valid stamp. `U` on a record that is only pending is 413.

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
| `inputChannel`, `authChannel`, `verifiers[]` (`verifier`, `verifiedDateTime`, `verificationChannel`), `auditor`, `auditDateTime`, `auditChannel`, `department`, `orgUnit` | Audit panel                                              |
| `deletedBy` (`0_16`), `deleteDateTime` (`0_17`), `deleteChannel` (`0_18`)                                                                                                 | Audit panel                                              |

Dates have up to nine fractional digits. The core normally writes `inputDateTime` in UTC (`2026-12-24T04:55:02.913098882Z`) and the verify and authorize times with the server's offset (`+06:00`); older records can have no offset. The frontend reads all three, a time with no offset as bank time (`toIsoDateTime`), and converts them only to show them in the audit panel.

The frontend keeps the list as it came and reads its one stamp with `readAuditStamp` (`auditDataSchema`). An audit block beside `record`, a bare object instead of the list, a list of more than one stamp, or a stamp in other names reads as none: no status (so `LIVE`), no maker (so Four-Eyes refuses every authorize and reverse), no version.

In a form layout, a condition on `auditData.inputter` (or any `auditData.*` field) tests that stamp. The `auditData` column of a model isn't edited: Model Config sends it back as the core sent it, and a form without a layout leaves it out.

---

## 10. Model Config against the core

Model Config edits `MODEL.DEFINITION`, whose record IDs are typed by the user. For now the frontend sends it as `MODEL.SCHEMA` (`CbsControlTable.MODEL_DEFINITION`), the name in the samples. To the core these are two different tables, and it handles them differently:

|                          | `MODEL.SCHEMA` (sent today)                                                                                                                      | `MODEL.DEFINITION`                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| `PUT` + `N`              | 200, but **nothing is saved**; `record` in the reply is only the ID                                                                              | Saved with a stamp, by the level                     |
| `PUT` + `U`              | Saved to `LIVE` without a stamp. The core then looks the model up in the `MODEL.DEFINITION` table: if it isn't there it answers 500 after saving | Saved to `LIVE` without a stamp                      |
| `PUT` + `M`              | Saved with a stamp, by the level                                                                                                                 | Saved to `LIVE` without a stamp                      |
| Does the core run on it? | No: nothing in the core's source reads its models from here                                                                                      | Yes: every model the core uses comes from this table |

So on `MODEL.SCHEMA` only `M` saves a model properly today, and the proxy sends every model save as `M` (`askCore`). This follows the core's source and has not been tried on a running core. A model saved there isn't used by the core until it is also in `MODEL.DEFINITION`. Which table Model Config should write is section 12, question 2.

**The copies a model keeps (`ASSOCIATES`, "Other Tables" on the screen).** Shaped like a single (`S`) `Array` column (section 7): a list with one object, each key naming its own copy. `LIVE` is always there and needn't be named:

```json
"ASSOCIATES": [{ "UNA": "UNA", "HIS": "HIS", "DEL": "DEL" }]
```

- A ticked copy is sent with its value. An unticked one is left out: with only `UNA` and `HIS` ticked, the core gets `[{ "UNA": "UNA", "HIS": "HIS" }]`.
- The frontend refuses `true` and `false` as values. The core counts only text and would skip them, and a model without `UNA` saves straight to `LIVE`.
- Some models still hold the older plain list, `["UNA", "HIS", "DEL"]`. The core still reads it, and so does the frontend, so their forms open. Model Config can't show it: every box looks unticked until the core rewrites the model (section 12, question 13).

Each action, the core's answer, and what the frontend does with it today:

| Action                              | Request                                               | Core answers                                                                    | Frontend today                                                                                          |
| ----------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| View a model                        | `GET` + `S` `{ recordId }`, naming `LIVE`, then `UNA` | 200 `{ recordId, record }` (`getSee`)                                           | Works                                                                                                   |
| New model: type the ID, press Enter | `GET` + `I` `{ recordId }`                            | 207 `TWOZ7` `FAILED`, `data: null`                                              | Works: a new record opens in EDIT with the typed ID                                                     |
| A model that doesn't exist (View)   | `GET` + `S`, naming `LIVE`, then `UNA`                | 413 `FOURZ13`                                                                   | "Record not found"                                                                                      |
| Save a new model                    | `PUT` + `M` `{ recordId, record }`                    | 200, saved with a stamp, by the level                                           | Works. The proxy first reads the saved model (`verifySavedModel`) and refuses an ID that is taken (437) |
| Save an edited model                | `PUT` + `M` `{ recordId, record }`                    | 200; 437 when a change is already pending; 500 when the live model has no stamp | Works, and the change waits for approval                                                                |
| A refused save                      | any write                                             | `FAILED` with error objects                                                     | The core's message, one toast by the code's outcome; often only "Internal Server Error!" (section 6)    |

---

## 11. Where the frontend differs from the core today

The envelope, the field names, the record function codes, the statuses and the audit block's fields match the core. The points below don't.

### What the frontend translates

Screens, rights and the proxy's checks keep the app's own terms. `askCore` (`src/app/api/_lib/ask-core.ts`), the last step before the core, turns a request into the core's terms. When the core changes one of these, change it there only.

| The app asks                                         | The core is sent                                                                                          | Why                                                                                                          |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `GET` + `S`, a record to view                        | `GET` + `S` with `association: "LIVE"`; only when that is missing, again with `"UNA"`                     | A change waiting for approval must not reach other users' screens, and a missing record is then 413, not 500 |
| `GET` + `A`, a pending record to check               | `GET` + `S` with `association: "UNA"`                                                                     | The core's `GET` + `A` authorizes the record                                                                 |
| `PUT` + `A` or `V`, `{ recordId }`                   | `{ recordId, record: {} }`                                                                                | The core refuses a `PUT` without `record`                                                                    |
| `PUT` + `N` or `U` on `MODEL.SCHEMA`                 | `PUT` + `M`                                                                                               | There `N` saves nothing and `U` loses the audit stamp (section 10)                                           |
| An inquiry's operators: `RG`, `CT`, `SW`, `EW`, `LK` | `bt` with a list of two values; `lk` with `%` around, after or before the text; `lk` with each `*` as `%` | The core has no other operators (section 3)                                                                  |
| An inquiry with no condition                         | `GET` + `L`, `RECORDS`                                                                                    | The core refuses a `Q` without a condition                                                                   |
| An inquiry on a controller ending in `$UNA`          | The table's own name, with `association: "UNA"`                                                           | The core has no `$UNA` tables                                                                                |

Three things follow from how the core works:

- **`%` and `_` in a filter are wildcards.** The core's `lk` has no way to escape them, so `10%` typed in a "Contains" filter also finds `100`.
- **Verify can be refused.** The button is enabled on every pending record, because only the core knows the record's level for certain. At level 1 the core answers 437, "Verification is not required".
- **After a model is edited, View still shows the approved one** until the change is authorized. Manage Record shows the pending change.

### Waiting for the core

The frontend is ready for these, or can't settle them alone. Keep the code, but don't offer the action on a live core until the core has it.

| Action                                                   | On the core today                            | Question (section 12) |
| -------------------------------------------------------- | -------------------------------------------- | --------------------- |
| Editing a live record (`PUT` + `U`)                      | Goes live at once and erases the audit stamp | 1                     |
| Using a model saved in Model Config                      | The core doesn't run on `MODEL.SCHEMA`       | 2                     |
| Editing a model that an earlier `U` left without a stamp | `M` is refused, 500                          | 1, 2                  |
| Editing a record of a model without `UNA` (`GET` + `I`)  | 500                                          | 4                     |
| Hold, reject, delete, discarding a held draft            | Refused (400) or not handled (500)           | 5                     |
| Approving a delete before it happens                     | Nothing marks a pending delete               | 5                     |
| Editing a record that is still pending                   | 413 (437 on `MODEL.SCHEMA`)                  | 6                     |
| A safe retry of a save                                   | Runs the write again                         | 8                     |
| Checking a record without saving it (Validate)           | No request does it                           | 15                    |

---

## 12. Open questions for the core team

1. **Editing with approval.** `PUT` + `U` (and `M` on every model but `MODEL.SCHEMA`) writes straight to `LIVE`: no approval, no history, no new stamp. Will edits go through `UNA` like `N`? Until then, should a write carry the old `auditData` so that it isn't lost?
2. **`MODEL.SCHEMA` or `MODEL.DEFINITION`.** Which one should Model Config write? How does a model get from `MODEL.SCHEMA` into the table the core runs on, and will `PUT` + `N` on `MODEL.SCHEMA` save?
3. **`GET` + `A` and `GET` + `V` change data.** Is that meant to stay, next to `PUT` + `A` and `PUT` + `V`? A `GET` that writes is easy to send by accident.
4. **A missing record.** Can `GET` + `S` without an `association` answer 413, as `GET` + `I` does, instead of 500? And can it skip an association the model doesn't list, instead of failing on it?
5. **Hold, delete, reverse, reject, restore.** Which request pairs will they use, and when? How should the frontend read the record first (`GET` + `D` and `GET` + `R` are refused today)? The Workbench sends `REV` + `R` only to reject: will it discard an `INAU` or `VERF` copy and leave the live one? It sends `DEL` + `D` with only the record ID, to delete a live record or to discard the user's own held draft: will the core refuse to drop another user's draft? The proxy can't check that. The request doesn't say which of the two the user meant, so two cases need an answer. (a) The record has both, and the user deletes the live one: if the core drops the draft first, the live record stays although the user asked to delete it. (b) The user discards a draft that is already gone, for example discarded in another window: the same request would delete the live record. How will the core tell a discard from a delete, or refuse when it can't? A delete of a live record should wait for approval as a save does: how will the pending copy say that it is a delete and not an edit (a status of its own, for example), so the checker knows what they approve?
6. **Correcting a pending record.** How does a maker fix a record that is still `INAU`? `U` answers 413 when there is no live copy, and changes the live copy when there is one.
7. **Trust.** The core takes `authLevel` from the request, so a caller that sends 0 skips approval, and it checks no user rights. Will it check both itself, or is the frontend's proxy the only guard? It also works the level out again on every step and doesn't keep the one the record was entered with, so a checker whose request carries a lower level skips the verifiers. Will it store the level with the pending record?
8. **Repeated requests.** When will the core check the idempotency key? How do 202, 203 and 204 differ, and does 202 carry the original `data`?
9. **Stale saves.** Will a write be refused when `currNumber` has moved on since the record was read?
10. **Readable errors.** Can `errors[].message` carry a short message instead of a stack trace, and can a refusal have its own code and message instead of 500 "Internal Server Error!"?
11. **A record ID that is already taken.** `PUT` + `N` answers 500 "Database operation failed.", or saves a pending copy with version 1 when only a live copy exists. Can it have a code of its own?
12. **Total count.** Can `L` and `Q` return how many records there are, so a table can show its last page?
13. **Models with the old `ASSOCIATES` list.** Can they be rewritten to the object shape (section 10)? After that the frontend stops reading the list.
14. **`IDDEF` as a list.** An `Array` column now always holds a list (section 7). In the source we have (24 December 2026), `ModelDefinitionService` still reads the ID prefix, pattern and sequence from a plain object: does the running core read them from the list? And can the models that hold the plain object be rewritten? After that the frontend stops reading it.
15. **Validate without saving.** Validate should run the frontend's rules, then the core's. The core has an empty `validate` hook (`RecordLifecycle`) that nothing calls, and no request pair for it. Which pair will check a whole record without writing it, and how will the reply name the field of each error, so the form can mark it? Until then Validate runs only the frontend's rules ("Form Check Passed"), and the core first checks a record when it is saved.

### Answered by the core's source

| Question asked before                               | Answer                                                                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Can `auditData` hold more than one stamp?           | No. The core refuses a record with any other number of stamps (437)                                                          |
| What does 207 answer with?                          | HTTP 202, category `TRANSACTION`                                                                                             |
| `GET` + `I` on an unknown ID when IDs aren't typed? | 413 `FOURZ13`, when the model lists `UNA` and `DEL` in its `ASSOCIATES`                                                      |
| `GET` + `ID` with a typed ID that exists?           | The typed ID is ignored; the core makes a new one                                                                            |
| Which actions does `VERF` allow?                    | More `V` until the level is met, then `A`. `HNAU` is treated like `INAU`, but nothing sets it yet                            |
| Are names case-sensitive?                           | Control names aren't (the core upper-cases them). Record IDs are, so sending them upper-cased must match how they are stored |
| Does `GET` + `R` return the pending copy?           | Neither copy: the core refuses the pair (400)                                                                                |
