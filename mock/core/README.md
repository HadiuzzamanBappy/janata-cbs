# 🧪 CBS Mock Core (`@mock/core`)

An in-memory stand-in for the REST core, used when `DATA_SOURCE=static` (set `CACHE_ENABLED=false` too, for a setup with no dependencies). It answers the same paths and REST bodies as the core at `CORE_URL`, with the same reply envelope, so the app runs, login included, with no core, Redis or network. Data comes from the tables in [`@mock/db`](../db/README.md).

It is server-only (`import "server-only"`). The browser never imports it: client code only calls `/api/proxy` and the auth routes.

---

## 🔎 Where it's called

`sendToCore()` in `src/lib/infra-core/rest-client.ts` is the one offline / live switch. With `isStaticMode()` it calls `mockCore(path, body)` instead of `fetch`, and copies the reply as if it came over the wire. Everything around it runs as it does live: `toCoreRequest` builds the body, `coreReplySchema` checks the reply, `flattenCoreData` flattens it. Offline, `dispatch()` sends every service (any `servicePath`) to the mock.

| Path           | Handler        | File               | Answers                                                                                                                      |
| -------------- | -------------- | ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `/auth/login`  | `handleLogin`  | `auth-handlers.ts` | The core's REST login reply from `SC_USER` (key = sign-on name, `data.userId` = the user ID); a wrong password is `FAIL` 401 |
| `/auth/logout` | `handleLogout` | `auth-handlers.ts` | `{ loggedOut: true }`                                                                                                        |
| `/transaction` | by pair, below |                    | A pair outside `CBS_REQUEST_PAIRS` is `FAIL` 400; an unknown table `RECORD_NOT_FOUND` 404                                    |

## 🎯 `/transaction` routing (`mockCore`)

| Request                    | Handler       | File                   | Behaviour                                                                                                                                              |
| -------------------------- | ------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET` + `S`                | `handleRead`  | `query-handlers.ts`    | `{ recordId, record, auditData }`: the live copy, else the unauthorized one (a record never authorized)                                                |
| `GET` + `I`, `A`, `D`, `R` | `handleRead`  | `query-handlers.ts`    | The unauthorized copy first (the copy to edit, authorize, delete or reject), else the live one                                                         |
| `GET` + `L`                | `handleList`  | `query-handlers.ts`    | One page of `{ recordIds }` (`IDS`) or `{ records }` (`RECORDS`), filtered by `idQuery`                                                                |
| `GET` + `ID`               | `handleNewId` | `query-handlers.ts`    | `{ recordId }`: a free typed candidate, 409 for a taken one, 400 without one on a user-defined-ID table, else the next free ID with the model's prefix |
| `GET` + `Q`                | `handleQuery` | `inquiry-handlers.ts`  | The proxy's search: `controlName` is the controller's table (`$UNA` reads unauthorized copies), `queryData` filters it (lowercase operators)           |
| `PUT` + `N` / `U` / `M`    | `handleWrite` | `mutation-handlers.ts` | A `UA` copy of the whole record. `N` only for an ID no record has (409), `U` only for one that exists (404). `authLevel` 0 goes live as `AU`           |
| `PUT` + `H`                | `handleWrite` | `mutation-handlers.ts` | Holds the whole draft as the `HLD` copy                                                                                                                |
| `PUT` + `A`                | `handleWrite` | `mutation-handlers.ts` | The pending copy goes live as `AU` with the checker's stamp; a held copy can't (409)                                                                   |
| `DEL` + `D`, `REV` + `R`   | `handleWrite` | `mutation-handlers.ts` | Drops the unauthorized copy (a delete, or a reject); otherwise the live record moves to the `DEL` bucket as `DEL` / `REV`                              |

A table holds a record's live copy (`LIVE`) and at most one unauthorized copy (`INAU`), held or pending, as the plan's "Waiting on the core" assumes.

> [!IMPORTANT]
> Like the core, the mock stamps `recInputter`, `recAuthorizer` and `recBranchCode` from the request `context` (the session user and branch), never from the request data. The mock itself doesn't check Four-Eyes: `/api/proxy` does, before the request reaches it, so offline a maker's own authorize is refused with 403 as it is against the core.

---

## 📦 Files

```text
mock/core/
├── index.ts               # mockCore(path, body): the offline core
├── transaction.ts         # readTransaction(body): the { context, data } of a /transaction request
├── database-router.ts     # resolveTable(controlName), toCoreRecord(id, stored)
├── response-factory.ts    # coreSuccess, coreFail: the core's REST reply envelope
└── handlers/              # auth, inquiry, mutation and query handlers (+ index.ts)
```

`resolveTable()` finds a table by control name, model key or `PREFIX_TABLENAME` (a `$UNA` / `$NAU` suffix names the same table) and returns its `LIVE`, `INAU` and `DEL` buckets, `entries(version)` and the table's model.

---

## ➕ Extending

- **A new table:** see "Adding a table" in [`@mock/db`](../db/README.md). The router finds it automatically, and every pair works on it.
- **A new request pair:** add it to `CBS_REQUEST_PAIRS`, route it in `mockCore()` and add a case to `scripts/verify/verify-mock-core.ts`.

---

## 🧪 Verification

```bash
pnpm verify:mock
```

It checks table resolution, login and logout, reads, lists, new IDs, the inquiry search, the whole lifecycle (`N`, `U`, `H`, `A`, `D`, `R`), refusals, and the flat replies through `dispatch`.
