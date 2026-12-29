# 🔐 CBS Access Control & Capabilities (`@/lib/cbs-access`)

Layer L2: the pure rules that decide what a user may do with a record: their rights (one per record function, 1:1) and the **Four-Eyes** (maker-checker) principle. It has no React and no store, so the same code runs in the UI, in `/api/proxy` and in `scripts/verify`.

The React wrapper is `useCbsAccess()` in `src/hooks/use-cbs-access.ts`. It fills the user from `useSessionStore` and memoizes the result.

---

## 📦 Files

| File                | Exports                                                                                                                                                                                                                                                                  |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `record-actions.ts` | `RECORD_ACTIONS`: every button of a form (its state, right, open function, Four-Eyes). `CBS_RECORD_ACTION`, `recordActionRow(action)`, `recordActionRight(row, origin)` (Commit needs `N` for a new record, `U` otherwise).                                              |
| `record-guard.ts`   | `evaluateCbsAccess(context)`: the single evaluator. `isRecordMaker`, `FOUR_EYES_REASON`, `NO_MAKER_REASON`, `DRAFT_OWNER_REASON`. `resolveRecordStatus(stamp, origin)`: the status to show. `isRecordEditable(mode)`: fields are editable only in `EDIT`.                |
| `accessibility.ts`  | `verifyUserRecordAccess(user, requestType, recordFunction)`: the server-side rights gate. `verifyZeroAuthAccess(user, requestType, authLevel)`: a level-0 mutation also needs `A`. `isVerifyRequest`, `isAuthorizeRequest`, `isReverseRequest`, `hasAccessibilityRight`. |
| `types.ts`          | `CbsAccessContext` (input) and `CbsAccessResult` (output)                                                                                                                                                                                                                |

---

## 🏛️ Rights, 1:1

Each record function is its own right: `S` See, `I` Input (open to edit, the maker), `L` List, `ID` New ID, `Q` Query, `N` Insert only, `U` Update, `M` Upsert, `H` Hold, `V` Verify (a step before Authorize at level 2 or more), `A` Authorize (the checker), `D` Delete, `R` Reject (the core calls it reverse). A request needs exactly the right of the function it sends; there is no mapping and no fallback right.

## 🧭 The buttons: `RECORD_ACTIONS`

A form has three states (`CBS_SCREEN_MODES`): `IDLE` (no record), `VIEW` (read-only) and `EDIT`. A record opens with `GET` + `S` (VIEW), `I` (EDIT; the core locks the record), `A`, `D` or `R` (VIEW, the copy that action works on).

| State  | Button                            | Sends                                   | Needs right | Acts on (opened with: status)     | Four-Eyes |
| ------ | --------------------------------- | --------------------------------------- | ----------- | --------------------------------- | --------- |
| `IDLE` | Amend                             | `GET` + `I` → `EDIT`                    | `I`         |                                   |           |
| `IDLE` | Load                              | `GET` + `S` → `VIEW`                    | `S`         |                                   |           |
| `IDLE` | Manage                            | `GET` + `A` → `VIEW` (the pending copy) | `A`         |                                   |           |
| `IDLE` | Find                              | `GET` + `L`; the pick opens with `I`    | `L`         |                                   |           |
| `IDLE` | New ID                            | `GET` + `ID` → `EDIT`, a new record     | `ID`        |                                   |           |
| `EDIT` | Commit                            | `PUT` + `N` (new) or `U`, whole record  | `N` or `U`  | any                               |           |
| `EDIT` | Validate                          | nothing (local check)                   | —           | any                               |           |
| `EDIT` | Hold                              | `PUT` + `H`, the whole draft            | `H`         | any but `LIVE`                    |           |
| `VIEW` | Delete                            | `DEL` + `D` on `LIVE`                   | `D`         | `S` or `D`: `LIVE`                |           |
| both   | Discard draft (the Delete button) | `DEL` + `D` on `UNA`                    | `D`         | any but `R`: `IHLD`, by its maker |           |
| `VIEW` | Verify                            | `PUT` + `V`                             | `V`         | `A`: `INAU` or `VERF`             | ✓         |
| `VIEW` | Authorize                         | `PUT` + `A`                             | `A`         | `A`: `INAU` or `VERF`             | ✓         |
| `VIEW` | Reject                            | `REV` + `R`                             | `R`         | `A` or `R`: `INAU` or `VERF`      | ✓         |
| both   | Return                            | nothing (back to `IDLE`)                | —           | any                               |           |

`IDLE` shows its own buttons. While a record is open (`VIEW` or `EDIT`) **every `VIEW` and `EDIT` button shows** (`shownStates`), and each is enabled only where its row allows it. `evaluateCbsAccess()` checks, in this order:

1. **Right**: the button's record function (`Missing 'X' capability`).
2. **A loaded record**: with `recordOrigin` `null` (the read failed or hasn't answered) only Return works.
3. **Open record**: a row with cases (Delete, Verify, Authorize, Reject) needs a record opened with one of its functions, with one of its statuses. The status is `auditData.recordStatus` as the core sent it; a missing one is `LIVE` (`""`), as the core reads it, and a record never saved is `NEW`, so it can be held. On `VERF` (in verification) Verify, Authorize and Reject work, and whether Verify or Authorize comes next is the core's answer, because it depends on the record's level. `HNAU` (history restored) is in no case yet. A row's blocked statuses disable it (Hold on `LIVE`).
4. **State**: Commit, Validate and Hold need `EDIT`; Verify, Authorize and Reject need `VIEW`. Delete has a row for each: a live record in `VIEW`, one's own held draft in both. Edit is an `IDLE` button only: to edit a record shown in `VIEW`, return and open it with Edit (`I`).
5. **Four-Eyes**: Verify, Authorize and Reject are disabled for the record's maker (`FOUR_EYES_REASON`) and for a record that names no maker (`NO_MAKER_REASON`), as the proxy refuses both. A held draft is the opposite: only its maker discards it (`makerOnly`, `DRAFT_OWNER_REASON`).

**Three ways to remove something:**

- **Reject** drops a change that waits for approval. It works wherever Authorize does, and a live record stays as it is.
- **Delete** removes a live record. The core may ask for approval first, so the message says "Delete Sent".
- **Discard draft** is the Delete button on a held draft (`IHLD`). It sends the same `DEL` + `D` as a delete; the core picks the copy.

The core still answers whether the action is allowed on that record, and the screen shows its answer. `getDisableReason(action)` returns why the button is disabled, or `null` when it is enabled. `isReadOnly` is true unless the form is in `EDIT`.

`resolveRecordStatus(stamp, origin)` gives the status to **show** (badge, audit panel): `NEW` for a record never saved, otherwise the status the core sent, a missing one `LIVE` (`""`).

---

## 🛡️ What the server checks

`/api/proxy` calls `verifyUserRecordAccess(currUser, body.requestType, body.recordFunction)` before every dispatch, and gets **403** when:

- the request type and record function aren't a pair in `CBS_REQUEST_PAIRS` (`GET`: `S I A D R L ID Q`; `PUT`: `N U M H V A`; `DEL`: `D`; `REV`: `R`). Leaving `recordFunction` out, or sending an old request type, is never a pair. The wire schema refuses the same pairs with 400, but this check doesn't rely on it having run;
- the session user lacks the record function sent. Each function is its own right, 1:1: `GET` + `S` needs `S`, `GET` + `I` needs `I`, `PUT` + `U` needs `U`, `PUT` + `A` needs `A`, and so on. There is no mapping and no fallback right.

It then calls `verifyZeroAuthAccess(currUser, body.requestType, body.authLevel)`. A mutation sent at `authLevel: 0` (a zero-auth, trailing-comma screen) authorizes the record in the same step, so the user must also hold `A`, or the request gets **403**. The command gateway applies the same rule before a comma screen opens (`validateSecurityPermissions`), so the operator is told at once rather than at save.

**Four-Eyes on the server.** For every verify (`isVerifyRequest`: `PUT` + `V`), every authorize (`isAuthorizeRequest`: `PUT` + `A`) and every reject (`isReverseRequest`: `REV` + `R`), the proxy reads the pending copy first, once (`GET` + `A`, which `askCore` sends as a plain read; the live copy may have another maker), and refuses with `FOURZ22` (**403**) when `isRecordMaker(session user, auditData.inputter)`. It fails closed: a record it can't read is refused, and so is one that names no maker (`FOURZ22`). Whether the action is allowed on that copy is the core's answer. The check lives in `src/app/api/_lib/record-guards.ts` (`verifyFourEyes`) and uses this unit's `isRecordMaker` and `FOUR_EYES_REASON`, so the screen and the server can't drift apart. Who may discard a held draft is checked on the screen only (`DRAFT_OWNER_REASON`); on the server it is the core's to check.

---

## 🚀 Usage

In components, through the hook (the screen header's toolbar consumes it):

```tsx
import { useCbsAccess } from "@/hooks";
import { CBS_RECORD_ACTION } from "@/lib/cbs-access";

const access = useCbsAccess({ recordInputter, recordOrigin, recordStatus, openFunction, mode });

const enabled = access.can(CBS_RECORD_ACTION.AUTHORIZE);
const reason = access.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE); // why it is disabled, or null
```

Without React (route handlers, verification scripts):

```typescript
import { CBS_RECORD_ACTION, evaluateCbsAccess } from "@/lib/cbs-access";
import { CBS_VIEW_MODE, CbsRecordFunction, CbsRecordStatus } from "@/types";

const access = evaluateCbsAccess({
  userId: "CHECKER01",
  recordInputter: "MAKER01",
  openFunction: CbsRecordFunction.AUTHORIZE,
  recordStatus: CbsRecordStatus.INAU,
  mode: CBS_VIEW_MODE,
  grantedRights: Object.values(CbsRecordFunction),
});
// access.can(CBS_RECORD_ACTION.AUTHORIZE) === true, access.isFourEyesViolation === false
```

---

## ➕ Extending

**A new record function:**

1. Add it to `CbsRecordFunction` (`src/types/access.ts`).
2. Add it to its request type in `CBS_REQUEST_PAIRS` (`src/types/protocol.ts`); the wire schema and `verifyUserRecordAccess` read that table.
3. Add a factory method in `src/lib/cbs-client/payloads/base-model.ts` and its `data` schema in `CORE_DATA_SCHEMAS` (`src/lib/data-schemas/request-schema.ts`).
4. If a button sends it, add a row to `RECORD_ACTIONS`.

Its right exists by itself, 1:1: nothing else to map.

**A new button:** one row in `RECORD_ACTIONS`: the state that shows it, the right it needs, the function it opens the record with (if it opens one), the open records it acts on (`cases`: open functions and statuses), and whether Four-Eyes applies. Then its look in `LOOKS` (`src/components/cbs-screen/header/record-actions.tsx`) and what it runs in `recordActions` (`use-record-editor.ts`), which every record screen passes on whole, so no screen changes. To change a button's rule, edit its row.

---

## 🧪 Verification

```bash
pnpm verify:access
```
