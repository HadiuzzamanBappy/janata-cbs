---

name: cbs-access-control
description: Use this skill when implementing or modifying screens, action bars, buttons, or workflows that require banking entitlements (RIDASHL), Four-Eyes (Maker-Checker) authorization checks, or clearance level restrictions.
---

# CBS Access Control & Four-Eyes Runbook

Every decision about what a user may do with a record comes from **one** evaluator: `evaluateCbsAccess()` in `@/lib/cbs-access`. Components read it through `useCbsAccess()` in `@/hooks`. Full rule table: `src/lib/cbs-access/README.md`. If a doc and `record-guard.ts` ever disagree, the code wins and the doc is fixed.

---

## 1. RIDASHL

| Code | Label (`CBS_FUNCTION_DEFINITIONS` in `@/types`) | Button enabled on (opened with: status)                                        |
| :--: | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| `R`  | Reject                                          | `A` or `R`: `INAU` or `VERF`, **and** the user isn't its inputter              |
| `I`  | Input                                           | opens the record to edit (Amend); the form is read-only without it             |
| `D`  | Delete                                          | `S` or `D`: `LIVE`; a held draft (`IHLD`): only by its inputter, to discard it |
| `V`  | Verify                                          | `A`: `INAU` or `VERF`, **and** the user isn't its inputter                     |
| `A`  | Authorize                                       | `A`: `INAU` or `VERF`, **and** the user isn't its inputter                     |
| `S`  | See / View                                      | always                                                                         |
| `H`  | Hold                                            | any status but `LIVE`                                                          |
| `L`  | List                                            | always                                                                         |

The status is the core's `auditData.recordStatus`: `""` (`LIVE`), `INAU`, `IHLD`, `REVE`, `VERF` or `HNAU`, and a missing one is `LIVE`, as the core reads it. `NEW` and `DEL` are screen-only. Delete stays disabled on every pending status but the maker's own `IHLD`, and `HNAU` is in no rule yet.

`D`, `H`, `V`, `A` and `R` are never available in `IDLE` mode. The user's rights are `user.accessibility` (an array of codes) from the session.

---

## 2. Using it in a component

```tsx
import { useCbsAccess } from "@/hooks";
import { CBS_RECORD_ACTION } from "@/lib/cbs-access";
import { readAuditStamp } from "@/lib/data-parsers";

const stamp = readAuditStamp(record?.auditData); // the one stamp in the core's list
const access = useCbsAccess({
  recordStatus: stamp?.recordStatus, // CbsRecordStatus.INAU, LIVE (""), …
  recordInputter: stamp?.inputter,
  openFunction, // the function the record was read with
  mode, // CbsScreenMode
});

<ActionBtn
  enabled={access.can(CBS_RECORD_ACTION.AUTHORIZE)}
  defaultTooltip="Authorize Record (✓✓)"
  onClick={onAuthorize}
>
  <CheckCheck className="size-3.5" />
</ActionBtn>;
```

- On a normal screen you don't call the hook yourself: `CbsScreenScaffold` evaluates access from its `auditContext` prop (the record's audit stamp: `recordStatus`, `inputter`) and the current `mode`. Pass `readAuditStamp(record.auditData)` as `auditContext`.
- The user comes from the session store automatically; pass `user` only in tests or server code.
- Screen header buttons get their state from `resolveCbsActionBar()` in `@/lib/cbs-screen`, which already consumes `access`. Use it instead of re-deriving button states.
- Use `access.isReadOnly` to lock the form and `access.can(...)` for each button. Never recompute either inline.

---

## 3. Four-Eyes (Maker-Checker)

> **The record's inputter can NEVER verify, authorize or reject that same record.**

- `isRecordMaker(userId, recordInputter)` compares the two trimmed and case-insensitive, and a match disables Verify, Authorize and Reject.
- Keep the Authorize button **visible but disabled**, with no tooltip. `getDisableReason(CBS_RECORD_ACTION.AUTHORIZE)` returns `FOUR_EYES_REASON`: _"The maker can't verify, authorize or reject their own record."_ A user without the `A` right sees it disabled too.
- **Enforced in the UI and on the server.** Before every verify (`PUT` + `V`), authorize (`PUT` + `A`) and reject (`REV` + `R`), `/api/proxy` reads the pending copy and `verifyFourEyes` refuses with `FOURZ22` (HTTP 403) when the session user is its maker. It fails closed: a record it can't read is refused with the read's code (`FOURZ13` missing, an outage `FIVEZ3`), and one that names no maker with `FOURZ22`. Never remove or weaken either check.

---

## 4. Rules

- Never compare user and inputter, or compute read-only state, outside `@/lib/cbs-access`.
- Never use raw codes (`"A"`, `"INAU"`): use `CbsRecordFunction` and `CbsRecordStatus` from `@/types`.
- A new right or status rule belongs in `RECORD_ACTIONS` (`record-actions.ts`), with a case in `scripts/verify/verify-cbs-access.ts`.

---

## 5. Verification

```bash
pnpm verify:access
```
