# Janata CBS: gRPC to REST migration plan (infra/rest)

> [!NOTE]
> Working plan for moving the workbench from the gRPC core to the REST core on the `infra/rest` branch, last revised on 2026-12-08 (three form modes, one read the core decides). Delete this page in Phase 8, once the permanent docs describe REST.

The migration runs in 9 phases on `infra/rest`, one layer at a time, from the wire contract up to the screens, then the test scripts, then a cleanup that removes gRPC. Each phase lists the files to change, the steps in order, and how to check it before moving on.

## Ground rules

### Decisions this plan is built on

- **Transport:** every service is REST. The core is at `http://172.18.18.66:8080/finx` (`/auth/login`, `/auth/logout`, `/transaction`). Each microservice has its own base URL with the same `/transaction` path and the same request and response shape, and accepts the core's login token.
- **Request types:** `GET`, `PUT`, `DEL`, `REV`. Every other request type is dropped.
- **Record functions (core):** `S V I ID Q A A2 R C L H HR P AR N U M D`. The app sends `S L ID Q` (reads), `N U M H A` (writes), `D` and `R`. It sends `A` for authorize; the core decides the authorization level. No button sends `I` any more (see Phase 6.1).
- **Screen modes are screen states, not record functions.** Each kind of screen owns its states:
  - a form: `IDLE` (nothing loaded), `VIEW` (record loaded, read-only), `EDIT` (new or loaded record, editable)
  - an inquiry: `SELECTION`, `RESULTS` (as today, `CBS_INQUIRY_STEP`)
  - a future screen kind adds its own states.

  A state decides which buttons can appear; rights, record status and Four-Eyes decide which of them are enabled; each button sends one record function.
- **Typed commands keep their letters.** `I` opens the form in `EDIT`. A record ID with no letter, or with `S`, `A`, `D`, `R`, `H` or `L`, opens it in `VIEW`, so operator habits and the `cmdFor` templates in saved inquiries (`ACCOUNT S @ID`) keep working. Stored tabs and popup URLs that hold old letters are mapped once: `I` and `H` to `EDIT`, the others to `VIEW`.
- **Reads: the core decides which copy.** A screen reads with `GET` + `S`; the core returns the copy to work on (held draft, pending copy or live record) and says which in the record status. Config the app runs on, and the proxy's own checks, need the live copy only: see [Waiting on the core](#waiting-on-the-core).
- **Saves:** `PUT` + `N` for a new record, `PUT` + `U` for a loaded one, `PUT` + `M` only where create-or-replace is meant. Every save sends the whole record, with the loaded `recCurrNumber` in `data.auditData` beside `record`; the core saves it and increments `recCurrNumber`.
- **Hold:** `PUT` + `H` with the whole draft, the same body as a save. It needs the `H` right. A held record is reopened with `GET` + `S` like any other; the core returns the draft with status `HLD`.
- **Inquiry:** read the saved inquiry with `GET` + `S` on `INQUIRY`, then search with `GET` + `Q` on its controller. Filter operators go out lowercase (`eq`). The core sends no total count, so paging shows the page and offers Next while full pages come back.
- **Lookups** (branches, controls, menu catalog, model lists): `GET` + `L` with `perPage` = `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000) and `curPage: 1`. A warning is logged when a full page comes back.
- **Menu:** `GET` + `S` on `MENU.TREE`, record `MENU.ONE`. **Forms:** the layout (`CONFIG.FORM`) and its model (`MODEL.CONFIG`) are read separately.
- **Context values:** `servicePath` is `default` for the core and the service name for a microservice. `userId` is the login's `signOnName`, `branchCode` the session branch (`JB9999`), `clientId` one value from settings, `ip` the operator's address, `dateTime` ISO 8601 with offset. `idempotencyKey` (UUIDv4) goes only on `PUT`, `DEL`, `REV`.
- **Rights:** one right per record function, no mapping: `S L ID Q N U M H A D R`. Until login sends rights, every user gets all of them, through one constant that is easy to replace.
- **Audit data is optional.** Every rule works from the record status when there is one, and treats the status as unknown when there isn't.
- **Four-Eyes always stays on.** The UI and the proxy keep checking the maker. A record with no maker can't be authorized or reversed until the core sends audit data.
- **Change password:** `/api/change-password` answers 501 until the core provides it.
- **Browser routes keep their names:** `/api/login`, `/api/logout`, `/api/proxy`, `/api/session`, `/api/change-password`.

### Waiting on the core

Two things the plan needs from the core team. Phases 1 to 5 can start without them; the interim rule keeps the app safe until they arrive.

1. **Every read reply carries the record status and the maker**, for example `auditData.recStatus` (`HLD`, `UA`, `AU`, …) and `auditData.recInputter`. Without them, `VIEW` can't choose between Authorize and Reverse, and Four-Eyes refuses every authorize and reverse. Today's `GET` + `S` sample has no `auditData` at all.
2. **A live-only read.** `GET` + `S` returns the copy to work on, which can be a pending one. The menu, the form layout and model an operator runs on, the inquiry definition the proxy builds a search from, the saved model behind a `MODEL.CONFIG` save, and the branch check must use the authorized copy only: otherwise an unauthorized change takes effect before a checker approves it. The core team names the function; the plan calls it the *live read*.

   **Interim rule, until it exists:** those reads use `GET` + `S`, and the reader refuses a reply whose status is `UA` or `HLD` with "\<record\> has a change waiting for authorization". The proxy applies it to its own reads (Phases 5.5, 5.6, 5.8); the spec queries apply it in the browser (Phase 6.8). A reply with no status is accepted, as audit data is optional.

Also ask: when a held draft, a pending copy and a live record all exist, which does `GET` + `S` return? The plan assumes held, then pending, then live.

### How to follow it

1. **One phase at a time, in order.** Each phase only depends on the ones before it.
2. **New code gets its final REST name from the start.** Phases 1 to 7 rename nothing they don't have to; Phase 8 renames and deletes what is left of gRPC.
3. **After every phase:** `pnpm lint:fix` then `pnpm typecheck` must be clean. Run the `verify:*` suites the phase names. Some suites are expected to fail until Phase 7; each phase says which.
4. **Commit after each phase** with a one-line message such as `refactor(schemas):rest request types and record functions`.
5. **The `core/rest` branch can serve as a reference.** It already made many of these changes. To compare a file: `git show core/rest:<path>`. It differs in places (saves always `M`, inquiry as `GET` + `L`), so follow this plan where they disagree.

## Phases at a glance

| Phase | Layer | Main files | Done when |
| --- | --- | --- | --- |
| 0. Preparation | — | `mock/db/.rawResponse/rest/` (reference samples) | baseline gates recorded, samples in place |
| 1. Request and response contract | types, schemas, settings | `src/types/{access,screen,protocol}.ts`, `data-schemas/common-schema.ts`, `env-schema.ts`, new `data-parsers/core-record-parser.ts` | new vocabulary and shapes exist; every caller still compiles |
| 2. Login | BFF auth | `auth-schema.ts`, `auth-parser.ts`, `infra-grpc/auth.ts`, `rest-client.ts`, mock auth handler | offline login creates a session with the mapped fields |
| 3. Logout and session | BFF auth, session | `infra-grpc/auth.ts`, `infra-redis/session.ts`, `app-timeout-watcher.tsx` | logout always clears the session; idle timeout follows the user |
| 4. BFF service layer | transport, mock | `rest-client.ts`, `dispatch.ts`, `core-config/server.ts`, `_lib/envelope.ts`, `mock/core/` | all calls go out as REST and come back flat |
| 5. BFF API routes | routes, rights, cache | `proxy/route.ts`, `_lib/inquiry.ts`, `_lib/record-guards.ts`, `cbs-access/accessibility.ts`, `infra-redis/cache.ts`, `session` and `change-password` routes | only allowed pairs pass; rights 1:1; inquiry as `GET` + `Q`; proxy reads refuse pending config |
| 6. Frontend | screens, client | screen modes (`types/screen.ts`, `cbs-screen/persistence.ts`, command handlers), `record-guard.ts`, `action-bar.ts`, `cbs-client/payloads/*`, form hooks, inquiry engine, designers | three form modes; every screen works offline and against the core |
| 7. Verify scripts | tests | `scripts/verify/*` | `verify:all` and `verify:api` green |
| 8. Cleanup | everything | `infra-grpc` → `infra-core`, `proto/`, packages, settings, docs | no gRPC left; all gates green |

Phases 1 to 3 keep the app working. From the end of Phase 4 to the end of Phase 6, most screens fail at runtime because the browser still sends old requests; login and logout keep working, and `pnpm typecheck` stays green throughout.

## Phase 0: Preparation

Start from a clean, green `infra/rest`, so any failure later belongs to the phase that caused it.

1. `git switch infra/rest`, then `git status` must be clean.
2. Run the baseline gates once: `pnpm lint`, `pnpm typecheck`, `pnpm verify:all`. Note anything already failing, so it isn't blamed on a later phase.
3. Complete the REST samples in `mock/db/.rawResponse/rest/`. They are reference samples of the reply shape, not data: the offline core keeps its tables in `mock/db`, and Phase 4 wraps their rows in the shape these samples show. Phase 7 checks the mock and the parsers against the same shape:
   - `auth.json`: add `txnDate` where the core now sends it.
   - Add any sample the core already has: authorize (`PUT` + `A`), delete (`DEL` + `D`), reverse (`REV` + `R`), inquiry search (`GET` + `Q`), a `GET` + `S` on a record with a pending change (to see what the core returns and whether `auditData` comes with it), and a failure reply (for example a `U` on a missing record).
4. Send the core team the two items in [Waiting on the core](#waiting-on-the-core).
5. Keep `.env.local` on `DATA_SOURCE=static` and `CACHE_ENABLED=false` until Phase 4 is done.

**Done when:** the baseline gates are recorded, the samples you have are in the folder, and the core team has the two questions.

## Phase 1: Request and response contract

This phase defines the new vocabulary and shapes in `src/types` and `src/lib/data-schemas` without switching any caller yet. Old request types stay defined until Phase 8, so `pnpm typecheck` stays green.

### 1.1 Record functions and rights: `src/types/access.ts`

1. Add the functions the app sends to `CbsRecordFunction`: `NEW_ID: "ID"`, `QUERY: "Q"`, `INSERT_ONLY: "N"`, `UPDATE: "U"`, `UPSERT: "M"`. Keep `S I D A R H L` for now; Phase 6.1 removes `I`. Don't add `V C P A2 HR AR` until a screen sends them.
2. Add `type CbsCommandLetter = "S" | "I" | "D" | "A" | "R" | "H" | "L"`: the letters a typed command accepts. Until Phase 6 they are also the form's screen modes; from Phase 6 they only choose `VIEW` or `EDIT`.
3. Type `CBS_FUNCTION_CODES` as `readonly CbsCommandLetter[]` and key `CBS_FUNCTION_DEFINITIONS` by `CbsCommandLetter`.
4. Leave `CBS_CONTROLLED_FUNCTIONS` as it is for now. Phase 5 makes every function controlled, together with the proxy's rights check.
5. Add `DEFAULT_ACCESSIBILITY = Object.values(CbsRecordFunction)`, with a comment: every user gets every right until login sends rights. Phase 2 uses it, and it's the one line to replace later.

### 1.2 Keep new codes out of the screen modes: `src/types/screen.ts`

1. Build `CBS_SCREEN_MODES` from `CBS_FUNCTION_CODES`, not from `Object.values(CbsRecordFunction)`, so the new send-only codes never become modes.
2. `type CbsScreenMode = CbsIdleMode | CbsCommandLetter`. This is the interim shape; Phase 6.1 replaces it with `IDLE | VIEW | EDIT`.
3. Run `pnpm typecheck`. Wherever a `CbsRecordFunction` is assigned to a mode, type that value as `CbsCommandLetter`. Expect hits in `src/lib/cbs-command/handlers/form-handler.ts`, `inquiry-handler.ts` and `components/cbs-command/hooks/use-command-guide.ts`.

### 1.3 Request types: `src/types/protocol.ts`

1. Keep `GET`, `PUT`, `DEL`, `REV` and write what each does in its doc comment: read, write, delete, reverse or reject.
2. Add `CbsListMode = { RECORDS: "RECORDS", IDS: "IDS" }` for `queryData.listMode`.
3. Leave the old request types and `CBS_MUTATION_REQUEST_TYPES` as they are; Phase 8 deletes them once nothing uses them.

### 1.4 Core reply and record shapes: `src/lib/data-schemas/common-schema.ts`

1. Add `coreReplySchema`: `status`, `statusCode`, `idempotencyKey` (string or null), `message`, `data`, `errors` (string array or null), `timestamp`. A plain `z.object` drops any extra key the core adds.
2. Add the three `data` shapes the core sends:
   - one record: `{ recordId, record: {...}, auditData? }`
   - a list: `{ records: [{ recordId, record, auditData? }] }`
   - IDs: `{ recordIds: string[] }`
3. Leave `auditDataSchema` as it is: every field is already optional, which matches "audit data is optional".
4. Add `clientIp: z.string().default("")` to the server envelope (`grpcEnvelopeSchema`); the core's `context.ip` comes from it. Renaming the schema to `CoreEnvelope` waits for Phase 8.
5. Leave `cbsWirePayloadSchema` alone: the browser keeps sending its flat request, and only the BFF builds the REST body.

### 1.5 Flattening a core record: `src/lib/data-parsers/core-record-parser.ts` (new file)

Every parser and screen today expects a flat record, `{ recordId, ...fields, auditData? }`. The REST core nests fields under `record`. One pure function flattens them once, so nothing above has to change.

1. `flattenCoreData(data)`:
   - one record → `{ recordId, ...record, auditData }`
   - a list → `{ records: [flat, flat, ...] }`
   - IDs → `{ records: [{ recordId }, ...] }`, the shape the record finder already reads
   - anything else (for example `{ recordId }` from `ID`) unchanged
2. Add `isPendingCopy(record)`: true when `auditData.recStatus` is `UA` or `HLD`. The interim live-read rule (Phases 5 and 6.8) uses it, so the rule lives in one place.
3. Export both from `src/lib/data-parsers/index.ts`. Phase 4 calls `flattenCoreData` in the transport.

The new file is justified: it's the one place that knows the REST record shape.

### 1.6 Settings: `src/lib/data-schemas/env-schema.ts` and `src/lib/core-config/server.ts`

1. `DATA_SOURCE`: add `"rest"` next to `"static"`. Keep `"grpc"` until Phase 8.
2. Add `CORE_URL` (an http(s) base URL such as `http://172.18.18.66:8080/finx`), required when `DATA_SOURCE=rest`, and `CORE_TIMEOUT_MS` (default 8000).
3. Add `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000) and expose it as `clientConfig.lookupPageSize`, wired the same way as `NEXT_PUBLIC_LOGOUT_TIME` (`src/lib/core-config/env.ts`, `client.ts`, `env-schema.ts`).
4. In `serverConfig`, add a `core` block: `url`, `timeoutMs`, `clientId` (from the existing `CLIENT_ID`), and the fixed paths `login: "/auth/login"`, `logout: "/auth/logout"`, `transaction: "/transaction"`.
5. Add the new settings to `.env.example` under a "Core (REST)" heading. Leave the gRPC section in place until Phase 8.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:schemas`, `pnpm verify:config`, `pnpm verify:command`, `pnpm verify:access`. They should pass: nothing sends the new codes yet.

**Done when:** the new vocabulary and shapes exist and every caller still compiles.

## Phase 2: Login

Login moves to `POST {CORE_URL}/auth/login` with `{ username, password }` and reads only the fields below from the reply. `/api/login` and the browser don't change.

### Field mapping

| Session field (`CurrentUser`) | Taken from the login reply | When missing |
| --- | --- | --- |
| `userId` | `data.user.signOnName` | login fails (502) |
| `fullName` | `data.user.userName` | empty |
| `branchCode` | `data.user.branchCode` | login fails (502) |
| `txnDate` | `data.user.txnDate` (as in rest/auth.json) | empty |
| `userRole` | `[data.user.roleId]` | `[]` |
| `accessibility` | not sent: `DEFAULT_ACCESSIBILITY` (all rights) | — |
| `commandLine` | not sent | `true` |
| `initLogin` | not sent | `false` |
| `userStatus` | `data.userActivity.isActive` | `false` refuses the login |
| `idleTimeoutMinutes` (new) | `data.user.timeOutMinutes` | `NEXT_PUBLIC_LOGOUT_TIME` |
| bearer token (session, not `CurrentUser`) | `data.jwtToken` | login fails (502) |
| `branchName` | not sent, not needed | empty |

### 2.1 Login reply schema: `src/lib/data-schemas/auth-schema.ts`

1. Add `coreLoginDataSchema` with only the fields in the table: `user { signOnName, userName, branchCode, roleId, timeOutMinutes, txnDate }`, `userActivity { isActive }`, `authenticated`, `jwtToken`. Use plain `z.object`, so every other field the core sends is dropped.
2. In `currentUserSchema`, add `idleTimeoutMinutes: z.number().int().positive().optional()`.

### 2.2 Login parser: `src/lib/data-parsers/auth-parser.ts`

1. Rewrite `parseAuthWirePayload(data)`: `coreLoginDataSchema.parse(data)`, then build `CurrentUser` from the table and run it through `currentUserSchema.parse`. Return `{ currUser, token: jwtToken }`.
2. Remove the `decodeProtobufValue` call: REST replies are plain JSON.
3. `authenticated: false` or `isActive: false` throw a clear error ("User is inactive") that `loginUser` turns into a 403.

### 2.3 REST login call: `src/lib/infra-grpc/rest-client.ts`

1. Add `restLogin({ username, password })`: `POST {core.url}{core.paths.login}`, JSON body, no bearer token, `core.timeoutMs` deadline.
2. Read the reply with `coreReplySchema` (Phase 1.4). Reuse the existing `RestTransportError` for unreachable (503), timeout (504) and non-envelope (502) replies.

### 2.4 Login service: `src/lib/infra-grpc/auth.ts`

1. `loginUser`: in `static` mode call the mock's `handleLogin`; otherwise call `restLogin`. Drop `loginProcess`, `clientId` and `grpcStatusToHttp` from this file.
2. A `RestTransportError` returns its own status; a non-success reply returns the core's `statusCode` and `message`, as today.
3. `createSession({ userId, token, currUser })` is unchanged.

### 2.5 Offline login: `mock/core/handlers/auth-handlers.ts`

1. `buildMockUserAuthResponse` returns the REST shape: `data.user { signOnName, userName, branchCode, roleId, timeOutMinutes, txnDate }`, `data.userActivity { isActive: true }`, `authenticated: true`, `jwtToken`. Use `rest/auth.json` as the model.
2. `handleLogin` takes `{ username, password }` and returns the core reply type, no longer the gRPC `GrpcResponse`.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:parsers`: the auth-parser cases fail until Phase 7 rewrites them. Every other suite should pass.
- `pnpm dev` with `DATA_SOURCE=static`: log in with a mock user; the header shows the user and branch.

**Done when:** offline login works and creates a session with the mapped fields.

## Phase 3: Logout, idle timeout and session end

Logout tells the core, the idle timeout follows each user's `timeOutMinutes`, and a core 401 still ends the session.

### 3.1 Core logout: `src/lib/infra-grpc/auth.ts` and `rest-client.ts`

1. Add `restLogout(token)` to `rest-client.ts`: `POST {core.url}{core.paths.logout}`, `Authorization: Bearer <token>`, empty body.
2. `logoutUser()`: read the session's token; outside `static` mode call `restLogout`. If the core call fails, log a warning and continue. Always call `destroySession()`, so the operator is logged out locally whatever the core answers.
3. `/api/logout` (`src/app/api/logout/route.ts`) doesn't change.

### 3.2 Idle timeout per user

1. **Browser:** in `src/components/layout/app-timeout-watcher.tsx`, use `currUser.idleTimeoutMinutes` from the session store, falling back to `clientConfig.logoutTime`. Pass it to `useIdleTimeout` (`src/hooks/use-idle-timeout.ts`, already takes `timeoutMinutes`).
2. **Server session:** in `src/lib/infra-redis/session.ts`, `TTL_SECONDS` is one value for everyone today (lines 31, 65, 70, 85, 187). Add a small `ttlSecondsOf(currUser)` = `(idleTimeoutMinutes ?? logoutTime) + 1` minutes, and use it wherever a session is written or checked for inactivity. Keep the global value only for the memory sweep at line 85, as the upper bound.
3. `verify:redis` covers sessions: add a case for a user with a short timeout (Phase 7).

### 3.3 Token expiry

Nothing to build: when the core answers 401, `/api/proxy` already destroys the session (route line 208), and the browser goes back to login (`src/lib/cbs-client/transport/proxy-client.ts` line 53). Phase 4 keeps that working, because the REST transport passes the core's `statusCode` through.

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:redis`
- Offline: log in, log out, log in again. Set a mock user's `timeOutMinutes` to 2 and watch the idle warning appear.

**Done when:** logout clears the session even with the core down, and the idle timeout follows the user.

## Phase 4: BFF service layer and offline core

After this phase, every call to the core or a microservice goes out as a REST `{ context, data }` body and comes back flattened to today's record shape. Both the live path and the offline mock go through the same flattening.

**Expect this:** the screens still send the old request types until Phase 6, so most screens fail at runtime between the end of this phase and the end of Phase 6. Login and logout keep working. `pnpm typecheck` stays green.

### 4.1 Service registry: `src/lib/core-config/server.ts`

1. The core (`default`) becomes REST at `{CORE_URL}{core.paths.transaction}` when `DATA_SOURCE=rest`.
2. Microservices keep `SERVICE_<NAME>_URL`, now holding each service's **base URL** (for example `http://172.18.18.70:8282/finxurm`). The BFF posts to the base URL + `core.paths.transaction` (`/transaction`), the same path as the core, with the core's login token as Bearer: microservices accept it. Update the example in `.env.example` (today `.../finxurm/inq`).
3. Leave `SERVICE_PROTOCOL` and the gRPC address check in `env-schema.ts` until Phase 8; nothing produces a gRPC service once `DATA_SOURCE=rest`.

### 4.2 Request builder: `src/lib/infra-grpc/rest-client.ts`

Add `toCoreRequest(envelope)`, the one place that knows the REST request shape.

**`context`**, the same for every request:

| Field | Value |
| --- | --- |
| `controlName` | `envelope.controlName` |
| `servicePath` | the service name; default for the core |
| `requestType` | `envelope.requestType` |
| `recordFunction` | `envelope.recordFunction` |
| `userId` | session user (`signOnName`) |
| `branchCode` | session branch (`JB9999` format) |
| `authLevel` | `envelope.authLevel` |
| `clientId` | `core.clientId` |
| `dateTime` | stamped now, ISO 8601 with offset. Check `nowIsoDateTime()` in `src/lib/core-utils/date.ts`; add an offset variant there if it returns UTC `Z`. |
| `ip` | `envelope.clientIp` |
| `idempotencyKey` | only on `PUT`, `DEL`, `REV` |

**`data`**, by request:

| Request | `data` |
| --- | --- |
| `GET` + `S` (read one record; and the live read once the core names it) | `{ recordId }` |
| `GET` + `L` | `{ queryData: { listMode, idQuery, perPage, curPage } }`, passed through from the payload |
| `GET` + `ID` | none, or `{ recordId }` when the operator typed a candidate ID |
| `GET` + `Q` | `{ inqType, perPage, curPage, queryData: [{ queryField, queryOperator, queryValue }] }`, built by the proxy in Phase 5 |
| `PUT` + `N` / `U` / `M` (save) and `PUT` + `H` (hold) | `{ recordId, record: <every field>, auditData: { recCurrNumber } }`. `auditData` is always sent, empty for a new record. |
| `PUT` + `A`, `DEL` + `D`, `REV` + `R` | `{ recordId }` |

### 4.3 Reading the reply: `src/lib/infra-grpc/rest-client.ts`

1. Change `restProcess(url, envelope, token)` to send `toCoreRequest(envelope)` and parse the reply with `coreReplySchema`.
2. Normalize: `idempotencyKey: null` becomes `""`, `errors: null` becomes `[]`, and `data` goes through `flattenCoreData` (Phase 1.5).
3. Keep the core's `statusCode` as it is, so a 401 still ends the session (Phase 3.3).
4. Keep `RestTransportError` for unreachable, timeout and non-envelope replies; use `core.timeoutMs`.

### 4.4 Dispatch: `src/lib/infra-grpc/dispatch.ts`

1. `static` → `mockDispatch(envelope)`, then `flattenCoreData` on its `data`, so the mock exercises the same flattening.
2. Otherwise → `restProcess(service.address, envelope, token)`. Remove the gRPC branch, `GrpcRequest`, and the financial / non-financial split: the core decides that now.
3. Delete `isFinancialRequest`. `scripts/` is type-checked too, so remove its use in `scripts/verify/verify-infra-grpc.ts` in the same step (lines 114, 216, 220). The full suite rewrite is Phase 7.
4. Keep `resolveCoreStatus` and the 503 for an unknown service.

### 4.5 Client IP in the envelope: `src/app/api/_lib/envelope.ts`

1. `buildGrpcEnvelope(session, body, clientIp)` sets `clientIp`.
2. Pass `getClientIp(req)` (`_lib/response.ts`) from `proxy/route.ts`, `session/route.ts` and `change-password/route.ts`.

### 4.6 Offline core: `mock/core/`

The mock answers the internal envelope with a REST-shaped reply, so the app runs offline exactly as it will against the core.

1. **`mock/core/index.ts`:** route on request type plus record function, not on the old request types:
   - `GET` + `S` → `handleSeeRecord`, which returns the copy to work on: the held draft if there is one, else the pending copy, else the live record, each with its `recStatus` (`HLD`, `UA`, `AU`). On a table without audit (`USERS`), the live record with no `auditData`.
   - `GET` + `L`: `RECORDS` → `handleRecordList` (honouring `perPage` and `curPage`), `IDS` → `handleSearchById`
   - `GET` + `ID` → `handleNextId`
   - `GET` + `Q` → `handleInquiry`
   - `PUT` + `N` / `U` / `M` / `A` / `H`, `DEL` + `D`, `REV` + `R` → `handleMutation`
   - The menu is `GET` + `S` on `MENU.TREE` record `MENU.ONE`, and form config is `GET` + `S` on `CONFIG.FORM`, both through `handleSeeRecord`. Remove the `GUM`, `GFC` and `CPW` branches.
2. **`mock/core/response-factory.ts`:** replace `toGrpcResponse` with a core-reply builder that wraps the existing table rows in the shape of the `rest/` samples: fields under `record`, `records: [{ recordId, record }]` for lists, `recordIds` for `IDS`. The tables in `mock/db` stay the data.
3. **`mock/core/handlers/mutation-handlers.ts`:** `N` refuses an existing ID, `U` refuses a missing one, `M` does either. Every save replaces the whole record and adds 1 to `recCurrNumber`. `H` stores the whole draft as the held copy, with status `HLD`, without touching the live record.
4. **Audit both ways:** keep `auditData` on some mock tables and leave it off `USERS`, so you can test screens with and without audit.
5. **`mock/core/handlers/query-handlers.ts` and `inquiry-handlers.ts`:** read `queryData` (list) and `queryData[]` (inquiry, lowercase operators) in the new shapes.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:config`, `pnpm verify:redis` should pass.
- Expected to fail until Phase 7: `verify:grpc`, `verify:mock`, `verify:parsers`.
- Offline: login and logout still work.

**Done when:** `dispatch` sends REST only, the mock answers in REST shape, and both replies come back flat.

## Phase 5: BFF API routes

The routes under `src/app/api/` start enforcing the new vocabulary: only allowed request and function pairs get through, rights are checked 1:1, inquiries go out as `GET` + `Q`, Four-Eyes keeps working on the new requests, and the proxy's own reads never act on a pending config.

### 5.1 Allowed pairs: `src/lib/data-schemas/common-schema.ts`

In `cbsWirePayloadSchema`, replace the "known request type" check with one table of allowed pairs, so a crafted request can't send something the core doesn't serve:

| Request type | Allowed record functions |
| --- | --- |
| `GET` | `S` (read one record), `L`, `ID`, `Q` (and the live read once the core names it) |
| `PUT` | `N`, `U`, `M` (save), `H` (hold), `A` (authorize) |
| `DEL` | `D` |
| `REV` | `R` |

Any other pair, including every old request type and `GET` + `I` / `A` / `R` / `D` / `H`, is refused with 400. The old types are deleted from `src/types/protocol.ts` in Phase 8.

### 5.2 Rights, 1:1: `src/lib/cbs-access/accessibility.ts`

1. Set `CBS_CONTROLLED_FUNCTIONS = Object.values(CbsRecordFunction)` in `src/types/access.ts` (moved here from Phase 1), so `S`, `L`, `ID`, `Q`, `N`, `U`, `M` are each checked.
2. `REQUEST_TYPE_RIGHTS` keeps only `DEL` → `D` and `REV` → `R`. Remove the `AUT`, `AMC`, `TRV`, `HLD` entries.
3. `requiredRights` = the function sent, plus the one the request type implies. Remove the "a mutation with no function needs `I`" fallback: 5.1 already refuses a `PUT` without a function.
4. `isAuthorizeRequest` = `PUT` + `A`. `isReverseRequest` = `REV` + `R`.
5. `verifyZeroAuthAccess` doesn't change: a level-0 save still needs `A`.

### 5.3 Config save checks: `src/app/api/proxy/route.ts`

1. `SAVE_DATA_SCHEMAS` is keyed by what the request does and the control:
   - a save (`PUT` + `N` / `U` / `M`) on `MODEL.CONFIG`, `CONFIG.FORM`, `INQUIRY` → the save schemas (`modelConfigSaveSchema`, `formConfigSave`, `inquiryConfigSaveSchema`)
   - a hold (`PUT` + `H`) on the same three → the lenient read schemas, as the `HLD:*` keys do today (`modelConfigRecordSchema`, `formConfigHold`, `inquiryConfigRecordSchema`)

   Remove the `SMC` and `SFC` keys; the `HLD:*` keys become the hold keys.
2. `saveDataSchemaFor` applies only to `PUT` + `N` / `U` / `M` / `H`. `actsOnStoredRecord` (`_lib/record-guards.ts`) stays `A`, `D`, `R`: those forward no data.
3. Saves and holds forward the whole record. `withoutClientAudit` keeps only `recCurrNumber`, under `auditData`, and always sends the block, as today.

### 5.4 Decoding replies: `decodeResponse` in `src/app/api/proxy/route.ts`

1. Remove `decodeProtobufValue`: the transport already returns flat JSON. Keep `normalizeAuditTimes`.
2. The inquiry branch triggers on `GET` + `Q` instead of `INQ`.
3. The core sends no total count, so change `InquiryResult` (`src/lib/data-schemas/inquiry-config-schema.ts` line 245) from `{ rows, total }` to `{ rows, hasMore }`, where `hasMore` is true when a full page came back. Remove `extractInquiryTotal`. Phase 6 updates the screen that shows it.

### 5.5 Running an inquiry: `src/app/api/_lib/inquiry.ts`

The flow stays: the browser sends the inquiry ID and filter values; the proxy reads the saved inquiry and builds the search.

1. Trigger on `GET` + `Q` with `recordId` = the inquiry ID.
2. Read the definition with the live read (interim: `GET` + `S` on `INQUIRY`, refused with 409 when `isPendingCopy`). A pending definition must never decide the controller, the fixed selection or the branch pin.
3. Build the search envelope: `GET` + `Q` on `INQInfo.controllerName`, `servicePath` from `inqServicePath`, `recordId` empty, and `data`:
   - `inqType`: `INQInfo.inqType`
   - `perPage`: `inquiryPageSize(info)`
   - `curPage`: from the browser, default 1
   - `queryData`: each criterion from `composeInquiryQuery`, mapped as `selectFieldName` → `queryField`, `selectFieldOperator` in lowercase → `queryOperator` (`EQ` → `eq`), `selectFieldValue` → `queryValue`. Drop `selectFieldType`.
4. Fixed selection and the branch pin still come only from the saved definition, as today.
5. Do the key mapping and the lowercasing in `src/lib/cbs-inquiry-spec/criteria-mapper.ts` (`composeInquiryQuery` returns the core shape), so `verify:inquiry` can test it.

### 5.6 Four-Eyes and the model check: `src/app/api/_lib/record-guards.ts`

1. `readOf` always reads with `GET` + `S`. Remove the `GMC` case for `MODEL.CONFIG`.
2. `verifyFourEyes` keeps its logic, now on one read: `GET` + `S` returns the copy the action works on (the pending copy for an authorize or reject, the live record for a reverse). It refuses the maker (403) and a record with no maker (409). That's "Four-Eyes always on": without audit data, authorize and reverse stay refused.
3. `verifySavedModel`: a model save is `PUT` + `N` / `U` / `M` on `MODEL.CONFIG`. Remove the `SMC` case. It reads the saved model with the live read (interim: refused when `isPendingCopy`).
4. `extractRecordInputter` (`src/lib/data-parsers/protobuf-decoder.ts`) works on the flat record as it is.

### 5.7 Cache: `src/lib/infra-redis/cache.ts`

1. `resolveCacheDescriptor`: nothing with `L`, `Q` or a mutation is cached. Remove the `INQ`, `SBI`, `GRL` checks; only `GET` + `S` on spec tables is cached, as today.
2. Never cache a pending copy: skip the write when `isPendingCopy(reply)`, so one designer's unauthorized change is never served to every operator. Once the core has the live read, cache that read instead.
3. `autoInvalidateOnMutation`: remove the `GNI` early return; `GET` is never a mutation. Authorize and reverse on a spec table also invalidate, as today.

### 5.8 Branch switch: `src/app/api/session/route.ts`

1. `resolveBranchName` becomes a branch check: the live read on `BRANCH` with `recordId` = the branch code (interim: `GET` + `S`, a pending branch refused). Success means the branch exists.
2. Take the name from the record if the core sends one, otherwise `""` (branch name isn't needed).

### 5.9 Change password: `src/app/api/change-password/route.ts`

Until the core has a password change, answer 501 "Password change is not available yet" right after the session check, and send nothing to the core. With `initLogin` always `false`, nobody is forced into it.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:access`, `pnpm verify:schemas`, `pnpm verify:inquiry`, `pnpm verify:redis`: update the cases for the new pairs, rights, criteria shape, `InquiryResult` and the pending-copy cache rule (Phase 7 lists them). The layer check, `pnpm verify:layers`, must pass.

**Done when:** the proxy accepts only the new pairs, checks one right per function, sends inquiries as `GET` + `Q`, and never builds on or caches a pending config.

## Phase 6: Frontend

The browser side switches to the three form modes and the new requests: screen modes, action rules from status, payload factories, new versus loaded records, whole-record saves, Hold as `PUT` + `H`, and paging without a total. At the end of this phase the app works end to end again, offline and against the core.

Do 6.1 to 6.3 first, as one unit: they change the mode type, and `pnpm typecheck` lists every caller that still compares a mode to a function letter (about 50 files today, most of them designer inspectors and form-engine fields).

### 6.1 Screen modes: `IDLE`, `VIEW`, `EDIT`

1. **Type:** in `src/types/screen.ts`, `CBS_SCREEN_MODES = ["IDLE", "VIEW", "EDIT"]`, named constants `CBS_IDLE_MODE`, `CBS_VIEW_MODE`, `CBS_EDIT_MODE`, and `type CbsScreenMode` from them. Inquiry keeps `CBS_INQUIRY_STEP` (`SELECTION`, `RESULTS`) as it is.
2. **One question per caller:** replace every `mode === CbsRecordFunction.X` with what the caller means. `isRecordEditable(mode)` (`record-guard.ts`) becomes `mode === CBS_EDIT_MODE`, and form-engine fields and designer inspectors call it instead of comparing letters. The designers' `mode={disabled ? SEE : INPUT}` props become `VIEW` / `EDIT`.
3. **Typed commands:** in `src/lib/cbs-command/handlers/form-handler.ts`, a record ID with `I` opens `EDIT`; with no letter, or with `S`, `A`, `D`, `R`, `H` or `L`, it opens `VIEW`; with no record ID, `IDLE`. `inquiry-handler.ts` opens records in `VIEW`. `use-command-guide.ts` and `CBS_FUNCTION_DEFINITIONS` describe the letters as "open for editing" (`I`) and "open for viewing" (the rest). `ID`, `Q`, `N`, `U`, `M` are not letters a command accepts.
4. **Stored tabs and popup URLs, mapped once:** add `toScreenMode(raw)` in `src/lib/cbs-screen/persistence.ts`: `IDLE`, `VIEW`, `EDIT` stay; `I` and `H` become `EDIT`; `S`, `A`, `D`, `R`, `L` become `VIEW`; anything else `IDLE`. Use it in `resolveInitialScreenMode`, in `popupSearchParamsSchema.mode` and `dockTabPayloadSchema.screenMode` (`screen-params-schema.ts`, as a `z.preprocess` before the enum), and in `src/components/layout/tabs/utils.ts`. This crosses the persisted-data compatibility boundary on purpose; the mapping is the migration.
5. **Remove `I` from `CbsRecordFunction`:** no button sends it any more (Commit sends `N` or `U`, Hold `H`), so the `I` right goes too. `CbsCommandLetter` keeps `"I"` as a command letter. The rights become `S L ID Q N U M H A D R`.
6. **One read:** remove `recordFunctionOfMode`. Every screen load sends `get(id)`, which is `GET` + `S` (6.4).

### 6.2 New or loaded record

The form records where its record came from once, when it loads, instead of guessing from missing audit data.

1. **State:** add `recordOrigin: "new" | "loaded" | null` to the form state hook in `src/features/operations/forms/hooks/use-form-state.ts`. Reset it to `null` when the form clears.
2. **Load** (`use-form-actions.ts`, around line 75): a record found sets `"loaded"`; not found in `EDIT` sets `"new"`.
3. **New ID** (`src/components/cbs-screen/hooks/use-record-lookup.ts`, `fetchNewRecordId`): an ID from `getNewId` sets `"new"` and opens `EDIT`.
4. **Save** (`use-form-mutations.ts`, around line 83): send the whole record (`values`) with `insert` when `"new"`, `update` when `"loaded"`.
5. **Delete the delta save:** remove `recordSaveData` from `src/lib/cbs-record/delta-engine.ts` and its export, and its case in `scripts/verify/verify-cbs-record.ts` (that suite is type-checked). The dirty-state functions stay; they still drive the unsaved-changes prompt.

### 6.3 Buttons from state, status, rights and Four-Eyes: `record-guard.ts` and `action-bar.ts`

1. **`resolveRecordStatus(audit, origin)`:** a status the core sent is used as it is; origin `new` → `NEW`; an authorizer with no status → `AU`; otherwise `""` (unknown). The "empty status in Authorize mode → `UA`" rule goes, with the Authorize mode.
2. **Which buttons each state shows** (`resolveCbsActionBar`):

   | State | Buttons |
   | --- | --- |
   | `IDLE` | Load (→ `VIEW`), Edit (→ `EDIT`), Find, New ID |
   | `VIEW` | Edit, Authorize, Reject, Reverse, Delete |
   | `EDIT` | Commit, Validate, Hold, Cancel |

   The idle "perform action" (wrench) button, which chose an `A` / `D` / `R` mode, goes: `VIEW` shows those actions itself.
3. **Which of them are enabled** (`evaluateCbsAccess`), the current status rules without the mode condition:

   | Button | Sends | Right | Enabled when |
   | --- | --- | --- | --- |
   | Load / Edit from `IDLE` | `GET` + `S` | `S` | a record ID is entered |
   | Find | `GET` + `L` | `L` | always |
   | New ID | `GET` + `ID` | `ID` | always |
   | Edit (`VIEW` → `EDIT`) | none | `U` | a loaded record, status not `NEW` |
   | Commit | `PUT` + `N` / `U` | `N` (new) or `U` (loaded) | in `EDIT` |
   | Hold | `PUT` + `H` | `H` | in `EDIT`, status not `AU` |
   | Authorize | `PUT` + `A` | `A` | status `UA`, user is not the maker |
   | Reject | `REV` + `R` | `R` | status `UA`, user is not the maker |
   | Reverse | `REV` + `R` | `R` | status `AU`, user is not the maker |
   | Delete | `DEL` + `D` | `D` | status `UA` or `AU` (the maker withdrawing their own `UA` included) |

   A record that names no maker disables Authorize, Reject and Reverse, with the reason "The record names no maker" in the tooltip, to match the proxy. An unknown status (`""`) disables everything but Edit. Delete, Reverse and Reject keep a confirmation step; add one where a screen lacks it, since they no longer sit behind a mode the operator chose on purpose.
4. Pass the origin from the form to `resolveRecordStatus` everywhere it's called (the action bar, the audit panel in `audit-container.tsx`).
5. **Inquiry row actions** (`inquiry-row-actions.tsx`) keep running their saved `cmdFor` commands; the icon still follows the letter in the template (`A` shows the authorize icon), and the screen opens in `VIEW` where the rules above apply.

### 6.4 Payload factories: `src/lib/cbs-client/payloads/base-model.ts`

Replace the methods with ones named after what the core does:

| Method | Sends | Replaces |
| --- | --- | --- |
| `get(id)` | `GET` + `S` | `get` with a mode's function |
| `list({ perPage, curPage, idQuery })` | `GET` + `L`, `data.queryData { listMode: RECORDS, ... }` | `list` (`GRL`) |
| `searchIds({ recordId })` | `GET` + `L`, `queryData { listMode: IDS, idQuery: recordId }` | `searchIds` (`SBI`) |
| `getNewId({ recordId })` | `GET` + `ID` | `getNewId` (`GNI`) |
| `insert(data, { recordId })` | `PUT` + `N` | `save` |
| `update(data, { recordId })` | `PUT` + `U` | `save` |
| `upsert(data, { recordId })` | `PUT` + `M` | add only when a screen needs it |
| `hold(id, data)` | `PUT` + `H`, the whole draft | `hold` (`HLD`) |
| `authorize(id)` | `PUT` + `A` | `AUT` |
| `delete(id)` | `DEL` + `D` | `PUT` + `D` |
| `reverse(id)` | `REV` + `R` | `REV` |

Remove `save`. Add `getLive(id)` only when the core names the live read. Then, in the same unit:

1. `form-config.ts` and `model-config.ts`: delete the `GFC`/`SFC` and `GMC`/`SMC`/`AMC` overrides. Each becomes a plain `createModelPayloads(...)`, which can move into `system-directories.ts` beside the other fixed tables.
2. `menu-tree.ts`: `get()` with no ID becomes `GET` + `S` on `MENU.TREE` with `recordId` = `CBS_MAIN_MENU_ID`, a new constant `"MENU.ONE"` next to `CbsControlTable` in `src/types/protocol.ts`. Remove `GUM`.
3. `inquiry.ts`: `executeQuery` sends `GET` + `Q`, `recordId` = the inquiry ID, `data { queryString, curPage }`. The proxy builds the rest (Phase 5.5).
4. `src/lib/cbs-client/queries/lookups.ts`: the branch, menu, control and model lookups call `list({ perPage: clientConfig.lookupPageSize, curPage: 1 })`. When the reply holds exactly `perPage` rows, log a warning with `logger` (the list may be cut off). Branches are 930 rows today.

### 6.5 Hold sends `PUT` + `H`

On `infra/rest` the Hold button, `handleHold`, `onHold` and the F6 hotkey already exist; only the request changes.

1. `use-form-mutations.ts`, `handleHold`: send `cbs.model(code).hold(targetId, values)` (whole draft). It keeps the record on screen afterwards, as today.
2. Designers: the `hold` branches in `use-fc-actions.ts`, `use-mc-actions.ts` and `use-ic-actions.ts` use the new `hold()`. Config holds pass the proxy's lenient read schema (Phase 5.3).
3. A held record is reopened like any other: `GET` + `S` returns the draft with status `HLD`, and Edit continues it.
4. Keep the `HLD` record status: the core marks a held record with it.

### 6.6 Inquiry paging: `src/components/cbs-inquiry-engine/`

1. `run-inquiry.ts` reads `{ rows, hasMore }` (Phase 5.4).
2. `hooks/use-inquiry-runner.ts` (lines 52 to 57): replace "Matched N records" and "first N of total" with "Page N", and offer Next while `hasMore` is true. A Next that brings back no rows says "No more records" and stays on the last page.

### 6.7 Designer screens: insert or update

Each designer already knows whether its record is new:

| Screen | File | Knows "new" from |
| --- | --- | --- |
| Form Design | `features/system/form-config/hooks/use-fc-actions.ts` | `isNew` from the form read |
| Model Config | `features/system/model-config/hooks/use-mc-actions.ts` | its load: not found = new |
| Inquiry Config | `features/system/inquiry-config/hooks/use-ic-actions.ts` | `use-inquiry-config.ts` line 99, `notFound` |
| Menu Designer | `features/system/menu-designer/hooks/use-md-actions.ts` | its load in `use-menu-designer.ts` |

Replace each `save(...)` with `insert(...)` or `update(...)` from that flag. Designers read with `get(id)` (`GET` + `S`): they edit the copy the core returns, pending or held included.

### 6.8 Form and model read separately

`GFC` is gone, so an operational form reads its layout and its model in two calls.

1. `src/lib/cbs-client/queries/schemas.ts`, `formConfigSchema`: read `CONFIG.FORM` with the form ID, then the model on `MODEL.CONFIG` (reuse the existing model query, so the model is cached once). The model ID is the part of the form ID before the comma (ACCOUNT,1.0.0 reads model ACCOUNT).
2. These runtime reads, and the menu read, use the live read (interim: `GET` + `S`, and the query fails with "\<form\> has a change waiting for authorization" when `isPendingCopy`). An operator never runs an unauthorized layout.
3. `src/lib/data-parsers/form-config-parser.ts`: replace `parseGfcResponse(raw)` with `parseFormConfig(modelRecord, formRecord)`. It keeps the same checks and repairs; it just no longer splits one record into two.
4. `src/features/system/form-config/hooks/use-form-config.ts` (Form Design) reads the same two records with `get(id)`. A form record that doesn't exist yet means a new layout.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:client`, `pnpm verify:record`, `pnpm verify:screen`, `pnpm verify:access`, `pnpm verify:command`, `pnpm verify:layers`
- `pnpm knip`: the removed mode helpers, the wrench action and `recordFunctionOfMode` leave nothing unused behind.
- Offline (`DATA_SOURCE=static`), walk through:
  1. Log in; the menu loads, and the branch switcher lists every branch.
  2. `CUSTOMER I` then New ID: the form opens in `EDIT`, and Commit sends `PUT` + `N`.
  3. `CUSTOMER I <id>` on the same record: Commit sends `PUT` + `U` with every field.
  4. `CUSTOMER A <id>`: the form opens in `VIEW`.
  5. Hold a record: it sends `PUT` + `H`; reopening it shows status `HLD`, and Edit continues the draft.
  6. Open the pending record in `VIEW` as another user: Authorize sends `PUT` + `A`, Reject `REV` + `R`. As the maker: Authorize and Reject are disabled, Delete is enabled.
  7. On a table without audit data (`USERS`): Authorize, Reject and Reverse are disabled with the "no maker" reason.
  8. A tab saved in the old `A` mode, and a popup URL with `mode=I`, reopen in `VIEW` and `EDIT`.
  9. Run an inquiry: filters go out with lowercase operators, and Next appears while full pages come back.
  10. Open Form Design and Model Config; save and hold both. With a form held, operators running that form still get the live layout, or the clear refusal under the interim rule.
- Against the live core (`DATA_SOURCE=rest`): repeat steps 1 to 5 and 9.

**Done when:** forms have three modes, every screen works offline, and the core walk-through passes.

## Phase 7: Verify scripts

The suites in `scripts/verify/` are updated to test the REST shapes, so `pnpm verify:all` is green again. Run each with `pnpm exec tsx scripts/verify/<file>.ts` while you work on it. Earlier phases only removed lines that would no longer compile; this phase rewrites the cases. No check is weakened: every security case (rights, Four-Eyes, pairs, audit stripping) keeps an equal or stricter case.

| Suite | File | Cases to change or add |
| --- | --- | --- |
| `verify:schemas` | `verify-data-schemas.ts` | Allowed pairs accepted (`GET` + `S`/`L`/`ID`/`Q`, `PUT` + `N`/`U`/`M`/`H`/`A`, `DEL` + `D`, `REV` + `R`); old request types and wrong pairs (`GET` + `A`, `GET` + `H`, `PUT` + `D`, `DEL` + `R`, `PUT` with no function) refused. `coreReplySchema` accepts `idempotencyKey: null` and `errors: null`. The login data schema drops extra fields. `InquiryResult` is `{ rows, hasMore }`. Stored and URL modes map to `VIEW` / `EDIT`. |
| `verify:parsers` | `verify-data-parsers.ts` | `parseAuthWirePayload` on `rest/auth.json`: `signOnName` becomes `userId`, `txnDate` read from `data.user`, all rights by default, `isActive: false` throws. `flattenCoreData` for one record, a list, `recordIds`, a record with and without `auditData`. `isPendingCopy` for `UA`, `HLD`, `AU` and no audit. `parseFormConfig(model, form)` replaces the `parseGfcResponse` cases. |
| `verify:access` | `verify-cbs-access.ts` | One right per function: `ID`, `N`, `U`, `Q`, `L`, `H` each allowed or refused on its own; no `I` right left. `DEL` needs `D`, `REV` needs `R`. The 6.3 table, row by row: Authorize and Reject only on `UA`, Reverse only on `AU`, Delete on `UA` / `AU`, the maker refused Authorize, Reject and Reverse but allowed Delete; no maker disables Authorize, Reject and Reverse; unknown status disables all but Edit. `resolveRecordStatus` with origin `new` and with a loaded record that has no audit. |
| `verify:client` | `verify-cbs-client.ts` | Every factory method from Phase 6.4 sends its exact request type, function and `data` (`get` is `GET` + `S`, `queryData` for lists and ID search, `PUT` + `H` with the whole draft for hold). No `save`. The menu reads `MENU.ONE`. Lookups send `perPage` = `lookupPageSize`. |
| `verify:record` | `verify-cbs-record.ts` | Remove the `recordSaveData` section; dirty-state cases stay. |
| `verify:inquiry` | `verify-cbs-inquiry-spec.ts` | `composeInquiryQuery` returns `queryField`, `queryOperator` (lowercase), `queryValue`; fixed selection and the branch pin are still added. |
| `verify:grpc` | `verify-infra-grpc.ts` | Becomes the REST transport suite (renamed in Phase 8): `toCoreRequest` builds `context` and `data` per request (Phase 4.2 tables), `servicePath` is `default` for the core, `idempotencyKey` only on mutations, `ip` and `dateTime` present, saves and holds carry `auditData`; microservices are called at base URL + `/transaction`; replies normalized; 503 for an unknown service; static mode goes through the mock. |
| `verify:mock` | `verify-mock-core.ts` | The offline core on the new pairs: `GET` + `S` returns held, then pending, then live, each with its status; `N` refuses an existing ID, `U` a missing one, every save adds 1 to `recCurrNumber`, `H` stores a held draft without touching the live record, replies are REST-shaped (`record`, `records`, `recordIds`), tables with and without audit, lists honour `perPage`. |
| `verify:config` | `verify-core-config.ts` | `DATA_SOURCE=rest` needs `CORE_URL`; `SERVICE_<NAME>_URL` must be an http(s) base URL; `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` defaults to 1000. |
| `verify:redis` | `verify-infra-redis.ts` | Session TTL follows `idleTimeoutMinutes`; nothing with `L`, `Q` or `H` is cached; a pending spec copy is never cached. |
| `verify:screen` | `verify-cbs-screen.ts` | Each state shows its buttons (6.3 table); Hold enabled with the `H` right and disabled without it; Commit needs `N` or `U` from the origin; `toScreenMode` maps every old letter. |
| `verify:command` | `verify-cbs-command.ts` | `I` with an ID opens `EDIT`; no letter, `S`, `A`, `D`, `R`, `H`, `L` open `VIEW`; no ID opens `IDLE`; `ID`, `Q`, `N`, `U`, `M` are refused as letters. |
| `verify:utils`, `verify:logger`, `verify:layers` |  | Should pass unchanged. Add a `verify:utils` case if Phase 4.2 added a date-with-offset helper. |
| `verify:api` | `verify-api-live.ts` | Runs against the live core with `DATA_SOURCE=rest` and the dev server: login, read, list, ID search, new ID, insert, update, hold, inquiry, logout. The core at `172.18.18.66` is reachable from the dev machine. |

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all` all green.
- `pnpm verify:api` against the core at `172.18.18.66`.

**Done when:** every suite passes, and the live suite passes against the core.

## Phase 8: Cleanup, from gRPC to REST

Everything left of gRPC goes, and the remaining names change to REST ones. Nothing behaves differently after this phase; it only removes and renames.

### 8.1 Delete

1. `src/lib/infra-grpc/client.ts` and `src/lib/infra-grpc/generated/`.
2. `proto/` and `scripts/tools/proto-gen.ts`.
3. Packages: `pnpm remove @grpc/grpc-js @bufbuild/protobuf ts-proto`. Remove the `proto:gen` script from `package.json`.
4. From `src/types/protocol.ts`: every request type except `GET`, `PUT`, `DEL`, `REV`. `CBS_MUTATION_REQUEST_TYPES` becomes those three writes. `pnpm typecheck` then shows any caller still using an old one; there should be none.
5. `decodeProtobufValue` in `src/lib/data-parsers/protobuf-decoder.ts`. Move what's still used (`unwrapRecordsPayload`, `extractRecordInputter`) into `core-record-parser.ts` and delete the file.
6. From the mock: the `GrpcResponse` and `LoginRequest` imports and any handler nothing calls.
7. `serverConfig.grpc` and `SERVICE_PROTOCOL` in `src/lib/core-config/server.ts`; the `host:port` address check in `env-schema.ts`.

### 8.2 Rename

| Old | New | Where |
| --- | --- | --- |
| `src/lib/infra-grpc/` | `src/lib/infra-core/` | folder, every `@/lib/infra-grpc` import, `LAYERS` and `SEALED_DIRS` in `scripts/verify/verify-layers.ts` (lines 10, 25, 51) |
| `GrpcEnvelope`, `grpcEnvelopeSchema` | `CoreEnvelope`, `coreEnvelopeSchema` | `common-schema.ts` and every user |
| `buildGrpcEnvelope` | `buildCoreEnvelope` | `src/app/api/_lib/envelope.ts` and the three routes |
| `grpcLogger` (`"GRPC"`) | `coreLogger` (`"CORE"`) | `dispatch.ts` |
| `scripts/verify/verify-infra-grpc.ts`, `verify:grpc` | `verify-infra-core.ts`, `verify:core` | file, `package.json`, `verify-all.ts` |

### 8.3 Settings

1. Remove `GRPC_HOST`, `GRPC_USE_TLS`, `GRPC_TIMEOUT_MS`, `GRPC_FINANCIAL_TRANSACTION_TYPES` from `env-schema.ts` and `.env.example`. Remove `"grpc"` from `DATA_SOURCE`.
2. **Production `.env`, a one-time edit, no aliases:** delete the four `GRPC_*` lines, set `DATA_SOURCE=rest`, add `CORE_URL` and `CORE_TIMEOUT_MS`, and check every `SERVICE_<NAME>_URL` is the service's http(s) base URL, without /transaction. Do it in the same deploy as this phase.

### 8.4 Documentation

Update every file that describes gRPC or the old modes:

- `AGENTS.md`: the request path, runtime switches (`DATA_SOURCE=rest`), the commands table (`proto:gen` and `verify:grpc` go, `verify:core` comes), "never gRPC or Redis" in the opening line, and the RIDASHL entry in the architecture map (rights `S L ID Q N U M H A D R`; form modes `IDLE` / `VIEW` / `EDIT`).
- `docs/devs/`: `PRODUCTION_OPERATIONS.md`, `PROJECT_ROADMAP.md`, `PROJECT_TREE.md`, `MODEL_AND_FORM_CONFIG.md` (GFC is gone), `README.md`, `ARCHITECTURE_AUDIT_CHECKLIST.md`, `MASTER_AUDIT_RUNBOOK.md`.
- `docs/manual/`: the three form modes and the `I` shortcut, Hold, password change and inquiry totals.
- Unit READMEs: `src/lib/infra-core/README.md` (rewritten), `core-config`, `data-parsers`, `cbs-inquiry-spec`, `cbs-screen` (modes and `toScreenMode`), `cbs-access` (rights 1:1, the 6.3 button table), `mock/core/README.md`.
- **Extension checklists**, so the system grows without a plan like this one:
  - a new record function (`cbs-access` README): add it to `CbsRecordFunction`, to the allowed-pairs table (5.1), to the factory (6.4) and to a row of the button table (6.3); its right exists by itself, 1:1.
  - a new kind of screen (`cbs-screen` README): it declares its own states, as forms and inquiries do; it never borrows record function letters.
  - a new microservice (`PRODUCTION_OPERATIONS.md`, already there): one `SERVICE_<NAME>_URL` base URL; no code change.

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all`, `pnpm knip` (no unused files, exports or packages), `pnpm deprecated`.
- Search for leftovers: `grpc`, `protobuf`, `proto`, `GNI`, `GRL`, `SBI`, `GFC`, `GMC`, `SMC`, `SFC`, `GUM`, `HLD`, `INQ`, `AUT`, `recordFunctionOfMode`, `CbsRecordFunction.INPUT`. Only intended hits remain (for example the `HLD` record status).
- `pnpm build`, then `pnpm start` with the production-style `.env`.

**Done when:** no gRPC code, package, setting or doc remains, and every gate is green.

## Answers to the open questions

Every question raised while planning is answered except the two in [Waiting on the core](#waiting-on-the-core). Password change is the one feature left for later.

| Question | Answer | Used in |
| --- | --- | --- |
| Where `txnDate` sits in the login reply | `data.user.txnDate`, as in `rest/auth.json` | Phase 2 |
| Where the loaded `recCurrNumber` goes in a save | `data.auditData { recCurrNumber }` beside `record`, empty for a new record. The proxy drops every other audit field the browser sends, so a maker can't be faked. | Phases 4.2, 5.3 |
| `context.servicePath` for the core | `default` | Phase 4.2 |
| Microservice token and URL | The core's login token; each `SERVICE_<NAME>_URL` is a base URL, and the BFF adds `/transaction` | Phase 4.1 |
| Inquiry operator case | lowercase (`eq`) | Phase 5.5 |
| Screen modes | Screen states, owned by each kind of screen: a form has `IDLE`, `VIEW`, `EDIT`; an inquiry `SELECTION`, `RESULTS` | Phase 6.1 |
| Typed command letters | `I` opens `EDIT`; no letter or any other letter opens `VIEW`; stored tabs and URLs mapped once | Phase 6.1 |
| Which copy a read returns | The core decides: `GET` + `S` returns the copy to work on, with its status. Runtime config and proxy checks need the live read (waiting on the core; interim rule refuses a pending copy) | Phases 5.5 to 5.8, 6.8 |
| The `I` right | Gone: Commit needs `N` or `U`, Hold `H` | Phase 6.1 |
| The fixed menu | `MENU.TREE` record `MENU.ONE` | Phase 6.4 |
| How a lookup gets every row | `perPage` = `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000), `curPage: 1`, warning on a full page | Phases 1.6, 6.4 |
| Form and model | Read separately; the model ID is the part of the form ID before the comma; `CONFIG.FORM` holds the layout | Phase 6.8 |
| Live core for `verify:api` | Reachable from the dev machine | Phase 7 |
| Hold | `PUT` + `H` with the whole draft; needs the `H` right; reopened with `GET` + `S`, status `HLD` | Phases 4 to 7 |
| Change password | `/api/change-password` answers 501 until the core provides it | Phase 5.9 |
