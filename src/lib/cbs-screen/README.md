# 🖥️ CBS Screen Architecture & Core Capabilities (`@/lib/cbs-screen`)

The core presentation scaffolding, persistence coordination, and UI capability library for the **Janata Core Banking Workbench**.

It translates raw banking entitlements (`cbs-access`) into **reactive action bar button states**, provides **Zod error-to-tab navigation**, enables **DOM auto-focusing on form validation errors**, and coordinates **cross-window popup and workbench synchronization** via the centralized Workbench Bus.

---

## 📦 Directory Structure & Responsibilities

```text
src/lib/cbs-screen/
├── action-bar.ts       # Action bar capability resolver & dynamic disable reason resolution
├── more-actions.ts     # Standard preset and extensible More Actions resolvers
├── persistence.ts      # Pure initial record/mode/form data resolution with Zod validation
├── types.ts            # Layout models, tabs, audit raw contracts, and scaffold props
├── validation.ts       # Zod error-to-tab mapper & crash-proof CSS selector DOM auto-scrolling
├── workbench-bus.ts    # BroadcastChannel cross-window bus, dock events & session draft cache
└── index.ts            # Canonical barrel export
```

---

## 🔑 Core Modules & Contracts

### 1. Action Bar Capabilities (`action-bar.ts` & `more-actions.ts`)

- **`resolveCbsActionBar`**: Pure resolver (callers pass `access` from `useCbsAccess()`) that returns the toolbar buttons of a form state, in `RECORD_ACTIONS` order (`@/lib/cbs-access`), each `{ action, enabled, reason }`. `IDLE` shows its own buttons; an open record (`VIEW` or `EDIT`) shows every `VIEW` and `EDIT` button once. A button is enabled when the screen handles it, nothing is being sent, `IDLE` has a record ID, and `access.getDisableReason` allows it (right, open function and status, state, Four-Eyes).
- **`getDefaultMoreActions` / `resolveMoreActions`**: the "More operations" menu (Copy, Paste, Search from live / unauth / history, Show history record), extended per screen through `moreActions`.
- A form has three states (`CBS_SCREEN_MODES`): `IDLE` (no record), `VIEW` (read-only) and `EDIT`. A record opens with `GET` + `S` (VIEW), `I` (EDIT, locked by the core), `A`, `D` or `R` (VIEW). The header shows the open function and the record's status in two badges, as the core names them (`A` and `INAU`; the blank status is `LIVE`), never the state. The scaffold passes the open function and the record's status to `useCbsAccess`, so Verify, Authorize, Reject and Delete enable only on the record they act on (`src/lib/cbs-access/README.md`); the core still answers.

### 2. Pure Persistence Helpers (`persistence.ts`)

- **`resolveInitialRecordId(options)`**: Resolves record ID with precedence: URL query param $\rightarrow$ tab store $\rightarrow$ caller prop fallback.
- **`resolveInitialScreenMode(options)`**: Resolves the form state (`IDLE`, `VIEW` or `EDIT`) from the URL and tab state against `CBS_SCREEN_MODES`; a record ID with no state opens in `VIEW`.
- **`resolveInitialFormData(options)`**: Retrieves working session draft or applies caller baseline, safely validated against optional Zod schemas.
- **`resolveInitialBaseline(...)`**: The baseline the dirty check starts from: the tab's saved one, or without it (a popup receives only the draft) the empty record for a new entry and the draft for a loaded record until it is read.

### 3. Workbench Bus & Cross-Window Coordination (`workbench-bus.ts`)

- **`broadcastRecordMutation(control, recordId)`**: Broadcasts mutation events across tabs and detached popup windows whenever a record is created, amended, authorized, or deleted.
- **`useRecordMutationSubscriber(callback, controlFilter?)`**: Stabilized hook (powered by `useRef`) that subscribes to mutation broadcasts, triggering background refetches when related records update in another tab.
- **`setWorkbenchDraft` / `getWorkbenchDraft` / `clearWorkbenchDraft`**: Popup draft hand-off for 150+ to 1,000+ field forms. Pop Out stages the draft with `setWorkbenchDraft(popupTabId)` before `window.open` copies session storage into the popup. The popup reads it with `getWorkbenchDraft` when it creates its tab (the persisted tab then carries it across reloads; the staged copy stays as a fallback), and the main shell calls `clearWorkbenchDraft` when the popup docks (draft and inquiry criteria). Pop Out also passes the record's origin in the popup URL (`origin`), so a new record that was never saved keeps its draft in the popup instead of being read from the core, which has nothing.
- **`broadcastDockTab` / `CBS_SCREEN_EVENT` / `CBS_SCREEN_MESSAGE`**: Cross-window docking bridge between the main shell and detached browser windows via `BroadcastChannel`. The shell validates every dock payload with `dockTabPayloadSchema` (`@/lib/data-schemas`) before adding the tab, and ignores malformed messages.
- **`makePopupTabId(screenId)`**: Canonical popup tab identifier ensuring deterministic hydration between opener and window.
- **`getWorkbenchBus()`**: the shared `BroadcastChannel` (or `null` when the browser has none). **`clearAllWorkbenchDrafts()`** purges every staged draft when a different operator signs on.
- **`getTabInstanceId()`** / **`clearClientSession()`**: this browser tab's instance ID for the one-active-tab rule, and the sign-out cleanup of the idle timestamp and tab ownership claim.

### 4. Validation & Focus Utilities (`validation.ts`)

- **`mapZodIssuesToTabs`**: Maps raw `z.ZodIssue[]` into tab-addressed `CbsScreenValidationError<TTab>[]` for high-density multi-tab forms.
- **`fieldErrorMap(errors)`** and **`tabFieldErrors(errors, tab)`**: errors (all, or one tab's) as the `fieldKey → message` map a `FormRenderer` takes (the first error per field). The designers' General and Routines tabs use it. The warning toast that goes with a failed validation is `toastValidationIssues(count)` in `@/components/cbs-screen`.
- **`focusFormField(fieldKey?, nodeId?)`**: Smoothly scrolls and auto-focuses the offending input element when an operator clicks an error in the validation checklist drawer. Uses `escapeCss` and selector try-catch guards to handle dotted/bracketed paths without throwing DOM exceptions.

### 5. Scaffold Models (`types.ts`)

- Defines contracts for `CbsScreenScaffoldProps`, `CbsScreenTab`, `CbsScreenValidationError`, `RecordLookupItem`, and `MoreActionItem`.
- **Single Source of Truth**: Does not re-export `CbsScreenMode` or `CbsRecordFunction` — all consumers import them directly from `@/types`.

---

## 🏛️ Screen Lifecycle & Event Coordination

```
┌────────────────────────────────────────────────────────┐
│                   CBS Screen Scaffolding               │
│                  (<CbsScreenScaffold />)               │
└───────────────────────────┬────────────────────────────┘
                            │
         ┌──────────────────┴──────────────────┐
         ▼                                     ▼
┌─────────────────────────────┐   ┌─────────────────────────────┐
│     useCbsPersistence       │   │     resolveCbsActionBar     │
│  • Pure baseline tracking   │   │  • RECORD_ACTIONS per state │
│  • Debounced tab store sync │   │  • IDLE, VIEW, EDIT         │
│  • hydrate() on each read   │   │  • Rights + Four-Eyes       │
└──────────────┬──────────────┘   └──────────────┬──────────────┘
               │                                 │
               ▼                                 ▼
┌─────────────────────────────┐   ┌─────────────────────────────┐
│      useGuardedAction       │   │        useCbsHotkeys        │
│  • Return, New, Search      │   │  • Esc, F2, F5–F8, F10      │
│  • Guarded when isDirty     │   │  • Minimal 1:1 screen keys  │
└──────────────┬──────────────┘   └─────────────────────────────┘
               │
               ▼
┌────────────────────────────────────────────────────────┐
│             Workbench Bus (workbench-bus.ts)           │
│                                                        │
│  broadcastRecordMutation("ACCOUNT", "ACC001")          │
│     ├── Notifies open tabs via BroadcastChannel        │
│     └── Triggers useRecordMutationSubscriber refetch   │
└────────────────────────────────────────────────────────┘
```

---

## 🚀 Usage Examples

### 1. Cross-Tab Record Mutation Synchronization

Broadcast when saving in one tab, and automatically update other open tabs or inquiry screens:

```typescript
import { broadcastRecordMutation, useRecordMutationSubscriber } from "@/lib/cbs-screen";

// After a successful save (`useRecordEditor` does this for every record screen):
async function onSaveSuccess(control: string, recordId: string) {
  // Broadcasts to all other tabs and detached popups
  broadcastRecordMutation(control, recordId);
}

// In another tab or inquiry screen:
export function AccountInquiryScreen() {
  useRecordMutationSubscriber(() => {
    refetchInquiryGrid();
  }, "ACCOUNT"); // Optional control filter
}
```

---

### 2. Auto-Focusing Validation Errors in Multi-Tab Forms

```typescript
import { focusFormField, type CbsScreenValidationError } from "@/lib/cbs-screen";

function handleErrorClick(error: CbsScreenValidationError) {
  // 1. Switch active tab if needed
  setActiveTab(error.tab);

  // 2. Auto-scroll and focus target input element safely
  focusFormField(error.fieldKey, error.nodeId);
}
```

---

### 3. Screen Scaffolding & Persistence

```tsx
import { CbsScreenScaffold, useCbsPersistence } from "@/components/cbs-screen";
import type { CbsScreenProps } from "@/lib/cbs-screen";

export function ModelConfigScreen({ command, tabId }: CbsScreenProps) {
  const { formData, setFormData, isDirty, hydrate } = useCbsPersistence({
    tabId,
    initialData: defaultModel,
  });

  return (
    <CbsScreenScaffold title="Model Configuration" commandCode={command} isDirty={isDirty}>
      {/* Tab and form content */}
    </CbsScreenScaffold>
  );
}
```

---

## 🔒 Architectural State: Scalable or Sealed?

- **Action Engine (`action-bar.ts`): SEALED**  
  The buttons of each state (`IDLE`, `VIEW`, `EDIT`) come from `RECORD_ACTIONS`; a new button is one row there.
- **Persistence Resolution (`persistence.ts`): SEALED**  
  Precedence rules for URL, tab store, and session drafts are canonical.
- **Validation & Focus (`validation.ts`): SEALED**  
  CSS escaping and selector hierarchy (`[data-field]`, `[name]`, `#id`, `[id$="..."]`, `[data-node-id]`) are crash-proof.
- **Workbench Bus (`workbench-bus.ts`): SEALED**  
  Cross-window event contracts, BroadcastChannel, and draft storage are standard across all tabs and popups.
- **Scaffold Models (`types.ts`): SCALABLE**  
  If a screen requires custom tabs or supplementary action bar items, use `moreActions` or extend `CbsScreenScaffoldProps`.

---

## ➕ Extending

**A new kind of screen** declares its own states, as forms (`IDLE` / `VIEW` / `EDIT`) and inquiries (`SELECTION` / `RESULTS`) do. It never borrows record function letters as states.

**A new screen that edits records** runs on `useRecordEditor` (`@/components/cbs-screen`): opening is one read, then `resolveLoadedState` from `@/lib/cbs-record` decides the origin and state; Commit (`PUT` + `N` / `U`) is followed by IDLE; Hold, Verify, Authorize, Reject and Delete each by the re-read. The screen passes the editor's `recordActions` to the scaffold whole. It never writes its own open, insert-or-update choice or re-read.

---

## 🧪 Verification

```bash
pnpm verify:screen
pnpm verify:hooks   # useRecordEditor and the other screen hooks
```
