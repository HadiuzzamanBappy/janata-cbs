---

name: cbs-client-wire-protocol
description: Use this skill when communicating between the frontend and backend, calling the /api/proxy endpoint, fetching dynamic model and form configs, running inquiry queries, or executing record transactions.
---

# CBS Client Wire Protocol & Proxy Runbook

The browser never talks to the core, Redis or a database. Every banking request is a `CbsWirePayload` built by a factory in `@/lib/cbs-client` and `POST`ed to `/api/proxy`. It is the core's own REST body, `{ context, data }`: `context` names the table, service, request type and record function, and `data` is what the core reads for that function (`{ recordId }`, `{ recordId, record }`, `{ queryData }`). The proxy adds the user, branch, channel, time and address, and passes it on as it is. Reference docs: `src/lib/cbs-client/README.md` (client), `src/lib/infra-core/README.md` and `src/lib/infra-redis/README.md` (server).

---

## 1. Reading

```typescript
import { cbs, cbsQueries } from "@/lib/cbs-client";
import { readReplyRecord } from "@/lib/data-parsers";
import { isRecordMissing } from "@/lib/data-schemas";

// One-off read: every reply is the core's envelope; decide by its statusCode
const res = await cbs.send(cbs.model("ACCOUNT").get("1001"), { silent: true });
const found = readReplyRecord(res); // undefined unless the reply is done
if (found) {
  // res.data as the core sent it: found.recordId, found.record (the columns, auditData among them)
} else if (isRecordMissing(res)) {
  // 413, or 207 on GET + I: no such record
}

// Read-mostly data in components: TanStack Query options
const { data: branches } = useQuery(cbsQueries.branch.list());
```

- Factories: `cbs.model(control)` (`get`, `list`, `searchIds`, `getNewId`, `insert`, `update`, `verify`, `authorize`, `delete`, `hold`, `reverse`), the pre-bound `cbs.branch`, `cbs.control`, `cbs.menu` and `cbs.inquiryConfig`, plus `cbs.menuTree`, `cbs.modelConfig`, `cbs.formConfig` and `cbs.inquiry.executeQuery()`.
- Control names come from `CbsControlTable` in `@/types` (`FORM.SCHEMA`, `MODEL.DEFINITION`, `INQUIRY.SCHEMA`, `MENU.MGT`, …).
- Pass `responseSchema` to validate `data` on the client, and `signal` to cancel.
- Inquiries go through `useInquiryRunner()` in `@/components/cbs-inquiry-engine`. The browser sends the inquiry ID and the operator's filter values only; `/api/proxy` (`resolveInquiryRequest`) takes the controller, service, fixed selection and branch pin from the saved inquiry and refuses anything else. Don't build a `queryString` by hand.

## 2. Writing (mutations)

```typescript
const { sendMutation } = useIdempotentSend(); // @/components/cbs-screen

await sendMutation(cbs.model("CUSTOMER").update(record, { recordId }), {
  successMessage: "Customer record saved",
});
```

- **Every mutation** (`isCbsMutationRequest()`: `PUT`, `DEL`, `REV`) needs a UUIDv4 `idempotencyKey`. `sendMutation()` adds it, reuses it when an unchanged payload is retried after a network failure, an outage (a `SYSTEM` code) or a `204` still in progress, and rotates it after any other answer. Calling `cbs.send()` directly with a mutation **fails validation**.
- A save sends the whole record (`PUT` + `N` new, `U` loaded) as `data { recordId, record }` through `useRecordEditor` (`@/components/cbs-screen`); `computeDelta()` only drives the unsaved-changes check. The proxy drops the record's `auditData` before it reaches the core, which stamps the audit itself.
- After a successful mutation, call `broadcastRecordMutation(control, recordId)` from `@/lib/cbs-screen` so other tabs and popups refresh.

## 3. Errors

`cbs.send()` raises **one** toast per outcome of the core's code (`coreOutcome` in `@/types`, through `notifyUser`): none for `207` (the screen opens a new record). Don't toast the same error again in a hook; pass `silent: true` if you handle it yourself, and show `describeReply(res)`, never `errors` by hand. A 401 broadcasts `CBS_SESSION_EXPIRED` and sends the main window to sign-on. Never compare `status` or `statusCode` by hand: use `isReplyDone`, `isRecordMissing` or `coreOutcome`.

## 4. Server side

- The proxy's steps are in `AGENTS.md` §4. The parts that matter on the client: the schema is strict (unknown keys are rejected in `context` and in `data`, whose shape is checked per record function), user and branch always come from the session, the proxy checks rights and, before every verify, authorize and reject, Four-Eyes against the pending copy, the browser never names a copy (`association` is the proxy's to add), and failed responses are never cached.
- A new route or Server Action validates its input with a `data-schemas` schema, checks the session itself, and replies in the core's envelope: `sendDone`, `sendFailed` with the matching `CoreStatus` row, or `sendReply` for a reply the core sent (`src/app/api/_lib/response.ts`).
- The wire contract (the REST `{ context, data }` body, request types, control and field names) is a production compatibility boundary (`.agents/rules/00-core-pillars.md` §1).

## 5. Verification

`verify:client`, `verify:core`, `verify:parsers`, `verify:redis`, plus `verify:api` against a live core before shipping wire changes.
