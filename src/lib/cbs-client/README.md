# 🌐 CBS Client (`@/lib/cbs-client`)

Layer L2: the browser's only way to reach the core. Every banking request is built by a payload factory and sent with `cbs.send()` to `POST /api/proxy`. Screens that read data use the TanStack Query options in `cbsQueries`, and sign-on, session and password calls go through `cbsAuth`. No component calls `fetch()` itself.

---

## 📦 Parts

| Export                                        | File                        | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cbs.send(payload, options?)`                 | `transport/proxy-client.ts` | Validates the payload against `cbsWirePayloadSchema`, `POST`s it to `/api/proxy`, optionally validates `data` with `responseSchema`, and raises the toast.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `cbs.model(control)` and the pre-bound tables | `payloads/`                 | Payload factories, each building the core's REST body `{ context, data }` (CORE_CONTRACT §3) without the fields the proxy adds from the session. `cbs.model(control)` gives `get`, `list`, `searchIds`, `getNewId`, `save`, `verify`, `authorize`, `delete`, `hold` and `reverse`; `delete` deletes the record or discards one's own held draft (the core picks the copy); `reverse` rejects a pending copy; `list` and `searchIds` take `{ pending: true }` for the records waiting for approval. Pre-bound: `cbs.branch`, `cbs.control`, `cbs.menu`, `cbs.inquiryConfig`, `cbs.modelConfig`, plus the special builders `cbs.menuTree`, `cbs.formConfig` and `cbs.inquiry.executeQuery()`. |
| `cbsQueries`                                  | `queries/`                  | TanStack Query v5 `queryOptions` for read-mostly data: branch list, menus, menu tree, controls, model lookups, the IDs of a model's forms, and the Model / Form / Inquiry config schemas. Each sets its own `queryKey` and `staleTime`.                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `cbsAuth`                                     | `transport/auth-client.ts`  | `login`, `changePassword`, `getSession`, `updateBranch`, `logout`. These call the dedicated `/api/*` auth routes, not `/api/proxy`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

`SendCbsOptions`: `silent`, `successTitle`, `successMessage`, `errorMessage`, `signal` (`AbortSignal`), `responseSchema`.

---

## 🔒 Rules

1. **Mutations go through `useIdempotentSend()`** (`src/components/cbs-screen/hooks/use-idempotent-send.ts`). Its `sendMutation()` attaches a UUIDv4 `idempotencyKey`, reuses the same key when an unchanged payload is retried after a network failure, an outage (a `SYSTEM` code: the core may have committed before failing) or a `204` (the same key still in progress), and rotates the key after any other answer (done or refused). On a zero-auth screen it also stamps `authLevel` 0 (`useCbsAuthLevel()`, see the zero-auth row in `@/lib/cbs-command`), so no screen sets it by hand. An operational form passes its FORM.SCHEMA record to `cbs.model(control, { formName })`, which its writes carry, and the proxy sends the core that form's level. Calling `cbs.send()` directly with a mutation (`save`, `verify`, `authorize`, `delete`, `hold`, `reverse`) fails validation, because the key is required.
2. **One toast per outcome, raised here.** Every reply is the core's envelope (`CoreReply`), and `cbs.send()` reports it through `notifyUser` (the command gateway's notification adapter) by its outcome (`coreOutcome`): `204` still processing, `413` record not found, session ended, access denied, service unavailable, request refused; the success message only when asked; none for `207` (the screen opens a new record). The description is the reply's message (`describeReply`). Callers don't toast the same error again; pass `silent: true` to handle it yourself. A reply that isn't the envelope (a gateway's HTML page) reads as `FIVEZ3`.
3. **Session expiry is handled once.** A 401 broadcasts `CBS_SESSION_EXPIRED` to every window. The main window then goes to the sign-on page, and a popup shows a message instead.
4. **Use the canonical control names** from `CbsControlTable` in `@/types` (for example `FORM.SCHEMA`, `MODEL.DEFINITION`, `INQUIRY`, `MENU.TREE`), never hand-typed strings.

---

## 🚀 Usage

Reading:

```typescript
import { cbs } from "@/lib/cbs-client";
import { isRecordMissing, isReplyDone } from "@/lib/data-schemas";

const res = await cbs.send(cbs.model("ACCOUNT").get("1001"), { silent: true });
if (isReplyDone(res)) {
  // res.data as the core sent it: readCoreRecord(res.data) gives { recordId, record }
} else if (isRecordMissing(res)) {
  // 413, or 207 on GET + I: no such record
}
```

Writing (inside a component or hook):

```typescript
const { sendMutation } = useIdempotentSend();

await sendMutation(cbs.model("CUSTOMER").update(formData, { recordId }), {
  successMessage: "Customer record saved",
});
await sendMutation(cbs.model("CUSTOMER").authorize(recordId));
```

Query data in a component:

```typescript
import { useQuery } from "@tanstack/react-query";
import { cbsQueries } from "@/lib/cbs-client";

const { data: branches } = useQuery(cbsQueries.branch.list());
```

Inquiries are run by `useInquiryRunner()` in `@/components/cbs-inquiry-engine`. `cbs.inquiry.executeQuery(inquiryId, filters)` sends only the inquiry ID and the operator's filter values; `/api/proxy` builds the rest of the query from the saved inquiry. Don't build a `queryString` by hand.

---

## ➕ A new table

Nothing to add: `cbs.model("NEW.TABLE")` already supports every standard operation. Pre-bind a table in `index.ts` only if it is a permanent system table. In that case, add its name to `CbsControlTable` in `@/types` first.

---

## 🧪 Verification

```bash
pnpm verify:client
```
