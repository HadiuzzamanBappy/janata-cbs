# ⚡ Janata CBS Form Engine (`@/components/cbs-form-engine`)

Layer L4: renders any form from a compiled `FormConfigRecord` (produced by [`@/lib/cbs-form-spec`](../../lib/cbs-form-spec/README.md)). No banking screen has hand-written field JSX: `OpsForm`, the Model Config and Form Config previews and the designers all render through this engine.

---

## 🏛️ Render tree

```text
FormRenderer                groups sections into blocks; applies TRANSFORM, CASCADE and ON_CHANGE on every change
 ├─ CardContainer           a section as a card (collapsible)
 └─ TabGroupContainer       tab sections sharing a groupId as one tab bar
     └─ FieldGrid           1 to 4 column grid; evaluates VISIBLE_WHEN, DISABLED_WHEN, DISABLED and FIXEDVALUE
         └─ UnifiedFieldFactory   scalar → FieldRow + WidgetRenderer; PROP object or repeating set → ObjectField
AuditContainer              audit trailer: every field of the core's stamp, verifiers included
```

---

## ⚡ Why typing stays fast

1. **The workbench is not touched per keystroke.** A keystroke stays in the form's local state; `useCbsPersistence` writes to the tab debounced by 400 ms. That write re-renders no screen: `useCbsPersistence` reads its tab once, at mount, instead of subscribing to the workbench store, and `ScreenLoader` is memoized, so saving one tab never re-renders the screens of the others.
2. **Only the changed field re-renders.** `handleFieldChange` keeps one identity for the form's life (it reads the latest values through a ref), and the scalar field factory is memoized on props that carry only its own value. A keystroke still re-renders the screen around the form (`OpsForm` owns the values, so its header, action bar and audit trailer re-render) and the containers and grids, but only the changed field's widget; an object group (`ObjectField`) still re-renders, since it reads the whole record. A field prop that carries the whole record (`allValues`, `errors`) or a new function each render defeats this.
3. **One change pipeline.** `FormRenderer.handleFieldChange()` applies the field's `TRANSFORM` (`trim` waits for blur), then its `CASCADE` patch, then its `ON_CHANGE` rule, calling `onChange(key, value)` for each field it sets. It then emits the complete next values once, through `onRecordChange`.
4. **The screen owns the record.** The caller keeps the record (for `OpsForm`, on the workbench tab via `useCbsPersistence`). Dirty tracking and the delta sent on save come from `@/lib/cbs-record`. Rights and Four-Eyes are decided by `@/lib/cbs-access` in the action bar, not by this engine.

**Measured** on 2026-12-22: `next build --profile`, offline mock, three form tabs open, typing 30 characters into the 36-field `CUSTOMER` form. Render time is React's own per-commit render time (what the React DevTools Profiler shows); main-thread time is everything the browser did per keystroke.

| Per keystroke                           | Before memoization | Now          |
| --------------------------------------- | ------------------ | ------------ |
| Field widgets re-rendered               | 15 (every visible) | 1            |
| Components re-rendered                  | 420                | 255          |
| Render time                             | 3.8–4.5 ms         | 2.1–2.3 ms   |
| Render time, CPU slowed 4×              | 20.8–24.2 ms       | 12.5–13.0 ms |
| Main-thread time, CPU slowed 4×         | 79–91 ms           | 55–59 ms     |
| **Tab save, 400 ms after the last key** |                    |              |
| Screens re-rendered                     | 3 (every open tab) | 0            |
| Render time, CPU slowed 4×              | 78.1–81.5 ms       | 7.8–8.6 ms   |

At 4× most of a keystroke's main-thread time is now outside React's render, so a slow branch terminal can still feel typing lag; that part is not measured yet. `next dev` is several times slower, so judge typing speed on a production build.

---

## 📦 Files

| Area          | File                                            | Purpose                                                                                             |
| ------------- | ----------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Orchestration | `components/form-renderer.tsx`                  | `FormRenderer`: blocks plus the change pipeline above                                               |
|               | `components/form-preview.tsx`                   | Live preview used by the Model Config and Form Config designers                                     |
|               | `components/form-layout-context.tsx`            | Label layout: `"horizontal"` or `"stacked"`                                                         |
| Containers    | `components/containers/card-container.tsx`      | Section card (`default`, `subtle`, `bordered`, `elevated`, `ghost`; collapsible)                    |
|               | `components/containers/tab-group-container.tsx` | Tab bar for tab sections sharing a `groupId`                                                        |
|               | `components/containers/audit-container.tsx`     | Maker-checker audit trailer                                                                         |
| Fields        | `components/fields/field-grid.tsx`              | 1 to 4 column grid and field rules                                                                  |
|               | `components/fields/field-factory.tsx`           | `UnifiedFieldFactory`: picks `FieldRow` or `ObjectField`                                            |
|               | `components/fields/field-row.tsx`               | Label column (`w-36`, 144 px), help tooltip, value; an em dash when the value is empty in view mode |
|               | `components/fields/object-field.tsx`            | Nested `PROP` objects and repeating sets                                                            |
| Hooks         | `hooks/use-field-options.ts`                    | Options for a field: fixed list (`"O"`) or model lookup (`"M"`, `"L"`)                              |
|               | `hooks/use-model-lookup.ts`                     | Model lookup query (through `cbsQueries`)                                                           |
|               | `hooks/use-multi-value.ts`                      | Rows of a repeating set, keyed with `generateClientToken("mv")`                                     |
| Widgets       | `components/widgets/widget-renderer.tsx`        | Dispatches a `FormWidgetType` to a widget                                                           |

`WidgetRenderer` handles these widget types: `text`, `number`, `textarea`, `amount`, `rate`, `date` / `datetime` / `time`, `select`, `switch`, `checkbox`, `checkbox-group`, and `radio-group` / `segmented` (selected by exact option code or label). Every widget uses the compact density (`h-8 text-xs`) and semantic tokens. Amounts are monospace and right-aligned. Font size, weight and the disabled look come only from `components/widgets/widget-styles.ts`, so change them there, never per widget.

---

## 🧪 Verification

The engine has no suite of its own. The rules it applies are tested in `@/lib/cbs-form-spec`:

```bash
pnpm verify:form-spec
```
