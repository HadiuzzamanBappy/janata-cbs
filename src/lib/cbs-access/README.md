# 🔐 CBS Access Control & Capabilities (`@/lib/cbs-access`)

Layer L2: the pure rules that decide what a user may do with a record, from their **RIDASHL** rights, the record's status, the screen mode and the **Four-Eyes** (maker-checker) principle. It has no React and no store, so the same code runs in the UI, in `/api/proxy` and in `scripts/verify`.

The React wrapper is `useCbsAccess()` in `src/hooks/use-cbs-access.ts`. It fills the user from `useSessionStore` and memoizes the result.

---

## 📦 Files

| File               | Exports                                                                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `record-guard.ts`  | `evaluateCbsAccess(context)`: the single evaluator. `resolveRecordStatus(audit, mode)`: the effective status it reads. `isRecordEditable(mode)`: a designer field is editable only in Input (`I`) mode.                        |
| `accessibility.ts` | `verifyUserRecordAccess(user, requestType, recordFunction)`: the server-side rights gate. `verifyZeroAuthAccess(user, requestType, authLevel)`: a level-0 mutation also needs `A`. `hasAccessibilityRight(granted, required)`. |
| `types.ts`         | `CbsAccessContext` (input) and `CbsAccessResult` (output)                                                                                                                                                                      |

---

## 🏛️ Rules evaluated by `evaluateCbsAccess()`

| Capability     | Needs right | And the record must be                                                                | Never in `IDLE` |
| -------------- | ----------- | ------------------------------------------------------------------------------------- | --------------- |
| `canSee`       | `S`         | —                                                                                     |                 |
| `canInput`     | `I`         | —                                                                                     |                 |
| `canDelete`    | `D`         | `D` mode on `UA` or `AU`, or Authorize mode on the maker's own `UA` (withdraw)        | ✓               |
| `canHold`      | `H`         | anything except `AU`                                                                  | ✓               |
| `canAuthorize` | `A`         | `UA`, **and** the user is not the record's inputter                                   | ✓               |
| `canReverse`   | `R`         | `AU`, or `UA` in Authorize mode (the checker rejects the request with the same `REV`) | ✓               |
| `canList`      | `L`         | —                                                                                     |                 |

Flags:

- **`isFourEyesViolation`**: the user ID equals the record's inputter (compared trimmed and case-insensitive). It forces `canAuthorize = false`.
- **`isReadOnly`**: the form is locked in modes `S`, `H`, `A`, `D` and `R`, and whenever the user lacks `I`.
- **`isViewOnly`**: modes `S` and `A` only. The action bar disables Commit, Validate and Hold there.

`getDisableReason(fn)` returns the sentence to show when an action is disabled, or `null` if it's enabled. For Four-Eyes it returns:

> _"Four-Eyes Compliance: The Maker/Inputter cannot authorize or reverse their own transaction."_

### The record's status: `resolveRecordStatus(audit, mode?)`

The core mostly sends `recStatus: ""`, so the status these rules read is worked out once, by `resolveRecordStatus`, and the screen scaffold, the audit panel and every Authorize/Reverse choice use it. First match wins:

| The audit                                 | Status                                    |
| ----------------------------------------- | ----------------------------------------- |
| has a `recStatus`                         | that status                               |
| is missing or empty, in Input (`I`) mode  | `NEW` (an entry never saved)              |
| has an empty status, in Authorize (`A`)   | `UA` (the core answered the pending read) |
| has an empty status and a `recAuthorizer` | `AU`                                      |
| anything else                             | `""` (unknown: the strictest rules apply) |

Inquiry result rows are live data, so their row actions resolve without a mode. The proxy and the core remain the authority: a wrong action is refused there whatever the screen shows.

---

## 🛡️ What the server checks

`/api/proxy` calls `verifyUserRecordAccess(currUser, body.requestType, body.recordFunction)` before every dispatch, and gets **403** when:

- the request type and record function aren't a pair in `CBS_REQUEST_PAIRS` (`GET`: `S I A D R L ID Q`; `PUT`: `N U M H A`; `DEL`: `D`; `REV`: `R`). Leaving `recordFunction` out, or sending an old request type, is never a pair. The wire schema refuses the same pairs with 400, but this check doesn't rely on it having run;
- the session user lacks the record function sent. Each function is its own right, 1:1: `GET` + `S` needs `S`, `GET` + `I` needs `I`, `PUT` + `U` needs `U`, `PUT` + `A` needs `A`, and so on. There is no mapping and no fallback right.

It then calls `verifyZeroAuthAccess(currUser, body.requestType, body.authLevel)`. A mutation sent at `authLevel: 0` (a zero-auth, trailing-comma screen) authorizes the record in the same step, so the user must also hold `A`, or the request gets **403**. The command gateway applies the same rule before a comma screen opens (`validateSecurityPermissions`), so the operator is told at once rather than at save.

**Four-Eyes on the server.** For every authorize (`isAuthorizeRequest`: `PUT` + `A`) and every reverse (`isReverseRequest`: `REV` + `R`; a reject of a pending record or a reversal of a live one), the proxy reads the record first, once, with the action's own function (`GET` + `A` before an authorize, `GET` + `R` before a reverse; the core returns the copy the action works on) and refuses with **403** when `isRecordMaker(session user, recInputter)`. It fails closed: a record it can't read is refused, and one that names no maker gets **409**. Whether the action is allowed on that copy is the core's answer. The check lives in `src/app/api/_lib/record-guards.ts` (`verifyFourEyes`) and uses this unit's `isRecordMaker` and `FOUR_EYES_REASON`, so the screen and the server can't drift apart.

> [!IMPORTANT]
> Record-status rules (Delete in `D` mode on `UA` or `AU` (or by the maker on their own `UA` in Authorize mode), Reverse on `AU` or, as a reject, on `UA` in Authorize mode) are still enforced only in the UI by `evaluateCbsAccess()`. On the server they depend on the Java core.

---

## 🚀 Usage

In components, through the hook (this is what `src/lib/cbs-screen/action-bar.ts` and the screen header consume):

```tsx
import { useCbsAccess } from "@/hooks";
import { CbsRecordFunction } from "@/types";

const access = useCbsAccess({ recordStatus, recordInputter, mode });

// ActionBtn (src/components/cbs-screen/header/action-btn.tsx) shows `reason` in a Tooltip when disabled
<ActionBtn
  enabled={access.canAuthorize}
  reason={access.getDisableReason(CbsRecordFunction.AUTHORIZE) ?? undefined}
  defaultTooltip="Authorize Record (✓✓)"
  onClick={onAuthorize}
>
  <CheckCheck className="size-3.5" />
</ActionBtn>;
```

Without React (route handlers, verification scripts):

```typescript
import { evaluateCbsAccess } from "@/lib/cbs-access";
import { CbsRecordFunction, CbsRecordStatus } from "@/types";

const access = evaluateCbsAccess({
  userId: "CHECKER01",
  recordInputter: "MAKER01",
  recordStatus: CbsRecordStatus.UA,
  mode: CbsRecordFunction.AUTHORIZE,
  grantedRights: Object.values(CbsRecordFunction),
});
// access.canAuthorize === true, access.isFourEyesViolation === false
```

---

## 🧪 Verification

```bash
pnpm verify:access
```
