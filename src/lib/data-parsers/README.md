# 🔄 CBS Wire Data Parsers & Serializers (`@/lib/data-parsers`)

Layer L1: turns what the core sends into typed domain records (checked against `@/lib/data-schemas`), and turns records edited in the designers back into clean JSON for saving. It has no React and no I/O.

---

## 📦 Files

| File                           | Direction | Contents                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------ | --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core-record-parser.ts`        | in        | `flattenCoreData()` turns the `data` of a REST reply into the flat record shape (one record, `{ records }`, or record IDs as `{ records: [{ recordId }] }`), audit data cleaned once. `unwrapRecordsPayload()` returns the `records` of a flattened list. `extractRecordInputter()` reads a flat record's maker (`auditData.recInputter`) for the proxy's Four-Eyes check. `isPendingCopy()` spots a `UA` / `HLD` copy. |
| `auth-parser.ts`               | in        | `parseAuthWirePayload()`: the REST core's login reply (plain JSON) → `CurrentUser` + token, with the login defaults and all rights; refuses an unauthenticated or inactive user (used by `infra-core/auth.ts`)                                                                                                                                                                                                          |
| `inquiry-rows-parser.ts`       | in        | `parseInquiryRecords()`: inquiry search (`GET` + `Q`) rows → `InquiryRow[]`. Runs **only** in `/api/proxy`.                                                                                                                                                                                                                                                                                                             |
| `form-config-parser.ts`        | in        | `parseFormConfig()`: the model and layout records → `ModelConfigRecord` + `FormConfigRecord`. Any layout record is a stored layout (none = a new form); one that fails the read schema is repaired (each invalid part dropped and listed in `repairs`) so the designer can open and fix it. Running screens refuse a repaired layout.                                                                                   |
| `form-config-serializer.ts`    | out       | `sanitizeFormConfigRecord()`                                                                                                                                                                                                                                                                                                                                                                                            |
| `inquiry-config-parser.ts`     | in        | `parseInquiryConfig()`, including the core's SN-keyed records                                                                                                                                                                                                                                                                                                                                                           |
| `inquiry-config-serializer.ts` | out       | `sanitizeInquiryConfigRecord()`                                                                                                                                                                                                                                                                                                                                                                                         |
| `model-config-parser.ts`       | in + out  | `extractModelConfigRecord()` (finds the model record in a response, or `null`) and `sanitizeModelConfigRecord()`                                                                                                                                                                                                                                                                                                        |
| `menu-designer-parser.ts`      | in + out  | `parseMNU()` (sidebar menus), `parseMenuTreeRecord()` and `sanitizeMenuTreeRecord()`                                                                                                                                                                                                                                                                                                                                    |

---

## ⚙️ Where each stage runs

```text
core reply ──► flattenCoreData()          server only, once: rest-client (+ parseInquiryRecords in /api/proxy for GET + Q)
                         │
                         ▼  flat JSON reaches the browser
                  unwrapRecordsPayload() + *-parser.ts    client or server: map keys, apply defaults, safeParse
                         │
                         ▼
                  typed record (ModelConfigRecord, FormConfigRecord, …)

designer state ──► sanitize*Record()          before a save: drop client-only IDs and default values
                         │
                         ▼
                  clean JSON ──► /api/proxy
```

---

## 🔒 Rules

1. **Flatten once, on the server.** `flattenCoreData()` runs only in `rest-client.ts`, on every reply. Client-side parsers receive flat records and never flatten again.
2. **Parsers report failure, they don't throw.** `parseFormConfig()`, `parseInquiryConfig()`, `parseMNU()` and `parseMenuTreeRecord()` return `{ success: true, data }` or `{ success: false, error }`, and validate with `safeParse` against their schema.
3. **Sanitizers are total: `(record: T) => T`.** Callers never write `sanitize(x) || x`. Sanitizers remove client-only IDs (such as `f_…` and `tab_…`) and default values, so they never reach the core.
4. **One file per domain**, holding both the parser and the sanitizer. Split it into `<domain>-parser.ts` and `<domain>-serializer.ts` only when it grows past the helper size budget in `AGENTS.md`, or when the parts run in different places (that's why `inquiry-rows-parser.ts` is separate). Callers import from the barrel, so a split never affects them.

---

## 🚀 Usage

```typescript
import { parseFormConfig, sanitizeFormConfigRecord } from "@/lib/data-parsers";

const result = parseFormConfig(modelReply.data, formReply.data); // both already flat; null = new form
if (result.success) {
  const { model, form } = result.data;
}

const payload = sanitizeFormConfigRecord(draftForm); // clean JSON, ready to save
```

---

## ➕ Adding a domain

1. Add its schema to `@/lib/data-schemas`.
2. Create `<domain>-parser.ts`. Use `unwrapRecordsPayload()` on a flattened list (a single record is already flat), then `safeParse` against the schema.
3. If the domain is saved from the UI, add a total `sanitize<Domain>Record()` next to the parser.
4. Export the file from `index.ts` and add a case to `scripts/verify/verify-data-parsers.ts`.

---

## 🧪 Verification

```bash
pnpm verify:parsers
```
