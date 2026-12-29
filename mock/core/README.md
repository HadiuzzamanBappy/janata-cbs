# 🧪 CBS Mock Core (`@mock/core`)

An in-memory stand-in for the REST core, used when `DATA_SOURCE=static` (set `CACHE_ENABLED=false` too, for a setup with no dependencies). It answers the same paths, REST bodies and bearer token as the core at `CORE_URL`, with the same reply envelope, response codes (`CoreStatus` in `@/types`) and HTTP statuses, so the app runs, login included, with no core, Redis or network. Data comes from the tables in [`@mock/db`](../db/README.md).

It is server-only (`import "server-only"`). The browser never imports it: client code only calls `/api/proxy` and the auth routes.

---

## 🔎 Where it's called

`sendToCore()` in `src/lib/infra-core/rest-client.ts` is the one offline / live switch. With `isStaticMode()` it calls `mockCore(path, body, token)` instead of `fetch`, and copies the reply as if it came over the wire. Everything around it runs as it does live: the body is the request the proxy built (`buildCoreRequest`), `coreReplySchema` reads the reply and the error details are dropped; `data` goes on as the mock sent it.

Like the core, it reads every request strictly and refuses with a code:

- **Token** (every path but the login): none is `FOURZ6`; one the login didn't issue (`mock-token-<userId>`) is `FOURZ4`, so the proxy ends the session.
- **Body**: no `context` and `data` objects is `FOURZ16`; an empty `controlName`, `requestType`, `recordFunction`, `userId` or `branchCode`, or an `authLevel` that isn't a number, is `FOURZ18`, naming each (no `authLevel` at all is fine). Fields are trimmed but never upper-cased: the proxy's wire schema has already upper-cased control names and record IDs.
- **Refusals** look like the core's: `FAILED`, `data: null`, one error `{ code, field: null, message }` whose message is an exception text, as the core's stack traces are. Offline, `dispatch()` sends every service (any `servicePath`) to the mock.

| Path           | Handler        | File               | Answers                                                                                                                          |
| -------------- | -------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `/auth/login`  | `handleLogin`  | `auth-handlers.ts` | The core's REST login reply from `SC_USER` (key = sign-on name, `data.userId` = the user ID); a wrong password is `FOURZ1` (401) |
| `/auth/logout` | `handleLogout` | `auth-handlers.ts` | `{ loggedOut: true }`                                                                                                            |
| `/transaction` | by pair, below |                    | A pair outside `CBS_REQUEST_PAIRS`, or an unknown table, is `FOURZ0` (400)                                                       |

## 🎯 `/transaction` routing (`mockCore`)

| Request                    | Handler       | File                   | Behaviour                                                                                                                                                                                        |
| -------------------------- | ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET` + `S`                | `handleRead`  | `query-handlers.ts`    | `{ recordId, record }` (audit inside): the live copy, else the unauthorized one (a record never authorized); none is `FOURZ13` (413). With an `association` (`LIVE` or `UNA`), that copy only    |
| `GET` + `I`, `A`, `D`, `R` | `handleRead`  | `query-handlers.ts`    | The unauthorized copy first (the copy to edit, authorize, delete or reject), else the live one; none is `FOURZ13`; `I` on user-defined IDs `TWOZ7` (207)                                         |
| `GET` + `L`                | `handleList`  | `query-handlers.ts`    | One page of `{ recordIds }` (`IDS`) or `{ records }` (`RECORDS`), filtered by `idQuery`; `association: "UNA"` lists the unauthorized copies                                                      |
| `GET` + `ID`               | `handleNewId` | `query-handlers.ts`    | `{ recordId }`: a free typed candidate, `TWOZ3` for a taken one, `FOURZ18` without one on a user-defined-ID table, else the next free ID with the prefix                                         |
| `GET` + `Q`                | `handleQuery` | `inquiry-handlers.ts`  | The proxy's search: `controlName` is the controller's table, `data.association: "UNA"` reads unauthorized copies, `queryData` filters it (the core's operators, `bt` and `lk` with `%` included) |
| `PUT` + `N` / `U` / `M`    | `handleWrite` | `mutation-handlers.ts` | An `INAU` copy of the whole record. `N` only for an ID no record has (`TWOZ3`), `U` only for one that exists (`FOURZ13`). `authLevel` 0 goes live (`""`)                                         |
| `PUT` + `H`                | `handleWrite` | `mutation-handlers.ts` | Holds the whole draft as the `IHLD` copy                                                                                                                                                         |
| `PUT` + `V`                | `handleWrite` | `mutation-handlers.ts` | Adds the verifier to the pending copy (`VERF`); refused (`FOURZ37`) for a second time by the same user or when the level (`AUTHLEVEL`, `authLevel`) needs no more                                |
| `PUT` + `A`                | `handleWrite` | `mutation-handlers.ts` | The pending copy goes live (`""`) with the checker's stamp; a held copy can't (`TWOZ1`), nor one still to be verified or by one of its verifiers (`FOURZ37`), and no pending copy is `FOURZ13`   |
| `DEL` + `D`                | `handleWrite` | `mutation-handlers.ts` | Drops the user's own held draft when there is one. Otherwise the live record moves to the `DEL` bucket unchanged, at once: the core has no way yet to mark a delete that waits for approval      |
| `REV` + `R`                | `handleWrite` | `mutation-handlers.ts` | Drops the unauthorized copy (a reject); with none, the live record moves to the `DEL` bucket stamped `REVE` (the proxy only lets a reject through)                                               |

A table holds a record's live copy (`LIVE`) and at most one unauthorized copy (`INAU`), held or pending, as the plan's "Waiting on the core" assumes.

> [!WARNING]
> The mock answers `GET` + `A` as a read. **The real core authorizes the record on it**, so the proxy never sends it (`askCore`). Code that calls `dispatch()` directly must not send it either.

> [!IMPORTANT]
> Like the core, the mock writes a record's `auditData` itself, a list of one stamp: `inputter`, `authorizer`, their channels and `branchCode` come from the request `context` (the session user, channel and branch), never from the request data, and any stamp sent is dropped. The mock itself doesn't check the maker: `/api/proxy` does, before the request reaches it, so offline a maker's own authorize is refused (`FOURZ22`, HTTP 403) as it is against the core.

---

## 📦 Files

```text
mock/core/
├── index.ts               # mockCore(path, body, token): the offline core, { httpStatus, reply }
├── transaction.ts         # readTransaction(body): the { context, data } of a /transaction request, read strictly
├── database-router.ts     # resolveTable(controlName), toCoreRecord(id, stored)
├── response-factory.ts    # coreSuccess, coreFail: the core's REST reply envelope
└── handlers/              # auth, inquiry, mutation and query handlers (+ index.ts)
```

`resolveTable()` finds a table by control name, model key or `PREFIX_TABLENAME` (a `$UNA` suffix names the same table) and returns its `LIVE`, `INAU` and `DEL` buckets, `entries(version)` and the table's model.

---

## ➕ Extending

- **A new table:** see "Adding a table" in [`@mock/db`](../db/README.md). The router finds it automatically, and every pair works on it.
- **A new request pair:** add it to `CBS_REQUEST_PAIRS`, route it in `mockCore()` and add a case to `scripts/verify/verify-mock-core.ts`.

---

## 🧪 Verification

```bash
pnpm verify:mock
```

It checks table resolution, login, logout and the token, reads, lists, new IDs, the inquiry search, the whole lifecycle (`N`, `U`, `H`, `A`, `D`, `R`), refusals and the strict body, and the core's record shape through `dispatch`.
