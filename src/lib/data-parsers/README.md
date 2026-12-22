# 🔄 CBS Wire Data Parsers & Serializers (`@/lib/data-parsers`)

Layer L1: turns what the core sends into typed domain records (checked against `@/lib/data-schemas`), and turns records edited in the designers back into clean JSON for saving. It has no React and no I/O.

---

## 📦 Files

| File                       | Direction | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core-record-parser.ts`    | in        | Reads the `data` of a reply as the core sent it, never reshaping it: `readCoreRecord()` (one `{ recordId, record }`; `readReplyRecord()` reads it from a whole reply, `undefined` unless the reply is done), `readCoreRecords()` (the rows of `{ records }`, a list or an inquiry search; a row that isn't a record is left out) and `readCoreRecordIds()` (`{ recordIds }`). Anything else reads as none. `readAuditStamp()` reads a record's `auditData` object; `extractRecordInputter()` reads its maker (`inputter`) for the proxy's Four-Eyes check; `isPendingCopy()` spots a pending copy (`INAU`, `VERF`, `IHLD`, `HNAU`, or an audit block it can't read). |
| `auth-parser.ts`           | in        | `parseAuthWirePayload()`: the REST core's login reply (plain JSON) → `CurrentUser` + token, with the login defaults and all rights; refuses an unauthenticated or inactive user (used by `app/api/_lib/auth.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `form-config-parser.ts`    | in + out  | `parseFormConfig()`: the parsed model and the stored layout record → `ModelConfigRecord` + `FormConfigRecord` (`null` = no layout, a new form). A layout that fails the read schema is an error, never a new form: it is fixed at the core. `sanitizeFormConfigRecord()` (the layout for the wire, Form Design and the compiler; the read path runs it too), `toStoredFormConfig()` and `serializeFormConfigRecord()` (the stored shape a save or hold sends).                                                                                                                                                                                                       |
| `inquiry-config-parser.ts` | in + out  | `parseInquiryConfig()`: the inquiry record from a `GET` reply, checked by the read schema (which trims the text settings and reads a blank or missing one as its default); a failure names the first issue. `sanitizeInquiryConfigRecord()`: the designer's draft through the same schema, for a save, a hold, the validation and the JSON tab                                                                                                                                                                                                                                                                                                                       |
| `model-config-parser.ts`   | in + out  | `parseModelConfigRecord()` (the model from a `GET` + `S` reply, checked by the read schema, or `null`) and `sanitizeModelConfigRecord()` (the designer's model as the core stores it, every key written)                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `menu-designer-parser.ts`  | in + out  | `parseMenuTreeRecord()` (the read schema), `parseMNU()` (the sidebar's visible items, each with its type) and `sanitizeMenuTreeRecord()` (the tree for a save, a hold and the JSON tab)                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `branch-parser.ts`         | in        | `parseBranchDirectory()`: the branch list (`GET` + `L` on `BRANCH`) → `BranchDirectoryItem[]` (code, name, type, as sent), for the branch switcher and the server's branch-switch check                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

---

## ⚙️ Where each stage runs

```text
core reply ──► the browser receives `data` as the core sent it: { recordId, record }, { records }, { recordIds }
                         │
                         ▼
                  readCoreRecord(s)() / readCoreRecordIds()   client or server: check the shape, never reshape it
                         │
                         ▼  record.record (the model's columns, auditData among them)
                  *-parser.ts                                  map keys, apply defaults, safeParse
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

1. **Read the core's shape, never reshape it.** Nothing between the core and the screen moves a field: a reader checks `data` (`readCoreRecord`, `readCoreRecords`, `readCoreRecordIds`), a screen reads columns from `record` and the key from `recordId`, and a domain parser takes `record`. A JSON tab shows `data` as it came.
2. **Parsers report failure, they don't throw.** `parseFormConfig()`, `parseInquiryConfig()`, `parseMNU()` and `parseMenuTreeRecord()` return `{ success: true, data }` or `{ success: false, error }`, and validate with `safeParse` against their schema.
3. **Sanitizers are total: `(record: T) => T`.** Callers never write `sanitize(x) || x`. Sanitizers remove client-only IDs (such as `f_…` and `tab_…`) and default values, so they never reach the core.
4. **One file per domain**, holding both the parser and the sanitizer. Split it into `<domain>-parser.ts` and `<domain>-serializer.ts` only when it grows past the helper size budget in `AGENTS.md`. Callers import from the barrel, so a split never affects them.

---

## 🚀 Usage

```typescript
import { parseFormConfig, readCoreRecord, sanitizeFormConfigRecord } from "@/lib/data-parsers";

// model: a parsed ModelConfigRecord; the layout is the record inside the reply (undefined = new form)
const result = parseFormConfig(model, readCoreRecord(formReply.data)?.record);
if (result.success) {
  const { model, form } = result.data;
}

const payload = sanitizeFormConfigRecord(draftForm); // clean JSON, ready to save
```

---

## ➕ Adding a domain

1. Add its schema to `@/lib/data-schemas`.
2. Create `<domain>-parser.ts`. It takes the record (`readCoreRecord(data)?.record`, or each row's `record` from `readCoreRecords(data)`) and runs `safeParse` against the schema.
3. If the domain is saved from the UI, add a total `sanitize<Domain>Record()` next to the parser.
4. Export the file from `index.ts` and add a case to `scripts/verify/verify-data-parsers.ts`.

---

## 🧪 Verification

```bash
pnpm verify:parsers
```
