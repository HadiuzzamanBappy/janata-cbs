# 00: Core Pillars

The gates, invariants and architecture map are in `AGENTS.md`. This file holds the detail behind them. The system is built for bank operators in production but **is not launched yet**: no production data is stored, so write it as a fresh system, with no fallbacks or migrations for older stored data. From launch, breaking an open session, a stored draft or the core contract is an incident.

## 1. Compatibility boundaries

Zero legacy applies **inside the code**: no shims, deprecated aliases, fallback wrappers, dual params or obsolete types. Update every call site in the same change. Three things outlive a deploy and must stay compatible or ship a one-time migration. **Flag any change to them to the owner before merging.** Until launch, item 1 needs no migration (nothing is stored yet); items 2 and 3 are still flagged, since the core team and the operators depend on them:

1. **Persisted browser data**: shapes written through `cbsStorage` and the persisted stores (`WorkbenchTab.formData` / `baseline`, session state, staged popup drafts).
2. **Core wire contract**: the REST `{ context, data }` body, request types, control names, record field names.
3. **Operator-facing addresses**: command strings and aliases (`MD`, `ACCOUNT I 1001`), menu commands, `/screen/...` URLs.

## 2. Domain rules

- **Four-Eyes**: the record's inputter never verifies, authorizes or rejects it. Enforced in the UI (`evaluateCbsAccess`) and again in `/api/proxy` (`verifyFourEyes` loads the pending copy before every verify, authorize and reject, and fails closed). Never weaken either check.
- **Mutation Idempotency**: every state-changing mutation must use `useIdempotentSend().sendMutation()` with a UUIDv4 key to eliminate double-posting and double-debit risks.
- **Append-only schema**: a committed Model Config property is never deleted; only properties added in the current draft may be removed (`removeDraftField`).
- **RIDASHL**: every action button's state comes from `useCbsAccess()` / `resolveCbsActionBar()`.
- **1:1 data**: in-memory state matches the wire shape (`PROP: [...]` stays a recursive tree, with no flattening).
- **Tab Blast Radius**: every tab is wrapped in an isolated error boundary; a crash in one dynamic screen spec must never bring down sibling tabs or the workbench shell.
- **Cross-window messages** use `CBS_SCREEN_MESSAGE` names and are validated on receipt. An opener window never purges a staged draft until the detached window confirms receipt or re-docks.
- **Storage keys** are declared in `clientConfig.storage` (cookie names in `clientConfig.storage.cookies`) and accessed only through `cbsStorage`.
- **Thin CRUD client**: the core owns record locking, pending copies and stale or redundant data. The frontend sends CRUD requests and picks the buttons; don't build handling for those cases here.
- **Auth level fields**: `AUTHLEVEL` (a model's, 0 to 5) and `authNumber` (a form's, 1 to 5, or empty for the model's) are stored by the core and always kept. Never propose removing them. A write carries `authLevel` 0 from a trailing-comma screen, the form's `authNumber` from a form, and none otherwise, so the core uses the model's. The proxy reads the form's level itself (`resolveAuthLevel`); the browser only ever sends 0. The core applies the lower of the level sent and the model's.
- **Contract fields**: never remove a core contract field on your own. Propose it with the reason, using the frontend's field names, and wait for the owner's yes.

## 3. Form state

- **Keystroke Decoupling**: Keystrokes never re-render the workbench. Form values live in one place: `useCbsPersistence` holds `formData` for the screen, so a keystroke re-renders the form only, and it writes `formData` and `isDirty` to the tab debounced by 400 ms.
- **Immutable State**: Never mutate record state or nested objects in-place. All updates must be immutable to preserve Zustand selector memoization and the unsaved-changes check (`evaluateDirty`).
- **Hydration Safety**: Browser storage (`cbsStorage`) and window APIs are accessed only after mount (client-only), ensuring zero Next.js SSR hydration mismatches. Infrastructure modules (`@/lib/infra-core`, `ioredis`) remain sealed behind `"server-only"`.

## 4. Naming & UI

- Files and folders `kebab-case`; components and types `PascalCase` (types `readonly`); constants and enums `UPPER_SNAKE_CASE`; config singletons `camelCase`; hooks `use*`.
- No filler text: clear labels, tooltips or the validation drawer for help, keyboard-first (F-keys, command gateway), no layout shift. Details: the `cbs-compact-ui-and-layout` skill.

## 5. Refactoring checklist (any file you touch)

The rules are in `AGENTS.md` §1 (DRY, zero legacy, dead code, magic strings, IDs, size budget). This adds the detail:

1. **No duplicate logic**: never compute `isReadOnly` or maker ≠ checker inline (`@/lib/cbs-access`), never diff records by hand (`evaluateDirty` / `computeDelta`), never add raw `keydown` listeners (`useCbsHotkeys` / `useHotkeys`).
2. **Zero legacy stops at §1**: the compatibility boundaries above are the only exception. There, from launch, old shapes stay readable or get a one-time migration.
3. **Magic strings** include sets of modes: build them from `@/types` enums, not inline arrays.
4. **IDs**: if new ID allocation (`GET` + `ID`) fails with no candidate, return `""`. UI-only keys use `generateClientToken()` and are never sent as record IDs.
