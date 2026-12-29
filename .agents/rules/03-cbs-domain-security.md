# 03: Domain & Security

## 1. Server boundary

Which modules are `server-only`, and the rule to validate everything from outside with `data-schemas` + `.safeParse()`, are in `AGENTS.md` §3 (invariant 2). This adds:

- **Client code reaches the backend only through**:
  1. the API proxy (`/api/proxy` via `src/lib/cbs-client`);
  2. the auth routes (`/api/login`, `/api/logout`, `/api/session`, `/api/change-password`) via `cbsAuth`;
  3. Server Actions. **A Server Action is a public POST endpoint:** validate every argument, and check the session before returning anything non-public.
- **No client-supplied paths**: never join a client-supplied string (route slug, action argument) into a filesystem path without checking it against an allowlist first.
- **Zero Client Trust on Identity**: The proxy takes `userId` and `branchCode` from the session, never from the browser. The only `authLevel` the browser may send is 0 (a trailing-comma screen).
- **First-Sign-on Quarantine (`initLogin`)**: Users flagged with `initLogin: true` are blocked from `/api/proxy` (HTTP 403) and restricted exclusively to `/change-password`.

## 2. Entitlements (`RIDASHL`)

Each record function is its own right, 1:1 (`CbsRecordFunction`):

- **`S`** See, **`I`** Input (open to edit, locked; the maker), **`L`** List, **`ID`** New ID, **`Q`** Query
- **`N`** Insert only, **`U`** Update, **`M`** Upsert, **`H`** Hold
- **`V`** Verify (a step before Authorize at level 2 or more), **`A`** Authorize (the checker), **`D`** Delete (a live record, or one's own held draft), **`R`** Reject (a pending record; the core calls it reverse)

A request needs exactly the right of the function it sends; there is no mapping. Buttons are rows of `RECORD_ACTIONS` (state, right, the open records it acts on, blocked statuses, Four-Eyes), checked through `useCbsAccess()` / `evaluateCbsAccess()`. While a record is open every `VIEW` and `EDIT` button shows, disabled where its row doesn't allow it. Verify and Authorize need a record opened with `A` (`INAU` or `VERF`), Reject works wherever Authorize does (or on one opened with `R`), Delete needs a `LIVE` one opened with `S` or `D`, or the maker's own held draft (`IHLD`), and Hold is off on `LIVE`. The status is the core's `auditData.recordStatus`; a missing one is `LIVE`, as the core reads it. The core still answers whether the action is allowed.

## 3. Four-Eyes (maker ≠ checker)

- The record's inputter (maker) never verifies, authorizes or rejects it.
- In the UI, `evaluateCbsAccess()` compares the user ID with the record's **inputter** (`isRecordMaker`, trimmed, case-insensitive) and disables Verify, Authorize and Reject for the maker, and for a record that names no maker. A disabled toolbar button has no tooltip; `getDisableReason` still gives the reason (`FOUR_EYES_REASON` / `NO_MAKER_REASON`).
- **On the server**, `/api/proxy` reads the pending copy before every verify, authorize and reject (`GET` + `A`, which `askCore` sends as a plain read) and refuses the maker and a record that names no maker with `FOURZ22` (HTTP 403), and a record it can't read with the read's own code (`FOURZ13` when missing) (`verifyFourEyes` in `src/app/api/_lib/record-guards.ts`). Never weaken either check.
- **A held draft is the opposite**: only its maker discards it (`DEL` + `D`). The button is disabled for anyone else (`DRAFT_OWNER_REASON`). The proxy doesn't check it: a delete names no copy, so only the core knows whether it discards a draft.

## 4. Command gateway & Window Security

Navigation rules are in `AGENTS.md` §3 and the `cbs-command-and-navigation` skill. Security-relevant points:

- Commands go through `validateSecurityPermissions()`: a signed-in user is required, `commandLine === false` blocks typed commands, and a function code requires that RIDASHL right.
- **Strict Origin Verification**: Every cross-window event handler (`BroadcastChannel` or `window.addEventListener("message")`) must verify `e.origin === window.location.origin` before processing.
- Cross-window messages (dock, record mutation, session events) are untrusted input. Validate them with a schema before acting on them (`dockTabPayloadSchema`).
- **URL Parameter Privacy**: Never place financial balances, form drafts, or customer PII in URL query strings. Staged drafts travel strictly via `sessionStorage` (`cbsStorage`), keyed by unpredictable `tabId`.
- On sign-on by a **different** operator, the workbench closes all tabs and purges staged drafts. Never remove that purge: it keeps one user's data from showing for another.

## 5. Banking-Grade Privacy & Logging

- **Zero Raw `console.*`**: All client and server logging must route through `@/lib/core-logger` (`logger.*`). Raw console logging is strictly prohibited in production code.
- **Automatic PII Redaction**: Customer account numbers, national IDs, passwords, PAN/card numbers, and JWT session tokens must be automatically masked before emission.
