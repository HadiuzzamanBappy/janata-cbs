---

name: cbs-form-and-record-lifecycle
description: Use this skill when building or refactoring dynamic config-driven forms, form fields, record state mutations, delta calculations, or form submit and commit flows.
---

# CBS Form & Record Lifecycle Runbook

Banking forms are never hand-coded. The core sends a **Model Config** (data schema) and a **Form Config** (layout); `compileFormSpec()` in `@/lib/cbs-form-spec` joins them, and `FormRenderer` in `@/components/cbs-form-engine` draws the result. If a form renders wrong, fix the compiler or the engine, never one screen. References: `src/lib/cbs-form-spec/README.md`, `src/components/cbs-form-engine/README.md`, `src/lib/cbs-record/README.md`.

---

## 1. Form state (no keystroke thrashing)

1. **One store**: `useCbsPersistence` (`@/components/cbs-screen`) holds the screen's `formData`. A keystroke re-renders the form, never the workbench.
2. **Tab writes are debounced**: it writes `formData` and `isDirty` to the workbench tab **debounced by 400 ms**, and at once on `hydrate` and `reset`.
3. Never write to the workbench store per keystroke, and never add a new Zustand store for form data.

`isDirty` comes from `evaluateDirty(baseline, formData)` in `@/lib/cbs-record`, so reverting an edit makes the form clean again.

## 2. Change pipeline

`FormRenderer` runs, for each change: the field's `TRANSFORM` → its `CASCADE` patch → its `ON_CHANGE` rule. It calls `onChange(key, value)` for every field it sets, then emits the full next values once through `onRecordChange`. Visibility and disabled rules (`VISIBLE_WHEN` / `DISABLED_WHEN`) are evaluated by `FieldGrid`. Every setting the FORM.CONFIG inspector offers must have an engine effect, and the reverse (see `src/features/system/form-config/README.md`). Add new behaviour to these rule types (`field-rules.ts`), not to a screen.

## 3. Opening and saving

```typescript
import { useRecordEditor } from "@/components/cbs-screen";

const editor = useRecordEditor({
  title,
  payloads: cbs.model(modelCode),
  persistence, // the screen's useCbsPersistence
  read, // GET + the open function: setRecordId(id), then hydrate(record)
  startNew, // the empty record of a new entry
  resetToIdle,
  validate, // Commit only; Hold parks the draft as it is
  toStored, // the record as the core stores it
});

editor.openRecord(id, CbsRecordFunction.INPUT); // one GET + I, then EDIT
editor.recordActions.commit(); // PUT + N (new) or U (loaded), the whole record; then IDLE, no re-read
editor.recordActions.hold(); // PUT + H, the whole draft; then re-read with I (EDIT goes on)
```

`OpsForm` (`use-form-actions.ts`) and every designer (`use-<x>.ts`) run on it: the first read of a reopened tab, opening, new entries, Validate, Commit, Hold, Verify, Authorize, Reject, Delete and each re-read are written there once, and `recordActions` goes to `CbsScreenScaffold` whole. A screen passes only what is its own, never another open or save path. `verify:hooks` runs the same steps on all five.

- Validate before saving with `validateValues(spec, values)` from `@/lib/cbs-form-spec`, and surface the errors in the validation checklist (`focusFormField` jumps to the field).
- After a successful action, `useRecordEditor` tells the other windows, runs the screen's `onSuccess` (refetch what depends on the record), then goes to IDLE after a Commit, with no re-read. After any other action it re-reads the record: with `A` after Verify, with `I` (EDIT goes on) after Hold, with `S` (VIEW) otherwise. The re-read becomes the new baseline.
- Record IDs come from the operator or from the core (`getNewId()`, `GET` + `ID`), never from a timestamp.

## 4. Lifecycle

`PUT` + `N` / `U` → `INAU` (pending) → `PUT` + `A` → `LIVE` (`""`); at level 2 or more, other users first verify it with `PUT` + `V` (`VERF`); `PUT` + `H` → `IHLD` (held); `REV` + `R` rejects a pending copy; `DEL` + `D` deletes the live record or discards one's own held draft (the core picks the copy). The status is the core's `auditData.recordStatus`, a missing one `LIVE`. Which actions are allowed when is decided by `@/lib/cbs-access` (see the access-control skill).

> [!WARNING]
> Offline (`DATA_SOURCE=static`), the mock keeps a save pending until it is authorized, but never writes history (`mock/db/README.md`). Hold, delete and reject work offline but not on the real core yet (`docs/devs/CORE_CONTRACT.md` §11).

## 5. Compatibility & UI

- `WorkbenchTab.formData` / `baseline` and staged drafts are persisted in the browser: a compatibility boundary (`.agents/rules/00-core-pillars.md` §1).
- Layout and density: the `cbs-compact-ui-and-layout` skill. Dates are ISO inside the system and come only from `@/lib/core-utils` (`date.ts`): a loaded record passes through `normalizeRecordDates()` once, and dates are shown with `formatDate()` / `formatDateTime()`.

## 6. Verification

```bash
pnpm verify:form-spec
pnpm verify:record
pnpm verify:screen
pnpm verify:hooks
```
