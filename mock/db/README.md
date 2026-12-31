# 🏛️ CBS Mock Database (`@mock/db`)

The in-memory tables behind [`@mock/core`](../core/README.md) when `DATA_SOURCE=static`. They are named after the real CBS tables (`PREFIX_TABLENAME`) and seeded with sample records. Only `@mock/core` reads them, on the server; nothing in `src/` imports `@mock/db`.

---

## 🗄️ Table shape

Every table is a `CbsVersionedTable<T>` (`types.ts`) with four buckets:

```typescript
export interface CbsVersionedTable<T = Record<string, unknown>> {
  LIVE: Record<string, T>; // authorized records
  INAU: Record<string, T>; // unauthorized (pending) copies
  HIS: Record<string, T[]>; // history
  DEL: Record<string, T>; // deleted / reversed
}
```

Records are keyed by their bare ID (`AC1001`), never with an `_INAU` or `$UNA` suffix. The bucket says which copy it is. (The `*_INAU` names exported by some table files are bucket constants, not record keys.)

A record has the structure the core stores:

- `auditData` is one stamp object (`StoredAuditData` in `types.ts`), with the channels and `verifiers`.
- Every `Object` column of a model in `SC_MODEL_CONFIG` has its sub-columns in `PROP` (no other column has one; `MENU_TREE.menuTree`, which nests itself, lists none), and the last column is the core's own `auditData` (`AUDIT_DATA_COLUMN`).

---

## 📋 Tables (`CBS_PHYSICAL_TABLES`)

| Physical table      | Model key (`SC_MODEL_CONFIG`) | Example record keys                                           |
| ------------------- | ----------------------------- | ------------------------------------------------------------- |
| `AC_ACCOUNT`        | `ACCOUNT`                     | `AC1001`, `AC1002`                                            |
| `CUST_CUSTOMER`     | `CUSTOMER`                    | `CUST1001`                                                    |
| `FT_FUNDS_TRANSFER` | `FUNDS.TRANSFER`              | `FT260001`                                                    |
| `SC_BRANCH`         | `BRANCH`                      | `JB0001`                                                      |
| `SC_CONTROL`        | `CONTROL`                     | `ACCOUNT`, `BRANCH` (command names)                           |
| `SC_FORM_CONFIG`    | `FORM.SCHEMA`                 | `ACCOUNT` (`<MODEL>`), `USER,1.0.0` (`<MODEL>,<VERSION>`)     |
| `SC_INQUIRY_CONFIG` | `INQUIRY.SCHEMA`              | `GET.BRANCH`, `GET.EMP.INFO`                                  |
| `SC_LOOKUP`         | `LOOKUP`                      | `TITLE.MR`, `TITLE.MRS`                                       |
| `SC_MENU`           | `MENU.ENTRY`                  | `1`, `2`                                                      |
| `SC_MENU_TREE`      | `MENU.MGT`                    | `ADMIN`                                                       |
| `SC_MODEL_CONFIG`   | `MODEL.SCHEMA`                | `ACCOUNT`, `FORM.SCHEMA`, … (one per model)                   |
| `SC_USER`           | `USER`                        | `ZZ028459`, `CK028459` (sign-on fixtures with RIDASHL rights) |
| `UM_USERS`          | `USERS`                       | `ZZ0284590`                                                   |
| `UM_USER_MGT`       | `USER.MGT`                    | `UM00001`                                                     |
| `UM_PASSWORD_RESET` | `PASSWORD.RESET`              | `PR00001`                                                     |

The form-layout model key is `FORM.SCHEMA` (`CbsControlTable.FORM_CONFIG`), stored in `SC_FORM_CONFIG`.

---

## 🔍 Resolution (`getVersionedTable`)

`getVersionedTable(name)` finds a table in this order:

1. A physical name in `CBS_PHYSICAL_TABLES` (`SC_FORM_CONFIG`).
2. A model in `SC_MODEL_CONFIG`, by key, by `TABLENAME`, or by `PREFIX_TABLENAME`. The first `.` may also be read as `_`. The model's `PREFIX` + `TABLENAME` names the physical table (`FORM.SCHEMA` → `SC_FORM_CONFIG`).
3. Otherwise `null`: no fuzzy guessing.

A `$` suffix on the name is ignored. `@mock/core` reads tables through `resolveTable()` in `mock/core/database-router.ts`, which wraps this.

---

## ⚙️ What a write does

`handleWrite()` in `mock/core/handlers/mutation-handlers.ts` keeps one live copy (`LIVE`) and at most one unauthorized copy (`INAU`) per record:

| Request                 | Written                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `PUT` + `N` / `U` / `M` | The whole record as the `INAU` copy in `INAU`, its `auditData` stamp (`currNumber` = live + 1); with `authLevel` 0, live (`""`) |
| `PUT` + `H`             | The whole draft as the `IHLD` copy in `INAU`                                                                                    |
| `PUT` + `A`             | The `INAU` copy moves to `LIVE` as `""` (live), with the authorizer                                                             |
| `DEL` + `D`             | The user's own held draft is dropped; with none, the live record moves to `DEL`                                                 |
| `REV` + `R`             | The `INAU` copy is dropped (a reject); without one, the live record moves to `DEL` stamped `REVE`                               |

So offline, as against the core, a saved change is only an unauthorized copy until a checker authorizes it: `GET` + `S` keeps showing the live copy, `GET` + `I` / `A` the pending one. `HIS` is never written: history screens show only the seeded history. Four-Eyes is checked by the proxy before a request reaches the mock.

---

## ➕ Adding a table

1. Create `mock/db/<PREFIX>_<TABLENAME>.ts` exporting `<PREFIX>_<TABLENAME>_TABLE: CbsVersionedTable<T>`. Copy `FT_FUNDS_TRANSFER.ts` as a template.
2. Export it from `index.ts` and add it to `CBS_PHYSICAL_TABLES`.
3. Add its model (below) with the same `PREFIX` and `TABLENAME`.
4. Run `pnpm verify:mock`.

## ➕ Adding a model or a form

`SC_MODEL_CONFIG/` and `SC_FORM_CONFIG/` hold one file per record, so two people adding screens don't edit the same file:

1. Create `<KEY>.ts` in the folder, named after the record key with `_` for `.` and `,` (`USER.MGT,NEWREQ` → `USER_MGT_NEWREQ.ts`), exporting one record of the same name. A model ends its `PROPERTIES` with `AUDIT_DATA_COLUMN` (`audit-data-column.ts`).
2. Import it in the folder's `index.ts` and add it to the list under its real key, in key order.
3. Run `pnpm verify:mock`.

---

## 📁 Other files

- `.rawResponse/rest/`: real core requests and replies, one pair per file, kept as reference samples of the current core.
- `types.ts`: `CbsVersionedTable`, `CbsTableVersion` and the stored audit types (`StoredAuditData`, `StoredConfig`).
- `index.ts`: `CBS_PHYSICAL_TABLES`, `getVersionedTable`.
