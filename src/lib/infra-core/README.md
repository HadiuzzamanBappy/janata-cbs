# ⚡ CBS Infrastructure: Core Gateway (`@/lib/infra-core`)

A pure, server-only gateway connecting the **Janata Core Banking Workbench (BFF)** to the Java core and its microservices over REST. It only talks to the core: what the BFF does with a reply (sessions, cache, guards) lives in the API routes and `src/app/api/_lib/`.

It enforces a strict security boundary (`import "server-only"`), sends every request as a REST `{ context, data }` body, forwards attempt-scoped idempotency keys on writes, and always answers in the core's reply envelope (`CoreReply`), with its `data` flattened to the record shape the app reads.

---

## 📦 What It Contains

```text
src/lib/infra-core/
├── dispatch.ts     # dispatch: routes by servicePath, sends the transaction, checks and flattens the reply
├── rest-client.ts  # isStaticMode, sendToCore (every call; the mock core in static mode), restLogin, restLogout, toCoreRequest (the REST body)
└── index.ts        # Server-only barrel: dispatch, restLogin, restLogout
```

---

## ⚙️ Core Architecture & Execution Pipeline

```text
Client Request via /api/proxy (HTTP JSON)
                 │
                 ▼
     [ 1. dispatch() ] (dispatch.ts)
                 │
                 ▼
     [ 2. resolveService(servicePath) ]
     The core (CORE_URL) or a SERVICE_<NAME>_URL base URL; unknown → FIVEZ3
     (DATA_SOURCE=static: every service goes to the mock core)
                 │
                 ▼
     [ 3. toCoreRequest() ] (rest-client.ts)
     { context, data }: context from the envelope, data by record function,
     idempotencyKey only on PUT / DEL / REV
                 │
                 ▼
     [ 4. sendToCore() ] (rest-client.ts)
     POST {base URL}/transaction, Bearer <core token>, CORE_TIMEOUT_MS;
     the reply read with coreReplySchema (null → missing), each error's message
     (the core's stack trace) logged at debug and dropped
     No reply → FIVEZ3 · bare HTTP 401 → FOURZ4 · bare 403 → FOURZ22 · anything else → FIVEZ0
                 │
                 ▼
     [ 5. Flatten ] (dispatch.ts)
     data through flattenCoreData(); status, statusCode and message as the core sent them
                 │
                 ▼
     CoreReply (status, statusCode, idempotencyKey, message, data, errors, timestamp)
```

---

## 📨 The REST request

`toCoreRequest(envelope)` is the one place that knows the body. `context` carries `controlName`, `servicePath` (`default` for the core), `requestType`, `recordFunction`, `userId`, `branchCode`, `authLevel`, `channel` (`CLIENT_ID`), `dateTime` and `ip`, plus `idempotencyKey` on a write. `buildCoreEnvelope()` (`src/app/api/_lib/envelope.ts`) fills `userId`, `branchCode`, `channel`, `clientIp` and `dateTime` on the server, so the browser can't supply them. `data` depends on the record function:

| Record function                  | `data`                                                     |
| -------------------------------- | ---------------------------------------------------------- |
| `S`, `I`, `A`, `D`, `R`          | `{ recordId }`                                             |
| `L`                              | `{ queryData }` from the payload                           |
| `ID`                             | `{ recordId }`: the typed candidate, or `""`               |
| `Q`                              | the search the proxy built, as it is                       |
| `N`, `U`, `M` (save), `H` (hold) | `{ recordId, record, auditData }`, `auditData` always sent |

**Idempotency keys (UUIDv4):** generated at the UI origin by `useIdempotentSend()` (reused across retries after a network failure, an outage (`SYSTEM` codes) or a `204` still in progress; rotated on any other answer or a payload change), enforced on mutations by `cbsWirePayloadSchema` and `/api/proxy`, and forwarded untouched on `PUT`, `DEL` and `REV`. Reads carry none.

---

## 🚀 How to Use

### 1. Dispatching a Banking Transaction via `dispatch()`

Used inside Next.js API routes (e.g. `/api/proxy`). Never build the envelope by hand:

```typescript
import { dispatch } from "@/lib/infra-core";
import { getClientIp } from "../_lib/response";
import { buildCoreEnvelope } from "../_lib/envelope";

const envelope = buildCoreEnvelope(session, body, getClientIp(req)); // body: the validated cbsWirePayload
const response = await dispatch(envelope, session.token);
```

### 2. Service Routing via `servicePath`

`dispatch()` resolves `envelope.servicePath` (any case; `buildCoreEnvelope` fills `default` when the browser sends none) with `resolveService()` in `src/lib/core-config/server.ts`:

- `default` is the core, at `CORE_URL`.
- Any other name comes from `SERVICE_<NAME>_URL`, the service's http(s) base URL. Every service gets the same REST body at base URL + `/transaction`, with `Authorization: Bearer <core token>`.
- An unregistered name fails with `FIVEZ3` (`Service "x" is not available`) and is never sent to the core. A service that can't be reached or times out is `FIVEZ3`, an answer that isn't the core's envelope `FIVEZ0` (a bare HTTP 401 `FOURZ4`, a bare 403 `FOURZ22`). Nothing throws: every outcome is a `CoreReply`.
- Static mode (`DATA_SOURCE=static`) sends every service to the core, which `sendToCore` answers from the mock, so `servicePath` is ignored. Outside static mode, `src/instrumentation.ts` logs the routing table once at start-up (`Services: default → http://…/finx, finxurm → http://…/finxurm`).

### 3. Sign-in and sign-out at the core (`restLogin`, `restLogout`)

```typescript
import { restLogin, restLogout } from "@/lib/infra-core";

const reply = await restLogin({ username: "teller01", password: "secret" }); // the core's CoreReply
await restLogout(session.token);
```

`restLogin` POSTs `{ username, password }` to `CORE_URL` + `/auth/login` with no token, and `restLogout` an empty body to `/auth/logout` with the session's bearer token, both through `sendToCore` (the `CORE_TIMEOUT_MS` deadline, the reply read as the core's envelope, the same failure codes as a transaction). With `DATA_SOURCE=static`, `sendToCore` answers from `mockCore` (`@mock/core`) instead of `fetch`, for login, logout and every transaction alike.

The sign-in flow around them is `loginUser` / `logoutUser` in `src/app/api/_lib/auth.ts`, called by `/api/login` and `/api/logout`. `loginUser` reads the reply with `parseAuthWirePayload` and creates the Redis session; an unauthenticated or inactive user is `FOURZ19` (user disabled), a reply missing a required field `FIVEZ0`, and a core refusal (`FOURZ1` wrong credentials) is passed on as it came. `logoutUser` always destroys the local session, so a core that is down or refuses never keeps the operator signed in here.

---

## 🛡️ Resilience Handled

1. **Strict Server Boundary (`import "server-only"`):** Keeps the transport, tokens and service URLs out of browser bundles.
2. **One send function:** `sendToCore()` applies the bearer token, the `CORE_TIMEOUT_MS` deadline and the reply check to every call, core or microservice.
3. **The core's code passes through:** the reply keeps the core's `statusCode`, and every decision reads it (`coreOutcome`, `src/types/core-status.ts`). A code in the `AUTHENTICATION` category ends the BFF session in `/api/proxy`, so the login page never sends the user back with a token the core rejects. The HTTP status is chosen by `httpStatusOf()` (`src/app/api/_lib/response.ts`): 200 when the request went through, 401 when the session ended, else the code's row.
4. **No stack traces leave the server:** the core puts a Java stack trace in `errors[].message`; `sendToCore` logs it at `debug` and keeps only each error's `code` and `field`.
5. **No customer data in the logs:** a failed request is logged at `warn` with its type, function, control and record ID and the core's status, code, message and errors, never the record's `data`. Only `LOG_LEVEL=debug` logs the whole request.

---

## 🧪 Verification

```bash
pnpm verify:core
```

Runs against a local REST server the suite starts: service routing, the request body per data shape, transport failures, the reply read as the core's envelope with its error details dropped, and the HTTP status of each outcome. `pnpm verify:api` checks the live core read-only.
