# ⚡ CBS Infrastructure: Core Gateway (`@/lib/infra-grpc`)

A pure, server-only dispatching and authentication engine connecting the **Janata Core Banking Workbench (BFF)** to the Java core and its microservices over REST. The folder keeps its gRPC name until Phase 8 of the REST migration renames it to `infra-core`.

It enforces a strict security boundary (`import "server-only"`), sends every request as a REST `{ context, data }` body, forwards attempt-scoped idempotency keys on writes, flattens every reply to the record shape the app reads, and manages the operator session lifecycle via Redis.

---

## 📦 What It Contains

```text
src/lib/infra-grpc/
├── auth.ts         # loginUser / logoutUser: core login / logout, then createSession / destroySession in @/lib/infra-redis
├── client.ts       # isStaticMode, and the gRPC status mapping kept until Phase 8
├── dispatch.ts     # Routes by servicePath to the core or a microservice (static: every service to the core)
├── rest-client.ts  # sendToCore (every call; the mock core in static mode), restLogin, restLogout, toCoreRequest (the REST body), restProcess
├── generated/      # Protobuf stubs (ts-proto), unused; deleted in Phase 8
└── index.ts        # Server-only barrel export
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
     The core (CORE_URL) or a SERVICE_<NAME>_URL base URL; unknown → 503
     (DATA_SOURCE=static: every service goes to the mock core)
                 │
                 ▼
     [ 3. restProcess() → toCoreRequest() ] (rest-client.ts)
     { context, data }: context from the envelope, data by record function,
     idempotencyKey only on PUT / DEL / REV
                 │
                 ▼
     [ 4. sendToCore() ]
     POST {base URL}/transaction, Bearer <core token>, CORE_TIMEOUT_MS; reply checked with coreReplySchema
                 │
                 ▼
     [ 5. Normalize ]
     null → "" / [], data through flattenCoreData(), the core's statusCode kept
                 │
                 ▼
     [ 6. resolveCoreStatus() ]
     The core's status string is checked against apiStatusSchema; an unknown value is logged
     at error level and returned as ERROR, never as success
                 │
                 ▼
     ApiResponse (status, statusCode, message, data, errors, timestamp)
```

---

## 📨 The REST request

`toCoreRequest(envelope)` is the one place that knows the body. `context` carries `controlName`, `servicePath` (`default` for the core), `requestType`, `recordFunction`, `userId`, `branchCode`, `authLevel`, `channel` (`CLIENT_ID`), `dateTime` and `ip`, plus `idempotencyKey` on a write. `buildGrpcEnvelope()` (`src/app/api/_lib/envelope.ts`) fills `userId`, `branchCode`, `channel`, `clientIp` and `dateTime` on the server, so the browser can't supply them. `data` depends on the record function:

| Record function                  | `data`                                                     |
| -------------------------------- | ---------------------------------------------------------- |
| `S`, `I`, `A`, `D`, `R`          | `{ recordId }`                                             |
| `L`                              | `{ queryData }` from the payload                           |
| `ID`                             | `{ recordId }`: the typed candidate, or `""`               |
| `Q`                              | the search the proxy built, as it is                       |
| `N`, `U`, `M` (save), `H` (hold) | `{ recordId, record, auditData }`, `auditData` always sent |

**Idempotency keys (UUIDv4):** generated at the UI origin by `useIdempotentSend()` (reused across retries after a network failure, a 5xx or any `ERROR`; rotated on success, a 4xx `FAIL` or a payload change), enforced on mutations by `cbsWirePayloadSchema` and `/api/proxy`, and forwarded untouched on `PUT`, `DEL` and `REV`. Reads carry none.

---

## 🚀 How to Use

### 1. Dispatching a Banking Transaction via `dispatch()`

Used inside Next.js API routes (e.g. `/api/proxy`). Never build the envelope by hand:

```typescript
import { dispatch } from "@/lib/infra-grpc";
import { getClientIp } from "../_lib/response";
import { buildGrpcEnvelope } from "../_lib/envelope";

const envelope = buildGrpcEnvelope(session, body, getClientIp(req)); // body: the validated cbsWirePayload
const response = await dispatch(envelope, session.token);
```

### 2. Service Routing via `servicePath`

`dispatch()` resolves `envelope.servicePath` (trimmed, any case; empty = `default`) with `resolveService()` in `src/lib/core-config/server.ts`:

- `default` is the core, at `CORE_URL`.
- Any other name comes from `SERVICE_<NAME>_URL`, the service's http(s) base URL. Every service gets the same REST body at base URL + `/transaction`, with `Authorization: Bearer <core token>`.
- An unregistered name fails with `503` (`Service "x" is not available`) and is never sent to the core. Transport failures map to `503` (unreachable), `504` (timeout) and `502` (reply without a CBS envelope); any other fault while calling is a `500`.
- Static mode (`DATA_SOURCE=static`) sends every service to the core, which `sendToCore` answers from the mock, so `servicePath` is ignored. The routing table is logged once at start-up (`Services: default → http://…/finx, finxurm → http://…/finxurm`).

### 3. Authentication & Session Management (`loginUser`, `logoutUser`)

```typescript
import { loginUser, logoutUser } from "@/lib/infra-grpc";

const result = await loginUser({ username: "teller01", password: "secret" });
await logoutUser();
```

`loginUser` calls `restLogin` (`rest-client.ts`), which goes through `sendToCore`: one JSON POST to `CORE_URL` + path with the `CORE_TIMEOUT_MS` deadline. The reply must be the core's envelope. `parseAuthWirePayload` turns it into the session user. Failures: unreachable `503`, timeout `504`, no CBS reply or a missing required field `502`, an unauthenticated or inactive user `403`, a core failure keeps the core's status and message. With `DATA_SOURCE=static`, `sendToCore` answers from `mockCore` (`@mock/core`) instead of `fetch`, for login, logout and every transaction alike.

`logoutUser` calls `restLogout` (`POST {CORE_URL}/auth/logout`, empty body, the session's bearer token), then always destroys the local session: if the core is down or refuses, it logs a warning and the operator is still signed out here.

---

## 🛡️ Resilience Handled

1. **Strict Server Boundary (`import "server-only"`):** Keeps the transport, tokens and service URLs out of browser bundles.
2. **One send function:** `sendToCore()` applies the bearer token, the `CORE_TIMEOUT_MS` deadline and the reply check to every call, core or microservice.
3. **The core's status passes through:** a downstream 401 ends the BFF session in `/api/proxy` and `/api/change-password`, so the login page never sends the user back with a token the core rejects. Any failure code outside 400–599 is sent as 400 (FAIL) or 502 (ERROR) by `failureHttpStatus()` (`src/app/api/_lib/response.ts`).

---

## 🧪 Verification

```bash
pnpm verify:grpc
```

Until Phase 7 of the REST migration rewrites it, two cases still expect the gRPC core and exact service URLs and fail.
