# 📐 CBS Data Schemas (`@/lib/data-schemas`)

Layer L0: the Zod schemas for everything that crosses a trust boundary (browser → proxy, proxy → core, URL → popup, window → window, environment → server), plus the configuration records the core sends (Model, Form, Inquiry and Menu config). Each TypeScript type is derived from its schema with `z.infer`, so there is no hand-written duplicate type to drift.

It imports only `zod` and `@/types`, and every consumer imports it through the barrel: `@/lib/data-schemas`.

---

## 📦 Files

| File                            | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `common-schema.ts`              | The core's reply envelope every route answers in (`CoreReply`, `coreReplySchema`, `buildCoreReply`) and how to read it (`isReplyDone()`, `isRecordMissing()`, `describeReply()`), the record's audit column (`auditDataSchema`: one `AuditStamp` in the core's names, read with `recordStatusOf()`, a missing status `LIVE`), the auth level range (`authLevelSchema`, `MAX_AUTH_LEVEL`) and the core's record (`coreRecordSchema`, `{ recordId, record }`), record list and ID list (`coreRecordsDataSchema`, `coreRecordIdsDataSchema`) |
| `request-schema.ts`             | The request, as the core's REST body `{ context, data }`: the browser → proxy request (`cbsWirePayloadSchema`, its `data` checked per record function, record IDs trimmed and upper-cased), the request the proxy sends on (`CoreRequest`, `CoreContext`) and `requestRecordId()`                                                                                                                                                                                                                                                         |
| `auth-schema.ts`                | Login and change-password input (`MIN_PASSWORD_LENGTH` = 8), the session user (`currentUserSchema`) and branch switching                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `env-schema.ts`                 | Environment: server keys (`envSchema`, parsed in `core-config/server.ts`) and `NEXT_PUBLIC_*` keys (`publicEnvSchema`, parsed in `core-config/client.ts`)                                                                                                                                                                                                                                                                                                                                                                                 |
| `control-schema.ts`             | The command type (`ControlCommand`, `ControlType`) for catalog entries and menu-built commands                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `model-config-schema.ts`        | Model Config records (control `MODEL.DEFINITION`, edited in the `MODEL.CONFIG` designer): the data schema of a screen, and its property types                                                                                                                                                                                                                                                                                                                                                                                             |
| `model-config-save-schema.ts`   | Model save rules (`modelConfigSaveSchema`) and the rules a save must keep against the stored model (`savedModelIssues`)                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `form-parameter-schema.ts`      | The `PARAMETER` contract of a choice field and its rules (`resolveFieldParameter`, `isLookupParameter`, `isArrayLookup`, `lookupModelOf`, `staticOptionsOf`, `hasFieldOptions`, `parseLookupCondition`)                                                                                                                                                                                                                                                                                                                                   |
| `form-engine-schema.ts`         | Form elements, sections and containers, field rules (validation, visibility, cascade) and width tokens                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `form-widget-schema.ts`         | Widget types, the property-type ↔ widget compatibility matrix, and widget configs                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `form-config-schema.ts`         | Form Config records (control `FORM.SCHEMA`, edited in the `FORM.CONFIG` designer) and the designer drag payloads                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `form-config-save-schema.ts`    | Form save rules (`formConfigSaveSchema`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `inquiry-config-schema.ts`      | Inquiry Config records (columns, filters, commands), filter criteria, the inquiry tab state (`inquiryTabStateSchema`) and inquiry result rows                                                                                                                                                                                                                                                                                                                                                                                             |
| `inquiry-config-save-schema.ts` | Inquiry save rules (`inquiryConfigSaveSchema`) and the fixed selection grammar (`parseFixedSelection`)                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `menu-designer-schema.ts`       | Menu items, the menu tree (`SC_MENU`, `SC_MENU_TREE`) and the catalog entry the designer drags (`menuCatalogActionItemSchema`)                                                                                                                                                                                                                                                                                                                                                                                                            |
| `menu-designer-save-schema.ts`  | Menu save rules (`menuTreeSaveSchema`): depth, no empty folder, no command placed twice                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `screen-params-schema.ts`       | Popup URL params (`popupSearchParamsSchema`, `popupRouteParamsSchema`) and the popup → shell dock message (`dockTabPayloadSchema`)                                                                                                                                                                                                                                                                                                                                                                                                        |

Each config record has a lenient read schema, used for reads and holds so a draft can be held before the save rules pass (it still needs its identifying fields, such as a model's table name or a form field's name), and a strict save schema (`*-save-schema.ts`) that the designer and `/api/proxy` share. Every read schema drops keys it doesn't know.

---

## 🔒 Rules

1. **Schema first, type derived.** Define the Zod schema and export `type X = z.infer<typeof xSchema>`. Never write the TypeScript type separately.
2. **Validate at the boundary with `.safeParse()`**, and never cast external data (`as T`) instead.
3. **The browser → proxy request is strict.** `cbsWirePayloadSchema` reads `{ context, data }` and rejects unknown keys in both, so the browser can't name a user, branch, channel, time or address. Only a request type and record function pair in `CBS_REQUEST_PAIRS` (`@/types`) gets through, so a verb the proxy has no save rules or rights mapping for never reaches the core, and `data` must be the core's shape for the record function (`{ recordId }`, `{ recordId, record }`, `{ queryData }`, or the inquiry run). Only a list may name a copy (`association: "UNA"`, the pending records). Every mutation (`isCbsMutationRequest()` in `@/types`) must carry a UUID `context.idempotencyKey`. `servicePath` is optional and must be a service name (letters and digits, never an address); if it's missing, `buildCoreRequest` sends to the `default` core service.
4. **Decide by the core's code.** A reply's `statusCode` is the core's response code (`CoreStatus` in `@/types`), never an HTTP status, and its `status` word is informational. Test a reply with `isReplyDone()` (200, or 202 for a key that already succeeded) and `isRecordMissing()` (413, 207 on `GET` + `I`, or done without data; `isNewIdOffered()` is the 207 alone, the only one that opens a new record), or `coreOutcome()` for the rest; never compare `status` or `statusCode` by hand. Show the operator `describeReply()`.
5. **URL params degrade one field at a time.** Each popup URL field uses `.optional().catch(undefined)`, so one tampered value falls back to its default without throwing away the others. The dock message is the opposite: a bad payload is rejected whole.
6. **Module-private by default.** Export only what another unit imports. Helpers used inside one file stay unexported.

---

## 🚀 Usage

Types for components and hooks:

```typescript
import type { FormConfigRecord, InquiryConfigRecord, MenuTreeRecord } from "@/lib/data-schemas";
```

Validating untrusted input (from `src/store/workbench/workbench-provider.tsx`):

```typescript
import { dockTabPayloadSchema } from "@/lib/data-schemas";

const parsed = dockTabPayloadSchema.safeParse(message.payload);
if (!parsed.success) return; // ignore a malformed cross-window message
store.getState().addTab(parsed.data);
```

You don't validate requests yourself. `cbs.send()` in `@/lib/cbs-client` checks the payload against `cbsWirePayloadSchema` before sending, and `/api/proxy` checks it again on the server.

---

## ➕ Adding a schema

1. Add the schema and its `z.infer` type to the file for its domain, or to a new `<domain>-schema.ts`.
2. Export the file from `index.ts`.
3. If the core sends the record in a raw form, add its parser to `@/lib/data-parsers`.
4. Add a case to `scripts/verify/verify-data-schemas.ts`.

---

## 🧪 Verification

```bash
pnpm verify:schemas
```
