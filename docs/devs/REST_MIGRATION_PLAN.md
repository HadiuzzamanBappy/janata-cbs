# Janata CBS: gRPC to REST migration plan (infra/rest)

> [!NOTE]
> Final plan for moving the workbench from the gRPC core to the REST core on the `infra/rest` branch, finalized on 2026-12-08: the record decides, audit data is optional, and each rule has one owner. Only the three questions in [Waiting on the core](#waiting-on-the-core) are open, and none of them blocks the work. Delete this page in Phase 8, once the permanent docs describe REST.

> [!TIP]
> **Progress (update when a phase is committed).** Done: Phase 0 (baseline), Phase 1 (`d1d317b6`), Phase 2 (`dc06fa70`), Phase 3 (`d74d50fb`), Phase 4 (`f1f72941`). **Phase 5 built, awaiting the owner's review.** Standing decisions: the mock core is out of scope (below); the session `userId` is `data.user.signOnName` until the core sends `data.userId` (Phase 2 field table); every user has all rights until login sends them. Working rules: one phase per request, the owner reviews each phase before the next, nothing is committed without the owner's yes (`AGENTS.md` §0). Every difference from the plan gets a row in [Deviations from the plan](#deviations-from-the-plan). Local setup: `.env.local` on `DATA_SOURCE=rest` with `CORE_URL` (Phase 0 step 5); it isn't in git.

> [!IMPORTANT]
> **The mock core is out of scope (owner decision, 2026-12-09).** The plan targets the live core only, and every check runs against it. `mock/`, `DATA_SOURCE=static` and its gRPC-side wiring (`mockDispatch`, `isStaticMode`) are left as they were at the Phase 1 commit; nothing in the REST path calls them, and `verify:mock` keeps testing the unchanged mock. The owner decides the mock's future before Phase 8, which deletes the old request types the mock still uses (8.1 step 4).

The migration runs in 9 phases on `infra/rest`, one layer at a time, from the wire contract up to the screens, then the test scripts, then a cleanup that removes gRPC. Each phase lists the files to change, the steps in order, and how to check it before moving on.

## Ground rules

### Design principles

Every phase applies these four. They keep the system central, simple to maintain and easy to extend after the migration.

1. **The app sends, the core decides.** A button sends one record function. The core decides whether it is allowed and answers; the app shows the answer and re-reads the record. Before sending, the app checks only what the browser can't be trusted with: the session, the user's rights and Four-Eyes. It never copies a core rule, and never works anything out from the letter typed.
2. **Audit data is optional, never guessed.** When `auditData` comes, the app shows it and Four-Eyes uses the maker. When it is missing, `null` or empty, it counts as no audit: the status is unknown and there is no maker, so Authorize and Reverse are off (Four-Eyes fails closed). Nothing fills a status or a maker in from another field.
3. **One owner per concern.** Each rule lives in one place, and everything else reads it (`infra-grpc` becomes `infra-core` in Phase 8):

   | Concern                                                                           | Owner                                                                                                                                                                    | Phase         |
   | --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------- |
   | What may be sent: request type and record function pairs                          | `CBS_REQUEST_PAIRS`, `src/types/protocol.ts`                                                                                                                             | 1.3           |
   | The REST reply shape, and cleaning up audit data                                  | `flattenCoreData`, `src/lib/data-parsers/core-record-parser.ts`                                                                                                          | 1.5           |
   | The REST request body                                                             | `toCoreRequest`, `src/lib/infra-grpc/rest-client.ts`                                                                                                                     | 4.2           |
   | Sending to the core: one function for every call                                  | `sendToCore`, `src/lib/infra-grpc/rest-client.ts`                                                                                                                        | 2.3, 3.1, 4.3 |
   | Rights: the function sent, 1:1                                                    | `verifyUserRecordAccess`, `src/lib/cbs-access/accessibility.ts`                                                                                                          | 5.2           |
   | Four-Eyes, checked twice with the same rule                                       | `evaluateCbsAccess` (screen), `verifyFourEyes` (proxy)                                                                                                                   | 5.6, 6.3      |
   | A record's status, for display only                                               | `resolveRecordStatus`, `src/lib/cbs-access/record-guard.ts`                                                                                                              | 6.3           |
   | The buttons: the state that shows each, what it sends, the right it needs         | `RECORD_ACTIONS`, `src/lib/cbs-access/record-actions.ts`                                                                                                                 | 6.3           |
   | What a screen sends                                                               | the payload factories, `src/lib/cbs-client/payloads/`                                                                                                                    | 6.4           |
   | The record lifecycle: new or loaded, insert or update, re-read after every action | `resolveLoadedState`, `src/lib/cbs-record/record-lifecycle.ts` (the rule); `useRecordLifecycle`, `src/components/cbs-screen/hooks/use-record-lifecycle.ts` (the actions) | 6.2, 6.7      |

4. **Extend by adding a row, not a branch.** A new record function, button or microservice is a row in one of these tables or one setting, never a new `if` in a screen (checklists in Phase 8.4).

### Decisions this plan is built on

- **Transport:** every service is REST. The core is at `http://172.18.18.66:8080/finx` (`/auth/login`, `/auth/logout`, `/transaction`). Each microservice has its own base URL with the same `/transaction` path and the same request and response shape, and accepts the core's login token.
- **Request types:** `GET`, `PUT`, `DEL`, `REV`. Every other request type is dropped.
- **Record functions (core):** `S V I ID Q A A2 R C L H HR P AR N U M D`. The app sends `S L ID Q` (reads), `N U M H A` (writes), `D` and `R`. It sends `A` for authorize; the core decides the authorization level. No button sends `I` any more (see Phase 6.1).
- **Screen modes are screen states, not record functions.** Each kind of screen owns its states:
  - a form: `IDLE` (nothing loaded), `VIEW` (record loaded, read-only), `EDIT` (new or loaded record, editable)
  - an inquiry: `SELECTION`, `RESULTS` (as today, `CBS_INQUIRY_STEP`)
  - a future screen kind adds its own states.

  A state decides which buttons appear; rights and Four-Eyes decide which of them are enabled; each button sends one record function, and the core's answer decides the rest. The buttons live in one table, `RECORD_ACTIONS` (Phase 6.3).
- **Typed commands keep their letters, as shortcuts.** Opening a record needs the `S` right, whatever the letter. `I` asks for `EDIT`: the form loads the record first and enters `EDIT` when the user has the `U` right, otherwise it stays in `VIEW` and says why. A record ID with no letter, or with `S`, `A`, `D`, `R`, `H` or `L`, opens it in `VIEW`, so operator habits and the `cmdFor` templates in saved inquiries (`ACCOUNT S @ID`) keep working. An inquiry row button runs its command with the same check. Saved tabs and popup URLs store only `IDLE`, `VIEW` or `EDIT`; the app isn't live, so no old letters need mapping.
- **Reads: one `GET` + `S`, and the core decides which copy.** The core returns the copy to work on (an unauthorized copy, held or pending, else the live record) with its status. Which copy a screen gets, including the config operators run, is the core's decision: see [Waiting on the core](#waiting-on-the-core).
- **After every action, the form re-reads the record and stays on it**, showing what the core now holds (Phase 6.2).
- **Saves:** `PUT` + `N` for a new record, `PUT` + `U` for a loaded one, `PUT` + `M` only where create-or-replace is meant. Every save sends the whole record, with the loaded `recCurrNumber` in `data.auditData` beside `record` (empty `{}` for a new record; the core currently ignores `auditData` until optimistic locking/audit returns).
- **Hold:** `PUT` + `H` with the whole draft, the same body as a save. It needs the `H` right. A held record is reopened with `GET` + `S` like any other; the core returns the draft with status `HLD`.
- **Inquiry:** read the saved inquiry with `GET` + `S` on `INQUIRY`, then search with `GET` + `Q` on its controller. Filter operators go out lowercase (`eq`). The core sends no total count, so paging shows the page and offers Next while full pages come back.
- **Lookups** (branches, controls, menu catalog, model lists): `GET` + `L` with `perPage` = `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000) and `curPage: 1`. A warning is logged when a full page comes back.
- **Menu:** `GET` + `S` on `MENU.TREE`, record `MENU.ONE`: one menu for everyone for now. Later each role gets its own menu, read by the user's `roleId`; only the menu query changes. **Forms:** the layout (`CONFIG.FORM`) and its model (`MODEL.CONFIG`) are read separately.
- **Context values:** `servicePath` is `default` for the core and the service name for a microservice. `userId` is the session's `userId`: the login's `data.userId` (the core's user ID, also the token's subject) once the core sends it, and `data.user.signOnName` until then (Phase 2), `branchCode` the session branch (`JB9999`), `clientId` one value from settings, `ip` the operator's address, `dateTime` ISO 8601 with offset. `idempotencyKey` (UUIDv4) goes only on `PUT`, `DEL`, `REV`.
- **Rights:** one right per record function, no mapping: `S L ID Q N U M H A D R`. For now every user gets all of them, through one constant that is easy to replace. Later they come from the login reply's `data.userActivity.activities` (activity codes such as `DEVELOPER`), turned into rights in the login parser; nothing else changes.
- **Audit data is optional** (principle 2). `flattenCoreData` cleans it up once (Phase 1.5). Without it there is no maker, so Authorize and Reverse are off; every other button works, and the core answers.
- **Four-Eyes always stays on.** The UI disables Authorize and Reverse for the record's maker, and the proxy refuses the maker (403). A record that names no maker can't be authorized or reversed.
- **Change password:** `/api/change-password` answers 501 until the core provides it.
- **Browser routes keep their names:** `/api/login`, `/api/logout`, `/api/proxy`, `/api/session`, `/api/change-password`.

### Waiting on the core

Three things the core decides. The app adds no rule of its own while it waits: it sends, and acts on the reply. None of them blocks the work. Confirm them with the core team; audit data is not on the list, as it is optional by design (principle 2).

1. **Which copy a read returns.** For config that operators run (the menu, a form's layout and model, an inquiry definition, a branch), `GET` + `S` should return the authorized copy, so an unauthorized change never takes effect before a checker approves it. A designer editing that config gets the copy to work on. If the core needs a separate function for one of these, it becomes one more pair in `CBS_REQUEST_PAIRS` (1.3).
2. **At most one unauthorized copy per record.** A record has its live copy plus at most one unauthorized copy, either held (`HLD`) or pending (`UA`), as in a `$NAU` file. Then `GET` + `S` is never ambiguous, and Four-Eyes reads the right maker. If a held draft and a pending copy can both exist, Four-Eyes (5.6) must read the pending copy specifically.
3. **What `N` and `U` accept.** `N` for an ID that exists nowhere, `U` for one that exists, live or unauthorized, so a held draft that was never saved is committed with `U` (6.2). A refused save shows the core's message; nothing is retried behind the operator's back.

### How to follow it

1. **One phase at a time, in order.** Each phase only depends on the ones before it.
2. **New code gets its final REST name from the start.** Phases 1 to 7 rename nothing they don't have to; Phase 8 renames and deletes what is left of gRPC.
3. **After every phase:** `pnpm lint:fix` then `pnpm typecheck` must be clean. Run the `verify:*` suites the phase names. Some suites are expected to fail until Phase 7; each phase says which.
4. **Commit after each phase** with a one-line message such as `refactor(schemas):rest request types and record functions`.

## Phases at a glance

| Phase                            | Layer                    | Main files                                                                                                                                                                                                                                                            | Done when                                                                                                                           |
| -------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0. Preparation                   | —                        | `mock/db/.rawResponse/rest/` (reference samples)                                                                                                                                                                                                                      | baseline gates recorded, samples in place                                                                                           |
| 1. Request and response contract | types, schemas, settings | `src/types/{access,screen,protocol}.ts`, `data-schemas/common-schema.ts`, `env-schema.ts`, new `data-parsers/core-record-parser.ts`                                                                                                                                   | new vocabulary, the pairs table and the reply shapes exist; audit is cleaned up in one place; every caller still compiles           |
| 2. Login                         | BFF auth                 | `auth-schema.ts`, `auth-parser.ts`, `infra-grpc/auth.ts`, `rest-client.ts`                                                                                                                                                                                            | login against the live core creates a session with the mapped fields                                                                |
| 3. Logout and session            | BFF auth, session        | `infra-grpc/auth.ts`, `infra-redis/session.ts`, `app-timeout-watcher.tsx`                                                                                                                                                                                             | logout always clears the session; idle timeout follows the user                                                                     |
| 4. BFF service layer             | transport                | `rest-client.ts`, `dispatch.ts`, `core-config/server.ts`, `_lib/envelope.ts`                                                                                                                                                                                          | all calls go out as REST and come back flat                                                                                         |
| 5. BFF API routes                | routes, rights, cache    | `proxy/route.ts`, `_lib/inquiry.ts`, `_lib/record-guards.ts`, `cbs-access/accessibility.ts`, `infra-redis/cache.ts`, `session` and `change-password` routes                                                                                                           | only pairs in the table pass; rights 1:1; Four-Eyes on the maker; inquiry as `GET` + `Q`; a pending copy is never cached            |
| 6. Frontend                      | screens, client          | screen modes (`types/screen.ts`, `cbs-screen/persistence.ts`, command handlers), `record-guard.ts`, new `record-actions.ts`, `action-bar.ts`, `cbs-client/payloads/*`, new `record-lifecycle.ts` and `use-record-lifecycle.ts`, form hooks, inquiry engine, designers | three form modes; each button sends one record function, checked only for rights and Four-Eyes; every screen works against the core |
| 7. Verify scripts                | tests                    | `scripts/verify/*`                                                                                                                                                                                                                                                    | `verify:all` and `verify:api` green                                                                                                 |
| 8. Cleanup                       | everything               | `infra-grpc` → `infra-core`, `proto/`, packages, settings, docs                                                                                                                                                                                                       | no gRPC left; all gates green                                                                                                       |

Phases 1 to 3 keep the app working. From the end of Phase 4 to the end of Phase 6, most screens fail at runtime because the browser still sends old requests; login and logout keep working, and `pnpm typecheck` stays green throughout.

## Phase 0: Preparation

Start from a clean, green `infra/rest`, so any failure later belongs to the phase that caused it.

1. `git switch infra/rest`, then `git status` must be clean.
2. Run the baseline gates once: `pnpm lint`, `pnpm typecheck`, `pnpm verify:all`. Note anything already failing, so it isn't blamed on a later phase.
3. Complete the REST samples in `mock/db/.rawResponse/rest/`. They are reference samples of the reply shape, not data: Phase 1 builds the reply schemas and `flattenCoreData` from them, and Phase 7 checks the parsers against them:
   - Already there: login (`auth.json`, with `txnDate`), read one record (`GET` + `S`), list (`GET` + `L`, both list modes), new ID (`GET` + `ID`), inquiry search (`GET` + `Q`), insert, update and upsert (`PUT` + `N` / `U` / `M`).
   - Still to add, as the core provides them: authorize (`PUT` + `A`), hold (`PUT` + `H`), delete (`DEL` + `D`), reverse (`REV` + `R`), a `GET` + `S` on a record with a pending change and on a held one (to see which copy and status come back), a read that carries `auditData` (none of the samples does yet), and a failure reply (for example a `U` on a missing record).
4. Send the core team the three questions in [Waiting on the core](#waiting-on-the-core).
5. Work against the live core: `.env.local` on `DATA_SOURCE=rest` with `CORE_URL` set (until Phase 4, screens still go to `GRPC_HOST`). `CACHE_ENABLED=true` with Redis running when testing Phases 3 and 5.

**Done when:** the baseline gates are recorded, the samples you have are in the folder, and the core team has the three questions.

## Phase 1: Request and response contract

This phase defines the new vocabulary and shapes in `src/types` and `src/lib/data-schemas` without switching any caller yet. Old request types stay defined until Phase 8, so `pnpm typecheck` stays green.

### 1.1 Record functions and rights: `src/types/access.ts`

1. Add the functions the app sends to `CbsRecordFunction`: `NEW_ID: "ID"`, `QUERY: "Q"`, `INSERT_ONLY: "N"`, `UPDATE: "U"`, `UPSERT: "M"`. Keep `S I D A R H L` for now; Phase 6.1 removes `I`. Don't add `V C P A2 HR AR` until a screen sends them.
2. Make `CBS_FUNCTION_CODES` an `as const` array of the letters a typed command accepts (`S I D A R H L`) and derive `type CbsCommandLetter` from it, so the letters are listed once. Until Phase 6 they are also the form's screen modes; from Phase 6 they only ask for `VIEW` or `EDIT`.
3. Key `CBS_FUNCTION_DEFINITIONS` by `CbsCommandLetter`. `src/lib/cbs-inquiry-spec/command-resolver.ts` reads its accepted letters from `CBS_FUNCTION_CODES` and types `InquiryRowAction.func` as `CbsCommandLetter`, so a row command can't carry the send-only `N` / `U` / `M`.
4. Leave `CBS_CONTROLLED_FUNCTIONS` as it is for now. Phase 5 makes every function controlled, together with the proxy's rights check.
5. Add `DEFAULT_ACCESSIBILITY = Object.values(CbsRecordFunction)`, with a comment: every user gets every right until login sends rights. Phase 2 uses it, and it's the one line to replace later.

### 1.2 Keep new codes out of the screen modes: `src/types/screen.ts`

1. Build `CBS_SCREEN_MODES` from `CBS_FUNCTION_CODES`, not from `Object.values(CbsRecordFunction)`, so the new send-only codes never become modes.
2. `type CbsScreenMode = CbsIdleMode | CbsCommandLetter`. This is the interim shape; Phase 6.1 replaces it with `IDLE | VIEW | EDIT`.
3. Run `pnpm typecheck`. Wherever a `CbsRecordFunction` is assigned to a mode, type that value as `CbsCommandLetter`. Expect hits in `src/lib/cbs-command/handlers/form-handler.ts`, `inquiry-handler.ts`, `src/lib/cbs-command/types.ts` and `src/components/cbs-command/hooks/use-command-guide.ts`.

### 1.3 Request types: `src/types/protocol.ts`

1. Keep `GET`, `PUT`, `DEL`, `REV` and write what each does in its doc comment: read, write, delete, reverse or reject.
2. Add `CBS_REQUEST_PAIRS`, the one table of what may be sent, and `isAllowedPair(requestType, recordFunction)`:

   | Request type | Record functions                                                                         |
   | ------------ | ---------------------------------------------------------------------------------------- |
   | `GET`        | `S` (read one record), `L`, `ID`, `Q` (and any separate read the core names, question 1) |
   | `PUT`        | `N`, `U`, `M` (save), `H` (hold), `A` (authorize)                                        |
   | `DEL`        | `D`                                                                                      |
   | `REV`        | `R` (the core treats it as a reject on a pending copy, a reversal on a live record)      |

   The proxy's pair check (5.1), the rights check (5.2) and `verify:client` (Phase 7) all read this table; none keeps its own list. A new record function later is one row here.
3. Add `CbsListMode = { RECORDS: "RECORDS", IDS: "IDS" }` for `queryData.listMode`.
4. Leave the old request types and `CBS_MUTATION_REQUEST_TYPES` as they are; Phase 8 deletes them once nothing uses them.

### 1.4 Core reply and record shapes: `src/lib/data-schemas/common-schema.ts`

1. Add `coreReplySchema`: `status`, `statusCode`, `idempotencyKey` (`.nullish()` string), `message` (`.nullish()` string), `data` (`.nullish()`), `errors` (`.nullish()` string array), `timestamp`. Making optional envelope keys `.nullish()` matters because live replies such as `rest/auth.json`, `rest/getNewId.json` and `rest/getCustomQuery.json` omit `errors` rather than sending `null`. A plain `z.object` drops any extra key the core adds.
2. Add the three `data` shapes the core sends:
   - one record: `{ recordId, record: {...}, auditData? }`
   - a list: `{ records: [{ recordId, record, auditData? }] }`
   - IDs: `{ recordIds: string[] }`
3. Leave `auditDataSchema` as it is: every field is already optional, which matches "audit data is optional", and `null` never reaches it (1.5).
4. Add `clientIp: z.string().optional()` to the server envelope (`grpcEnvelopeSchema`); the core's `context.ip` comes from it (`envelope.clientIp ?? ""` in 4.2). The schema is only used for its type, so optional keeps every envelope literal compiling until 4.5 sets it. Renaming the schema to `CoreEnvelope` waits for Phase 8.
5. Leave `cbsWirePayloadSchema` alone: the browser keeps sending its flat request, and only the BFF builds the REST body.

### 1.5 Flattening a core record: `src/lib/data-parsers/core-record-parser.ts` (new file)

Every parser and screen today expects a flat record, `{ recordId, ...fields, auditData? }`. The REST core nests fields under `record`. One pure function flattens them once, so nothing above has to change.

1. `flattenCoreData(data)`:
   - one record → `{ recordId, ...record, auditData }` (reading `data.auditData ?? record.auditData`: no core sample shows where audit data goes yet. Once the Phase 0 sample with audit data is in, keep only the placement the core uses)
   - a list → `{ records: [flat, flat, ...] }`
   - IDs → `{ records: [{ recordId }, ...] }`, the shape the record finder already reads
   - anything else (for example `{ recordId }` from `ID`) unchanged
2. **Clean up audit data here, once.** A missing `auditData`, `auditData: null`, `{}`, and fields that are `null` or `""` all become no audit: drop the `null` and empty fields, and leave `auditData` out when nothing is left. Everything above (the record schemas, `resolveRecordStatus`, Four-Eyes) then sees one shape and never checks for `null`. Today the Form, Model, Inquiry and Menu record schemas take `auditDataSchema.optional()`, which accepts a missing block but rejects `null`, so a `null` from the core would fail the whole record instead of showing empty audit.
3. Add `isPendingCopy(record)`: true when `auditData.recStatus` is `UA` or `HLD`. The cache uses it (5.7), so the rule lives in one place.
4. Export both from `src/lib/data-parsers/index.ts`. Phase 4 calls `flattenCoreData` in the transport.

The new file is justified: it's the one place that knows the REST record shape and what "no audit" looks like.

### 1.6 Settings: `src/lib/data-schemas/env-schema.ts` and `src/lib/core-config/server.ts`

1. `DATA_SOURCE`: add `"rest"` next to `"static"`. Keep `"grpc"` until Phase 8.
2. Add `CORE_URL` (an http(s) base URL such as `http://172.18.18.66:8080/finx`, validated with `isRestServiceAddress` + `URL.canParse` and stripped of trailing slashes), required when `DATA_SOURCE=rest`, and `CORE_TIMEOUT_MS` (default 8000).
3. Add `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000) and expose it as `clientConfig.lookupPageSize`, wired the same way as `NEXT_PUBLIC_LOGOUT_TIME` (`src/lib/core-config/env.ts`, `client.ts`, `env-schema.ts`).
4. In `serverConfig`, add a `core` block: `url`, `timeoutMs`, `clientId` (from the existing `CLIENT_ID`). The fixed paths are `CbsCorePath` in `src/types/protocol.ts` (`LOGIN: "/auth/login"`, `LOGOUT: "/auth/logout"`, `TRANSACTION: "/transaction"`), the one definition the transport reads (added in Phase 2, replacing a `core.paths` block in `serverConfig`).
5. Add the new settings to `.env.example` under a "Core (REST)" heading. Leave the gRPC section in place until Phase 8.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:schemas`, `pnpm verify:config`, `pnpm verify:command`, `pnpm verify:access`. They should pass: nothing sends the new codes yet.

**Done when:** the new vocabulary, the pairs table and the reply shapes exist, audit data is cleaned up in one place, and every caller still compiles.

## Phase 2: Login

Login moves to `POST {CORE_URL}/auth/login` with `{ username, password }` and reads only the fields below from the reply. `/api/login` and the browser don't change.

### Field mapping

| Session field (`CurrentUser`)             | Taken from the login reply                                                                                                                                                                                                    | When missing              |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `userId`                                  | For now `data.user.signOnName`: the deployed core doesn't send `data.userId` yet. When it does, add `userId` to `coreLoginDataSchema` and map it here (the ID the core stamps as maker, so Four-Eyes compares like with like) | login fails (502)         |
| `fullName`                                | `data.user.userName`                                                                                                                                                                                                          | empty                     |
| `branchCode`                              | `data.user.branchCode`                                                                                                                                                                                                        | login fails (502)         |
| `txnDate`                                 | `data.user.txnDate` (as in rest/auth.json)                                                                                                                                                                                    | empty                     |
| `userRole`                                | `[data.user.roleId]`                                                                                                                                                                                                          | `[]`                      |
| `accessibility`                           | not sent yet: `DEFAULT_ACCESSIBILITY`, all rights for every user (decided). Later from `data.userActivity.activities`, turned into rights here                                                                                | —                         |
| `commandLine`                             | `data.user.commandLine` when sent (not in `rest/auth.json` yet)                                                                                                                                                               | `true`                    |
| `initLogin`                               | `data.user.initLogin` when sent (not in `rest/auth.json` yet)                                                                                                                                                                 | `false`                   |
| `userStatus`                              | `data.userActivity.isActive`                                                                                                                                                                                                  | `false` refuses the login |
| `idleTimeoutMinutes` (new)                | `data.user.timeOutMinutes`                                                                                                                                                                                                    | `NEXT_PUBLIC_LOGOUT_TIME` |
| bearer token (session, not `CurrentUser`) | `data.jwtToken`                                                                                                                                                                                                               | login fails (502)         |
| `branchName`                              | not sent, not needed                                                                                                                                                                                                          | empty                     |

### 2.1 Login reply schema: `src/lib/data-schemas/auth-schema.ts`

1. Add `coreLoginDataSchema` with only the fields in the table: `user { signOnName, userName?, branchCode, roleId?, timeOutMinutes?, txnDate?, initLogin?, commandLine? }`, `userActivity { isActive }`, `authenticated`, `jwtToken`. The optional fields accept `null` or omitted. Only `signOnName`, `branchCode` and `jwtToken` are required: non-empty after trimming, each with its own message ("The core's login reply has no …"). There is no `userId` until the core sends it (field table). Use plain `z.object`, so every other field the core sends is dropped.
2. In `currentUserSchema`, add `idleTimeoutMinutes: z.number().int().positive().optional()`.

### 2.2 Login parser: `src/lib/data-parsers/auth-parser.ts`

1. Rewrite `parseAuthWirePayload(data)`: `coreLoginDataSchema.parse(data)`, then build `CurrentUser` from the table and run it through `currentUserSchema.parse`. Return `{ currUser, token: jwtToken }`. Ignore `null` or non-positive `timeOutMinutes` (treat as `undefined` so `NEXT_PUBLIC_LOGOUT_TIME` is used instead of failing with 502).
2. Remove the `decodeProtobufValue` call: REST replies are plain JSON.
3. `authenticated: false` or `isActive: false` throw `LoginRefusedError` (exported from the parser) with a clear message ("User is inactive"), which `loginUser` turns into a 403. A missing required field throws a `ZodError`.
4. **The login defaults live here only:** a missing `initLogin` becomes `false`, a missing `commandLine` `true`; a value the core sends is kept. In `currentUserSchema` (`auth-schema.ts`), drop the `.default(false)` on both fields, so the schema can't apply a second, different default (`commandLine` defaults to `false` there today).
5. `accessibility` in `currentUserSchema` is a plain array of rights. The old `accessibilitySchema`, which split rights strings such as `"RIDASHL"` or `"R, S"` for the gRPC core, is removed: the parser is the only source and gives every user `DEFAULT_ACCESSIBILITY` until the core sends rights.

### 2.3 REST login call: `src/lib/infra-grpc/rest-client.ts`

1. Add `sendToCore(path, body, token)`, **the one function every call to the core goes through**: `POST {core.url}{path}` as JSON with the bearer token and the `core.timeoutMs` deadline (the fetch lives in a private `postJson`, shared with today's `restProcess`), and the reply goes through `coreReplySchema`. It always posts to the live core.
2. Add `restLogin({ username, password })` = `sendToCore(CbsCorePath.LOGIN, { username, password }, "")`.
3. Reuse the existing `RestTransportError` for unreachable (503), timeout (504) and non-envelope (502) replies.

### 2.4 Login service: `src/lib/infra-grpc/auth.ts`

1. `loginUser` calls `restLogin` and never checks `DATA_SOURCE`: login always goes to the live core, whatever `DATA_SOURCE` says, so `CORE_URL` must be set. Drop `loginProcess`, `clientId` and `grpcStatusToHttp` from this file, and the now unused `loginProcess` from `client.ts`.
2. Status codes: a `RestTransportError` returns its own status (503, 504, 502) and any other fault in the call is a 500; a non-success reply returns the core's `statusCode` (401 when it sends none) and `message`, as today; from the parser, a `LoginRefusedError` is a 403 and a reply it can't read (a `ZodError` or anything else) is a 502.
3. `createSession({ userId, token, currUser })` is unchanged.
4. `scripts/verify/verify-api-live.ts` signs in with `restLogin` and reads `jwtToken` from the reply, so it compiles; the rest of that suite is Phase 7.
5. Docs: `.env.example` (`rest` in the `DATA_SOURCE` header, `CLIENT_ID` used by both transports, the Core (REST) note that login always goes to `CORE_URL`), `AGENTS.md` runtime switches, the `infra-grpc` and `data-parsers` READMEs, and the sign-on exercise in `PROJECT_ROADMAP.md`.

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all`: everything passes. `verify:parsers` case 3 checks `parseAuthWirePayload` on the core's REST login reply (`signOnName` as `userId`, name, branch, date, role, idle timeout, the `initLogin` / `commandLine` defaults, sent values kept, a `null` or `0` timeout falling back, all rights, the token, refusals for an inactive or unauthenticated user, a missing token, branch or sign-on name). `verify:schemas` case 3 checks the session user with `commandLine` and `initLogin`, now required.
- **Live core:** with `DATA_SOURCE=rest` and `CORE_URL` set, log in with a real user: the session holds the sign-on name as `userId`, the branch and the token. A wrong password shows the core's message, not a 502. Only login is expected to work; the screens still call the old transport until Phase 4.

**Done when:** login against the live core creates a session with the mapped fields.

## Phase 3: Logout, idle timeout and session end

Logout tells the core, the idle timeout follows each user's `timeOutMinutes`, and a core 401 still ends the session.

### 3.1 Core logout: `src/lib/infra-grpc/auth.ts` and `rest-client.ts`

1. Add `restLogout(token)` to `rest-client.ts` = `sendToCore(CbsCorePath.LOGOUT, {}, token)`: empty body, `Authorization: Bearer <token>`.
2. `logoutUser()`: read the session's token and call `restLogout`; like login, it always goes to the live core. A refusal or a failed call logs a warning and continues. Always call `destroySession()`, so the operator is logged out locally whatever the core answers.
3. `/api/logout` (`src/app/api/logout/route.ts`) doesn't change.

### 3.2 Idle timeout per user

1. **Browser:** in `src/components/layout/app-timeout-watcher.tsx`, use `currUser.idleTimeoutMinutes` from the session store, falling back to `clientConfig.logoutTime`. Pass it to `useIdleTimeout` (`src/hooks/use-idle-timeout.ts`, already takes `timeoutMinutes`).
2. **Server session:** in `src/lib/infra-redis/session.ts`, the one `TTL_SECONDS` for everyone becomes `DEFAULT_TTL_SECONDS` (`serverConfig.auth.sessionMaxAgeSeconds`, `NEXT_PUBLIC_LOGOUT_TIME` + 1 minute). Add a small `ttlSecondsOf(currUser)` = `idleTimeoutMinutes + 1` minutes, else `DEFAULT_TTL_SECONDS`, and use it wherever a session is written or checked for inactivity (`createSession`, `getSession` and its timeout message, `updateSession`, `destroySession`), including the memory sweep: each session by its own lifetime, so a user with a longer timeout than `NEXT_PUBLIC_LOGOUT_TIME` isn't cut short.
3. `verify:redis` covers sessions: add a case for a user with a short timeout (Phase 7).
4. Docs: rule 4 in the `infra-redis` README (each session lives as long as its user's idle timeout), and `PRODUCTION_OPERATIONS.md` (`NEXT_PUBLIC_LOGOUT_TIME` applies only when the login reply has no `timeOutMinutes`).

### 3.3 Token expiry

Nothing to build: when the core answers 401, `/api/proxy` already destroys the session (route line 209), and the browser goes back to login (`src/lib/cbs-client/transport/proxy-client.ts` line 53). Phase 4 keeps that working, because the REST transport passes the core's `statusCode` through.

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all`
- **Live core:** log in, log out, log in again; the dev server log shows no "Core logout" warning. Log in with a user whose `timeOutMinutes` is small (or wait out yours): the idle warning appears a minute before that time, and the session is gone on the server too. Stop the core (or point `CORE_URL` at nothing) and log out: you are still signed out, with a warning in the log.

**Done when:** logout clears the session even with the core down, and the idle timeout follows the user.

## Phase 4: BFF service layer

After this phase, every call to the core or a microservice goes out as a REST `{ context, data }` body and comes back flattened to today's record shape.

**Expect this:** the screens still send the old request types until Phase 6, so most screens fail at runtime between the end of this phase and the end of Phase 6. Login and logout keep working. `pnpm typecheck` stays green.

### 4.1 Service registry: `src/lib/core-config/server.ts`

1. The core (`default`) is REST at its base URL `CORE_URL` (trailing slashes already trimmed by `env-schema.ts`), whatever `DATA_SOURCE` says: `dispatch` has no gRPC branch left (4.4), so `grpc` and `rest` behave the same until Phase 8 removes `grpc`; `static` still goes to the mock before the registry. `sendToCore` adds `CbsCorePath.TRANSACTION` (4.3).
2. Microservices keep `SERVICE_<NAME>_URL`, now holding each service's **base URL** (for example `http://172.18.18.70:8282/finxurm`). `serviceEnvSchema` strips trailing slashes from an http(s) address, its messages name `CORE_URL` as the reserved core and "an http(s):// base URL" as the REST form. The BFF posts to the base URL + `CbsCorePath.TRANSACTION` (`/transaction`), the same path as the core, with the core's login token as Bearer: microservices accept it. `.env.example`: the example becomes `http://localhost:8282/finxurm` (was `.../finxurm/inq`), the microservice notes are rewritten (the core uses `CORE_URL`, a service gets base URL + `/transaction`), the Core (REST) note says screen requests go there too unless `DATA_SOURCE=static`, and the header says `grpc` is the same as `rest` until Phase 8. Update the local `.env.local` microservice URLs the same way.
3. Leave `SERVICE_PROTOCOL` and the gRPC address check in `env-schema.ts` until Phase 8; `dispatch` sends every service REST, so a leftover `host:port` `SERVICE_<NAME>_URL` fails as unreachable (503): remove it locally.

### 4.2 Request builder: `src/lib/infra-grpc/rest-client.ts`

Add `toCoreRequest(envelope)`, the one place that knows the REST request shape. It stays private to `rest-client.ts` until Phase 7 exports it for its test.

**`context`**, the same for every request:

| Field            | Value                                                                                                                             |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `controlName`    | `envelope.controlName`                                                                                                            |
| `servicePath`    | the envelope's `servicePath` as configured (trimmed); `default` for the core                                                      |
| `requestType`    | `envelope.requestType`                                                                                                            |
| `recordFunction` | `envelope.recordFunction`                                                                                                         |
| `userId`         | session `userId` (the sign-on name until the core sends `data.userId`, Phase 2)                                                   |
| `branchCode`     | session branch (`JB9999` format)                                                                                                  |
| `authLevel`      | `envelope.authLevel`                                                                                                              |
| `clientId`       | `core.clientId`                                                                                                                   |
| `dateTime`       | `envelope.dateTime`, set by `buildGrpcEnvelope` with `nowIsoDateTime()` (ISO 8601 with offset, `2026-12-08T21:57:58+06:00`) (4.5) |
| `ip`             | `envelope.clientIp`                                                                                                               |
| `idempotencyKey` | only on `PUT`, `DEL`, `REV` (`isCbsMutationRequest`, which Phase 8 narrows to those three)                                        |

**`data`**, by request:

| Request                                               | `data`                                                                                                                   |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `GET` + `S` (read one record)                         | `{ recordId }`                                                                                                           |
| `GET` + `L`                                           | `{ queryData: { listMode, idQuery, perPage, curPage } }`, passed through from the payload                                |
| `GET` + `ID`                                          | none, or `{ recordId }` when the operator typed a candidate ID                                                           |
| `GET` + `Q`                                           | `{ inqType, perPage, curPage, queryData: [{ queryField, queryOperator, queryValue }] }`, built by the proxy in Phase 5   |
| `PUT` + `N` / `U` / `M` (save) and `PUT` + `H` (hold) | `{ recordId, record: <every field>, auditData: { recCurrNumber } }`. `auditData` is always sent, empty for a new record. |
| `PUT` + `A`, `DEL` + `D`, `REV` + `R`                 | `{ recordId }`                                                                                                           |

### 4.3 Reading the reply: `src/lib/infra-grpc/rest-client.ts`

1. Change `restProcess(baseUrl, envelope, token)` to send `toCoreRequest(envelope)` through `sendToCore` to `CbsCorePath.TRANSACTION`, giving `sendToCore` the service's base URL (the core's `CORE_URL` or a microservice's `SERVICE_<NAME>_URL`) and a name for its messages ("The core" or `Service "<name>"`); `sendToCore` defaults to the core, so login and logout don't change. The reply is checked with `coreReplySchema` there; the old `json.status` check and `asString` go.
2. Normalize into `CoreTransactionReply`: `idempotencyKey` and `message` `null` become `""`, `errors: null` becomes `[]`, and `data` goes through `flattenCoreData` (Phase 1.5). No gRPC type (`GrpcRequest`, `GrpcResponse`) is left in `rest-client.ts`.
3. Keep the core's `statusCode` as it is, so a 401 still ends the session (Phase 3.3).
4. Keep `RestTransportError` for unreachable, timeout and non-envelope replies; use `core.timeoutMs`.

### 4.4 Dispatch: `src/lib/infra-grpc/dispatch.ts`

1. `dispatch` calls `restProcess(service.address, envelope, token)` for the core and every microservice. `flattenCoreData` runs once in `restProcess`. The `static` branch (`mockDispatch`) is out of scope and stays as it is (see the note at the top).
2. Remove the gRPC branch, `GrpcRequest`, and the financial / non-financial split: the core decides that now. With no caller left, `financialProcess`, `nonFinancialProcess` and their channel pool go from `client.ts` too; it keeps `isStaticMode` (the `static` branch) and `grpcStatusToHttp` (still tested by `verify:grpc`) until Phase 8.
3. Delete `isFinancialRequest`. `scripts/` is type-checked too, so remove its use in `scripts/verify/verify-infra-grpc.ts` in the same step: the import and case 3.2. The full suite rewrite is Phase 7.
4. Keep `resolveCoreStatus` and the 503 for an unknown service. A fault other than `RestTransportError` while calling is logged and answered with 500 (it was mapped through `grpcStatusToHttp`). The debug and failure logs name the request type, record function and control.
5. Docs: the `infra-grpc` README describes the REST transport (the request body, routing, failures); the `core-config` README, `PRODUCTION_OPERATIONS.md` (§6 and the `DATA_SOURCE` row), `AGENTS.md` (request path, runtime switches) and `README.md` (live setup) name `CORE_URL` and base URLs.

### 4.5 Client IP and `clientId` in the envelope: `src/app/api/_lib/envelope.ts`

1. `buildGrpcEnvelope(session, body, clientIp)` sets `clientIp` and `dateTime` (`nowIsoDateTime()`, the time the BFF received the request), and reads `serverConfig.core.clientId` instead of `serverConfig.grpc.clientId`. `grpcEnvelopeSchema` gets `dateTime: z.string().optional()` beside `clientIp`. Envelopes the proxy derives (the Four-Eyes read, the inquiry search) spread the request, so they keep both.
2. Pass `getClientIp(req)` (`_lib/response.ts`) from `proxy/route.ts`, `session/route.ts` and `change-password/route.ts`.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:config`, `pnpm verify:redis`, `pnpm verify:parsers` should pass (the login case was rewritten in Phase 2).
- Expected to fail until Phase 7: `verify:grpc`.
- **Live core:** login and logout still work. A scratch script (not a suite) logs in with `restLogin` and sends through `restProcess`: a read (`GET` + `S`), a list in both modes (`GET` + `L`), a new ID (`GET` + `ID`), an inquiry search (`GET` + `Q`) and a save (`PUT` + `N`, then `U`) on a test record. Each reply must parse with `coreReplySchema` and come back flat from `flattenCoreData`. Any difference from the `rest/` samples is fixed in Phases 1 to 4 now, before Phases 5 and 6 build on them.

**Done when:** `dispatch` sends REST to the core and every microservice, and the replies come back flat.

## Phase 5: BFF API routes

The routes under `src/app/api/` start enforcing the new vocabulary: only allowed request and function pairs get through, rights are checked 1:1, inquiries go out as `GET` + `Q`, Four-Eyes keeps working on the new requests, and the cache never holds a pending copy.

### 5.1 Allowed pairs: `src/lib/data-schemas/common-schema.ts`

In `cbsWirePayloadSchema`, replace the "known request type" check with `isAllowedPair` (Phase 1.3), so a crafted request can't send something the core doesn't serve. The schema keeps no list of its own. It trims and uppercases `requestType` and `recordFunction`, so what is checked is what is forwarded.

Any other pair, including every old request type and `GET` + `I` / `A` / `R` / `D` / `H`, is refused with 400. The old types are deleted from `src/types/protocol.ts` in Phase 8.

### 5.2 Rights, 1:1: `src/lib/cbs-access/accessibility.ts`

1. Delete `CBS_CONTROLLED_FUNCTIONS` from `src/types/access.ts`: once every function sent is checked, nothing reads it, so `S`, `L`, `ID`, `Q`, `N`, `U`, `M` are each checked without a list.
2. `requiredRight` = the function sent, when the pair is in `CBS_REQUEST_PAIRS`. `verifyUserRecordAccess` refuses a pair outside the table itself (403), so the rights check never depends on the schema having run first. Its result names `funcCode` only when a right is missing; a refused pair has a message and no `funcCode`.
3. Delete `REQUEST_TYPE_RIGHTS`: with the pairs fixed, `DEL` always carries `D` and `REV` always `R`, so a request type adds no right of its own. Remove the "a mutation with no function needs `I`" fallback too: a `PUT` without a function is not a pair.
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
2. Pass the request envelope (or `requestType`, `recordFunction` and `perPage`) into `decodeResponse` so the inquiry branch triggers only on `GET` + `Q` (not on `GET` + `S`/`L`/`ID`).
3. The core sends no total count, so change `inquiryResultSchema` and `InquiryResult` (`src/lib/data-schemas/inquiry-config-schema.ts` lines 240–248) from `{ rows, total }` to `{ rows, hasMore }`, where `hasMore` is true when a full page came back (`rows.length >= perPage` from `envelope.data.perPage`). Remove `extractInquiryTotal`. Phase 6 updates the inquiry screen and pagination components; for `pnpm typecheck` to stay green, this phase only drops `total` from `run-inquiry.ts`, `use-inquiry-runner.ts` (the toast reads `hasMore`), `ops-inquiry.tsx` and the `inquiry-table.tsx` prop nobody passes any more.

### 5.5 Running an inquiry: `src/app/api/_lib/inquiry.ts`

The flow stays: the browser sends the inquiry ID and filter values; the proxy reads the saved inquiry and builds the search.

1. Trigger on `GET` + `Q` with `recordId` = the inquiry ID.
2. Read the definition with `GET` + `S` on `INQUIRY`. The core returns the copy operators run (question 1 in [Waiting on the core](#waiting-on-the-core)).
3. Build the search envelope: `GET` + `Q` on `INQInfo.controllerName`, `servicePath` from `inqServicePath`, `recordId` empty, and `data`:
   - `inqType`: `INQInfo.inqType`
   - `perPage`: `inquiryPageSize(info)`, the one page-size rule (6.6)
   - `curPage`: from the browser, default 1
   - `queryData`: each criterion from `composeInquiryQuery`, mapped as `selectFieldName` → `queryField`, `selectFieldOperator` in lowercase → `queryOperator` (`EQ` → `eq`), `selectFieldValue` → `queryValue`. Drop `selectFieldType`.
4. Fixed selection and the branch pin still come only from the saved definition, as today.
5. Do the key mapping and the lowercasing in `src/lib/cbs-inquiry-spec/criteria-mapper.ts` (`composeInquiryQuery` maps all three parts — `branchCriteria`, `fixed.criteria` from `parseFixedSelection`, and `operatorCriteria` — to `{ queryField, queryOperator, queryValue }` with lowercase operators and without the redundant `[fieldName]: value` key, keeping `parseFixedSelection` intact for `inquiryConfigSaveSchema`), so `verify:inquiry` can test it.

### 5.6 Four-Eyes and the model check: `src/app/api/_lib/record-guards.ts`

1. `readOf` always reads with `GET` + `S`. Remove the `GMC` case for `MODEL.CONFIG`.
2. `verifyFourEyes` keeps its logic, now on one read: `GET` + `S` returns the copy the action works on. It refuses the maker (403) and a record with no maker (409). That's "Four-Eyes always on": without audit data, authorize and reverse stay refused. Whether the action itself is allowed on that copy is the core's answer.
3. `verifySavedModel`: a model save is `PUT` + `N` / `U` / `M` on `MODEL.CONFIG`. Remove the `SMC` case. It reads the saved model with `GET` + `S`. A hold (`PUT` + `H`) isn't checked, as before: it saves nothing live.
4. `extractRecordInputter` (`src/lib/data-parsers/protobuf-decoder.ts`) works on the flat record as it is.

### 5.7 Cache: `src/lib/infra-redis/cache.ts`

1. `resolveCacheDescriptor`: nothing with `L`, `Q` or a mutation is cached. Remove the `INQ`, `SBI`, `GRL` checks; only `GET` + `S` on spec tables is cached, as today.
2. Never cache a pending copy: `isCacheableReply(reply)` in `cache.ts` (a success where `isPendingCopy` is false) is the predicate the proxy passes to `getOrSet`, so one designer's unauthorized change is never served to every operator. The cache belongs to the app, so this rule stays whatever the core returns.
3. `autoInvalidateOnMutation`: remove the `GNI` early return; `GET` is never a mutation. Authorize and reverse on a spec table also invalidate, as today.

### 5.8 Branch switch: `src/app/api/session/route.ts`

1. `resolveBranchName` becomes a branch check: `GET` + `S` on `BRANCH` with `recordId` = the branch code. Success means the branch exists; return `null` on failure.
2. Take the name from the record with `parseBranchDirectory` if the core sends one, otherwise `""` (branch name isn't needed). Update line 82 from `if (!branchName)` to `if (branchName === null)` so an existing branch with `""` isn't rejected with 400. Format empty `branchName` cleanly in `branch-switcher.tsx` and `profile-tab.tsx`.

### 5.9 Change password: `src/app/api/change-password/route.ts`

Until the core has a password change, answer 501 "Password change is not available yet" right after the session check, send nothing to the core, and remove every import the 501 path no longer uses. `pnpm knip` then flags `clearInitialLoginRequirement` (`src/lib/infra-redis/session.ts`), which nothing else calls: delete it and its line in `src/lib/infra-redis/README.md`, and add it back with the password change. `changePasswordSchema` stays: `change-password-form.tsx` still uses it. `initLogin` is `false` unless the core sends it (Phase 2), so nobody is forced into it today. If the core sends `initLogin: true` before it offers a password change, that user is stuck: the proxy refuses them (403) until they change a password the app can't change yet. Ask the core team to ship the two together.

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:access`, `pnpm verify:schemas`, `pnpm verify:inquiry`, `pnpm verify:redis`: update the cases for the new pairs, rights, criteria shape, `InquiryResult` and the pending-copy cache rule (Phase 7 lists them). The layer check, `pnpm verify:layers`, must pass.
- `pnpm verify:grpc` 5 (the inquiry search is `GET` + `Q` with `queryData`) and `pnpm verify:config` 3.3 (its wire sample needs an allowed pair) are updated too. `verify:grpc` 2.1 and 2.4 still fail until Phase 7. `verify:client` fails at 6.2 until Phase 6.4: `account.save` still builds `PUT` + `I`, which the wire schema now refuses in the browser too.

**Done when:** the proxy accepts only pairs in the table, checks one right per function, refuses the maker and a record with no maker on authorize and reverse, sends inquiries as `GET` + `Q`, and never caches a pending copy.

## Phase 6: Frontend

The browser side switches to the three form states and the new requests: screen states, buttons from one table (enabled by rights and Four-Eyes only), payload factories, new versus loaded records, whole-record saves, Hold as `PUT` + `H`, and paging without a total. At the end of this phase the app works end to end again against the core.

Do 6.1 to 6.3 first, as one unit: they change the mode type, and `pnpm typecheck` lists every caller that still compares a mode to a function letter (about 50 files today, most of them designer inspectors and form-engine fields).

### 6.1 Screen modes: `IDLE`, `VIEW`, `EDIT`

1. **Type:** in `src/types/screen.ts`, `CBS_SCREEN_MODES = ["IDLE", "VIEW", "EDIT"]`, named constants `CBS_IDLE_MODE`, `CBS_VIEW_MODE`, `CBS_EDIT_MODE`, and `type CbsScreenMode` from them. Inquiry keeps `CBS_INQUIRY_STEP` (`SELECTION`, `RESULTS`) as it is.
2. **One question per caller:** replace every `mode === CbsRecordFunction.X` with what the caller means. `isRecordEditable(mode)` (`record-guard.ts`) becomes `mode === CBS_EDIT_MODE`, and form-engine fields and designer inspectors call it instead of comparing letters. The designers' `mode={disabled ? SEE : INPUT}` props become `VIEW` / `EDIT`.
3. **Typed commands:** in `src/lib/cbs-command/handlers/form-handler.ts`, a record ID with `I` asks for `EDIT` (the record decides, 6.2); with no letter, or with `S`, `A`, `D`, `R`, `H` or `L`, it opens `VIEW`; with no record ID, `IDLE`. `inquiry-handler.ts` opens records in `VIEW`. `use-command-guide.ts` and `CBS_FUNCTION_DEFINITIONS` describe the letters as "open for editing" (`I`) and "open for viewing" (the rest). `ID`, `Q`, `N`, `U`, `M` are not letters a command accepts.
4. **Saved tabs and popup URLs: no mapping.** The app isn't live, so nothing saved holds an old letter. `popupSearchParamsSchema` and `dockTabPayloadSchema` (`screen-params-schema.ts`) and `resolveInitialScreenMode` (`src/lib/cbs-screen/persistence.ts`) already check against `CBS_SCREEN_MODES`, so after step 1 they accept only `IDLE`, `VIEW` and `EDIT`, and an old letter is treated like any other invalid value. `src/components/layout/tabs/utils.ts` compares with `CbsRecordFunction.INPUT` and is covered by step 2. On a dev machine, close old tabs once.
5. **Remove `I` from `CbsRecordFunction`:** no button sends it any more (Commit sends `N` or `U`, Hold `H`), so the `I` right goes too. `CbsCommandLetter` keeps `"I"` as a command letter. The rights become `S L ID Q N U M H A D R`. Update the callers that look a letter up as a right:
   - `src/lib/cbs-command/engine/validator.ts`: a command that opens a record needs the `S` right, whatever its letter. Today it looks the letter up as a right, so `CUSTOMER A 1` needs `A` just to open. Without `U`, a typed `I` still loads the record and opens it in `VIEW` (6.2).
   - `src/lib/cbs-inquiry-spec/command-resolver.ts`: type `InquiryRowAction.func` as `CbsCommandLetter`; it only picks the row button's icon (`FUNCTION_ICONS` is keyed by letter).
   - `src/components/cbs-inquiry-engine/components/inquiry-row-actions.tsx`: a row button runs its command, so `disableReason` uses the same check as a typed command: disabled when the row has no value for the command's fields, or the user lacks `S`. Remove the record-status rules, the Four-Eyes check and the `evaluateCbsAccess`, `resolveRecordStatus` and `auditDataSchema` imports: the screen the command opens applies rights and Four-Eyes (6.3).

   Paste needs no right: `ops-form.tsx` enables it in `EDIT`, through step 2.
6. **One read:** remove `recordFunctionOfMode`. Every screen load sends `get(id)`, which is `GET` + `S` (6.4).

### 6.2 New or loaded record

The form records where its record came from once, when it loads, instead of guessing from missing audit data. These rules are written once, in step 7, and the four designers use the same code (6.7).

1. **State:** add `CBS_RECORD_ORIGIN = { NEW: "new", LOADED: "loaded" }` and `type CbsRecordOrigin` to `src/types/screen.ts` (the lowest layer, so the store, the schema, `CbsAccessContext` and the lifecycle read one definition). Add `recordOrigin: CbsRecordOrigin | null` to `WorkbenchTab` (`src/store/workbench/workbench-store.ts`), `dockTabPayloadSchema` (`screen-params-schema.ts`), and `use-cbs-persistence.ts` / `use-form-state.ts`, so tab switches, pop-outs and dock-backs preserve `"new"` vs `"loaded"` and don't wipe staged new drafts on 404. Reset it to `null` when the form clears (`clearForm` / `reset`).
2. **Load, then decide** (`use-form-actions.ts`, around line 75, calling `resolveLoadedState` from step 7). A requested state is a request; the record answers it:
   - record found: origin `"loaded"`. When `EDIT` was asked for, the form enters `EDIT` if the user has the `U` right; otherwise it opens in `VIEW` with the reason in a toast.
   - record not found when `EDIT` was asked for: origin `"new"`, and the form opens a new entry in `EDIT` (if already dirty on a remount/dock with `recordOrigin === "new"`, skip the auto-fetch so the staged draft stays intact).
   - record not found otherwise: back to `IDLE` with the core's message.

   A typed `I`, an inquiry row and a reopened tab or popup all go through this one step.
3. **New ID** (`src/components/cbs-screen/hooks/use-record-lookup.ts`, `fetchNewRecordId`): send `getNewId({ recordId: cleanCandidate || undefined })`. The core decides whether to accept a user-entered ID, reject it, or generate one: return `""` and surface the core's error whenever `!isApiSuccess(res)` (never fall back to `cleanCandidate` on error). On success, `handleCreateNew` sets `recordOrigin: "new"`, marks `lastLoadedKeyRef` so the effect doesn't fire a redundant `GET` + `S`, and opens `EDIT`.
4. **Save** (`use-form-mutations.ts`, around line 83): `commit(targetId, values)` from `useRecordLifecycle` (step 7) sends the whole record with `insert` when `"new"`, `update` when `"loaded"`. A held draft that was never saved comes back from `GET` + `S`, so it is `"loaded"` and Commit sends `U` (question 3 in [Waiting on the core](#waiting-on-the-core)).
5. **Delete the delta save:** remove `recordSaveData` from `src/lib/cbs-record/delta-engine.ts` and its export, and its case in `scripts/verify/verify-cbs-record.ts` (that suite is type-checked). The dirty-state functions stay; they still drive the unsaved-changes prompt.
6. **After every action, re-read and stay** (`useRecordLifecycle` from step 7 replaces the success path of `executeTransaction` in `use-form-mutations.ts`). After a successful Commit, Hold, Authorize, Reverse or Delete, resolve `resolvedId` from `res.data?.recordId || targetId`, set `recordOrigin: "loaded"`, and read the record again (`GET` + `S`) so the form shows what the core now holds (for example status `UA` after a Commit or `HLD` after a Hold), instead of clearing to `IDLE`. The form stays in `EDIT` after a Hold and shows `VIEW` after any other action. A record that no longer exists (after a Delete) goes back to `IDLE` with the core's message and resets `recordOrigin` to `null`. After a failure, the core's message shows and the screen stays as it is.
7. **Write the lifecycle once.** `OpsForm` and the four designers (6.7) share it; none keeps its own insert-or-update or re-read. Today `use-form-mutations.ts` and the four designer action hooks share only `useIdempotentSend`, so without this the same rules would be written five times and drift apart.
   - **The rule** (`src/lib/cbs-record/record-lifecycle.ts`, new, pure): `resolveLoadedState({ found, requested, canUpdate })` returns `{ origin, mode, reason? }`, the decision of step 2. Pure, so `verify:record` tests it without React.
   - **The actions** (`src/components/cbs-screen/hooks/use-record-lifecycle.ts`, new, next to `useIdempotentSend`): `useRecordLifecycle({ payloads, origin, setOrigin, setMode, reload, onGone })`. The screen keeps its own state and passes it in: the form's origin lives in its tab (step 1), a designer's in local state. It returns `commit(id, values)` (`insert` when new, `update` when loaded), `hold(id, values)`, `authorize(id)`, `reverse(id)` and `remove(id)`. Each sends through `useIdempotentSend().sendMutation()`; on success it shows the core's message (6.3 step 3), sets origin `"loaded"`, sets the mode of step 6, and calls `reload(resolvedId)`, the screen's own `GET` + `S` read, which answers whether the record still exists; when it doesn't, it sets origin `null` and calls `onGone()`. A failure changes nothing (its toast comes from `cbs.send()`).
   - **What stays in each screen:** its payload factory, the values it sends (designers serialize their draft first), its own checks before sending (Model Config's column rules), and which actions it offers.

### 6.3 Buttons: `record-actions.ts`, `record-guard.ts` and `action-bar.ts`

A button sends one record function. The core decides whether it is allowed; the app shows its answer and re-reads the record (6.2).

1. **`RECORD_ACTIONS`** (`src/lib/cbs-access/record-actions.ts`, new file), one row per button across the three screen states (`IDLE` / `VIEW` / `EDIT`):

   | State  | Button                                | Sends                                                                                      | Right      |
   | ------ | ------------------------------------- | ------------------------------------------------------------------------------------------ | ---------- |
   | `IDLE` | Load                                  | `GET` + `S`, then `VIEW`                                                                   | `S`        |
   | `IDLE` | Edit                                  | `GET` + `S`, then `EDIT`                                                                   | `S`        |
   | `IDLE` | Find                                  | `GET` + `L`                                                                                | `L`        |
   | `IDLE` | New ID                                | `GET` + `ID`, then `EDIT` with a new record                                                | `ID`       |
   | `VIEW` | Edit                                  | nothing: switches locally to `EDIT`                                                        | `U`        |
   | `VIEW` | Authorize                             | `PUT` + `A`                                                                                | `A`        |
   | `VIEW` | Reverse                               | `REV` + `R`: the core treats it as a reject on a pending copy, a reversal on a live record | `R`        |
   | `VIEW` | Delete                                | `DEL` + `D`                                                                                | `D`        |
   | `VIEW` | Return (`⬆` / `Esc`)                  | nothing: returns to `IDLE`                                                                 | none       |
   | `EDIT` | Commit                                | `PUT` + `N` (new record) or `U` (loaded record)                                            | `N` or `U` |
   | `EDIT` | Hold                                  | `PUT` + `H`, the whole draft                                                               | `H`        |
   | `EDIT` | Validate, Reset, Return (`⬆` / `Esc`) | nothing: local only                                                                        | none       |

   `resolveCbsActionBar` (`src/lib/cbs-screen/action-bar.ts`) reads which buttons a state shows (giving `ActiveActions` a local `VIEW → EDIT` callback distinct from `IDLE`'s `onAmend` fetch); `evaluateCbsAccess` reads whether each is enabled (`CbsAccessContext` takes `recordOrigin`, `CbsAccessResult` replaces `canInput` with `canCreate`/`canAmend` and `isReadOnly = mode !== CBS_EDIT_MODE`); `CbsFormHeader` gates `+` New ID with `ID`; `verify:access` walks the table row by row. A new record function with a button is one row. The new file is justified: it's the one place the buttons are defined, and it replaces the mode checks spread across `record-guard.ts` and `action-bar.ts`.
2. **What the app checks before sending, and nothing else:**
   - **Rights:** a button is enabled only when the user holds its right; the tooltip names the missing right (`Edit` from `IDLE` checks `S` so users without `U` still load and degrade to `VIEW`).
   - **Four-Eyes:** Authorize and Reverse are disabled for the record's maker ("The maker can't authorize or reverse their own record") and for a record that names no maker ("The record names no maker"), to match the proxy (5.6).

   No rule reads the record status to enable a button; screen state (`IDLE` / `VIEW` / `EDIT`) decides which buttons are active so users cannot Commit while viewing or Authorize while editing unsaved changes. Remove the status rules from `evaluateCbsAccess` (Delete only in `D` mode, the maker's withdraw in `A` mode, reject only in `A` mode, Hold not on `AU`, Authorize only on `UA`) and the mode checks from `resolveCbsActionBar`. When the core refuses, for example Authorize on a live record, its message shows and the record reloads.
3. **No separate Reject button.** Reject isn't a record function: it is Reverse on a pending copy, and the core knows which. The success toast shows the core's message instead of naming "Rejection" or "Reversal" from the status (`use-form-mutations.ts`). The F8 hotkey sends Authorize only; it no longer turns into Reverse on a live record from the status (`cbs-screen-scaffold.tsx`).
4. **The idle "perform action" (wrench) button goes**, and so does Process (▶): no screen passes `onProcessAction`, so remove it from `action-bar.ts`, `src/lib/cbs-screen/types.ts`, `active-actions.tsx`, `cbs-form-header.tsx` and `cbs-screen-scaffold.tsx`. The wrench chose an `A` / `D` / `R` mode; `VIEW` shows those buttons itself. Add a Delete and Reverse confirmation step once inside `CbsScreenScaffold` (`ConfirmDialog`), wrapping both toolbar clicks and hotkeys (`F10`), since they no longer sit behind a mode the operator chose on purpose and no screen has one yet.
5. **`resolveRecordStatus(audit, origin)` is for display only**: the status badge and the audit panel (`audit-container.tsx`). A status the core sent is used as it is; origin `new` → `NEW`; otherwise `""` (unknown). Two guesses go: "empty status in Authorize mode → `UA`" and "an authorizer with no status → `AU`" (principle 2). Pass the origin from the form wherever it's called.
6. **Inquiry row actions** (`inquiry-row-actions.tsx`) keep running their saved `cmdFor` commands; the icon still follows the letter in the template (`A` shows the authorize icon). A row button is enabled by the same check as a typed command (6.1 step 5), with no status or Four-Eyes rule of its own, and the screen opens in `VIEW` with the buttons above.

### 6.4 Payload factories: `src/lib/cbs-client/payloads/base-model.ts`

Replace the methods with ones named after what the core does. Each sends one pair from `CBS_REQUEST_PAIRS`, and screens build requests only through these methods:

| Method                                | Sends                                                                                                                        | Replaces                        |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `get(id)`                             | `GET` + `S`                                                                                                                  | `get` with a mode's function    |
| `list({ perPage, curPage, idQuery })` | `GET` + `L`, `data.queryData { listMode: RECORDS, ... }` (defaulting `curPage = 1`, `perPage = clientConfig.lookupPageSize`) | `list` (`GRL`)                  |
| `searchIds({ recordId })`             | `GET` + `L`, `queryData { listMode: IDS, idQuery: recordId }`                                                                | `searchIds` (`SBI`)             |
| `getNewId({ recordId })`              | `GET` + `ID`                                                                                                                 | `getNewId` (`GNI`)              |
| `insert(data, { recordId })`          | `PUT` + `N`                                                                                                                  | `save`                          |
| `update(data, { recordId })`          | `PUT` + `U`                                                                                                                  | `save`                          |
| `upsert(data, { recordId })`          | `PUT` + `M`                                                                                                                  | add only when a screen needs it |
| `hold(id, data)`                      | `PUT` + `H`, the whole draft (`data` required)                                                                               | `hold` (`HLD`)                  |
| `authorize(id)`                       | `PUT` + `A`                                                                                                                  | `AUT`                           |
| `delete(id)`                          | `DEL` + `D`                                                                                                                  | `PUT` + `D`                     |
| `reverse(id)`                         | `REV` + `R`                                                                                                                  | `REV`                           |

Remove `save`. If the core adds a separate read (question 1 in [Waiting on the core](#waiting-on-the-core)), add one method for it. Then, in the same unit:

1. `form-config.ts` and `model-config.ts`: delete the `GFC`/`SFC` and `GMC`/`SMC`/`AMC` overrides. Each becomes a plain `createModelPayloads(...)`, which can move into `system-directories.ts` beside the other fixed tables.
2. `menu-tree.ts`: `get()` with no ID becomes `GET` + `S` on `MENU.TREE` with `recordId` = `CBS_MAIN_MENU_ID`, a new constant `"MENU.ONE"` next to `CbsControlTable` in `src/types/protocol.ts`. Remove `GUM`.
3. `inquiry.ts`: `executeQuery` sends `GET` + `Q`, `recordId` = the inquiry ID, `data { queryString, curPage }`. The proxy builds the rest (Phase 5.5).
4. `src/lib/cbs-client/queries/lookups.ts`: the branch, menu, control and model lookups call `list({ perPage: clientConfig.lookupPageSize, curPage: 1 })`. When the reply holds exactly `perPage` rows, log a warning with `logger` (the list may be cut off). Branches are 930 rows today.

### 6.5 Hold sends `PUT` + `H`

On `infra/rest` the Hold button, `handleHold`, `onHold` and the F6 hotkey already exist; only the request changes.

1. `use-form-mutations.ts`, `handleHold`: call `hold(targetId, values)` from `useRecordLifecycle` (6.2 step 7), which sends `cbs.model(code).hold(targetId, values)` (whole draft). It keeps the record on screen in `EDIT` afterwards, as today.
2. Designers: the `hold` branches in `use-fc-actions.ts`, `use-mc-actions.ts` and `use-ic-actions.ts` call the same lifecycle `hold()`. Config holds pass the proxy's lenient read schema (Phase 5.3).
3. A held record is reopened like any other: `GET` + `S` returns the draft with status `HLD`, and Edit continues it.
4. Keep the `HLD` record status: the core marks a held record with it.

### 6.6 Inquiry paging: `src/components/cbs-inquiry-engine/` & `ops-inquiry.tsx`

Strictly follow the inquiry configuration (`INQInfo.showPagination`, `INQInfo.perpageItem`) and remove all unused `total` logic:

1. **One page-size rule:** `inquiryPageSize(info)` (`src/lib/cbs-inquiry-spec/constants.ts`) serves the proxy (5.5) and the table. It returns `perpageItem` when `showPagination` is on, otherwise `INQUIRY_UNPAGED_MAX_ROWS` (500), so an inquiry without paging still gets one large page. It takes `Pick<INQInfo, "perpageItem" | "showPagination">`.
2. `src/lib/data-schemas/inquiry-config-schema.ts`: update `inquiryResultSchema` and `InquiryResult` to `{ rows, hasMore }` (Phase 5.4).
3. `run-inquiry.ts`: read `{ rows, hasMore }`.
4. `hooks/use-inquiry-runner.ts` (lines 52–59): replace "Matched N records" and "first N of total" with "Page N" (and `"No more records"` when `curPage > 1` returns 0 rows). An inquiry without paging that comes back with `hasMore` warns instead: "Showing the first N records. Narrow the filters to see the rest." `INQUIRY_MAX_ROWS` then has no use left: delete it, with its slice in `decodeResponse`.
5. `src/features/operations/inquiries/ops-inquiry.tsx`: remove `total` state; when `nextPage > 1` returns 0 rows, keep the existing `rows` and `page`, and set `hasMore = false`.
6. `components/inquiry-table.tsx` & `components/table/inquiry-pagination.tsx`: remove `total`, `totalPages`, `"of N records"` and Last-Page (`>>`). The table stops comparing the row count with `INQUIRY_UNPAGED_MAX_ROWS`, which is now only the page size of an inquiry without paging (step 1). Show the pagination bar when `info.showPagination` is true, offering `First (<<)`, `Prev (<)`, `Page N`, and `Next (>)` (enabled while `hasMore` is true).
7. `components/inquiry-preview.tsx`: pass `hasMore` and wire `onPageChange` to `run(criteria, nextPage)` with the same empty-Next guard.

### 6.7 Designer screens: unified action lifecycle

All four designers follow the same lifecycle as `OpsForm` by calling the same code: `resolveLoadedState` and `useRecordLifecycle` (6.2 step 7). None writes its own insert-or-update or re-read. Each keeps the actions it has today; the migration adds none (Menu Designer still saves and authorizes only).

| Screen         | Hook / Action files                                                                                      | Origin state, passed to `useRecordLifecycle`                               |
| -------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Form Design    | `features/system/form-config/hooks/use-form-config.ts`, `use-fc-actions.ts`                              | store `recordOrigin` in state (replacing local `isNew` in `fetchRecord`)   |
| Model Config   | `features/system/model-config/hooks/use-model-config.ts`, `use-mc-actions.ts`                            | track `recordOrigin` from load / `initDraft`                               |
| Inquiry Config | `features/system/inquiry-config/hooks/use-inquiry-config.ts`, `use-ic-actions.ts`                        | store `recordOrigin` in state (replacing local `notFound` in `loadRecord`) |
| Menu Designer  | `features/system/menu-designer/hooks/use-menu-designer.ts`, `use-md-actions.ts`, `sys-menu-designer.tsx` | track `recordOrigin` and clear `rawRecord` in `handleCreateNew`            |

1. Each action hook calls `useRecordLifecycle` with its factory, origin state and `reload`. Commit becomes `commit(id, serialized)`, replacing `save(...)`; Hold, Authorize and Reverse call the lifecycle's methods. Designers read with `get(id)` (`GET` + `S`): they edit the copy the core returns, pending or held included. On load, `resolveLoadedState` decides the origin and mode, so a missing record opens a new one in each designer the same way.
2. After every action the lifecycle re-reads (refreshing `auditData`), sets origin `"loaded"` and keeps the designer in `EDIT` (after Hold) or `VIEW`, instead of passing `HOLD`/`REVERSE` as screen modes (`use-ic-actions.ts` line 83, `use-mc-actions.ts` lines 112, 130).

### 6.8 Form and model read separately

`GFC` is gone, so an operational form reads its layout and its model in two calls.

1. `src/lib/cbs-client/queries/schemas.ts`: `formConfigSchema` reads only `CONFIG.FORM` with the form ID. The model comes from the existing `modelConfigRecord` query (`cbsQueries.modelConfig.record`), whose `recordFunction` parameter goes (every read is `GET` + `S`), so a model is fetched and cached once for forms and designers. `useFormSchema` (`src/features/operations/forms/hooks/use-form-schema.ts`) runs both queries and, once both are in, runs `parseFormConfig` (step 3) and `compileFormSpec`, with today's repair and missing-layout errors. The model ID is the part of the form ID before the comma (`ACCOUNT,1.0.0` reads model `ACCOUNT`). Fail if `CONFIG.FORM` is missing (`RECORD_NOT_FOUND`): operational forms never fall back to a model-only layout.
2. These runtime reads, and the menu read, use `GET` + `S`; the core returns the copy operators run (question 1 in [Waiting on the core](#waiting-on-the-core)).
3. `src/lib/data-parsers/form-config-parser.ts`: replace `parseGfcResponse(raw)` with `parseFormConfig(modelRecord, formRecord)`. It keeps the same checks and repairs; it just no longer splits one record into two.
4. `src/features/system/form-config/hooks/use-form-config.ts` (Form Design) reads the same two records with `get(id)`. A `MODEL.CONFIG` record must exist; a missing `CONFIG.FORM` record initializes a new layout (`recordOrigin: "new"`).

### Check

- `pnpm lint:fix`, `pnpm typecheck`
- `pnpm verify:client`, `pnpm verify:record`, `pnpm verify:screen`, `pnpm verify:access`, `pnpm verify:command`, `pnpm verify:layers`
- `pnpm knip`: the removed mode helpers, the wrench and Process actions and `recordFunctionOfMode` leave nothing unused behind.
- Against the live core (`DATA_SOURCE=rest`), walk through:
  1. Log in; the menu loads, and the branch switcher lists every branch.
  2. `CUSTOMER I` then New ID: the form opens in `EDIT`, and Commit sends `PUT` + `N`.
  3. `CUSTOMER I <id>` on the same record: Commit sends `PUT` + `U` with every field. As a user without the `U` right, the same command opens the record in `VIEW`, with the reason (testable once rights come from login; until then `verify:screen` covers it).
  4. `CUSTOMER A <id>`: the form opens in `VIEW`.
  5. Hold a record: it sends `PUT` + `H`; reopening it shows status `HLD`, and Edit continues the draft.
  6. Open the pending record in `VIEW` as another user: Authorize sends `PUT` + `A`, Reverse sends `REV` + `R` (the core treats it as a reject). As the maker: Authorize and Reverse are disabled, Delete is enabled.
  7. On a table without audit data (`USERS`): the audit panel is empty, Authorize and Reverse are disabled with the reason (no maker), and the other buttons send and show the core's answer.
  8. Authorize a live record: the core refuses, the form shows its message and re-reads the record.
  9. Run an inquiry: filters go out with lowercase operators, and Next appears while full pages come back.
  10. Open Form Design and Model Config; save and hold both. With a form held, operators running that form get the copy the core returns.

**Done when:** forms have three states chosen by the loaded record, every button comes from `RECORD_ACTIONS` and is enabled only by its right and Four-Eyes, and the walk-through passes against the core.

## Phase 7: Verify scripts

The suites in `scripts/verify/` are updated to test the REST shapes, so `pnpm verify:all` is green again. Run each with `pnpm exec tsx scripts/verify/<file>.ts` while you work on it. Earlier phases only removed lines that would no longer compile; this phase rewrites the cases. No check is weakened: every security case (rights, Four-Eyes, pairs, audit stripping) keeps an equal or stricter case.

| Suite                                                           | File                         | Cases to change or add                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `verify:schemas`                                                | `verify-data-schemas.ts`     | Every pair in `CBS_REQUEST_PAIRS` accepted (`GET` + `S`/`L`/`ID`/`Q`, `PUT` + `N`/`U`/`M`/`H`/`A`, `DEL` + `D`, `REV` + `R`); old request types and pairs outside the table (`GET` + `A`, `GET` + `H`, `PUT` + `D`, `DEL` + `R`, `PUT` with no function) refused. `coreReplySchema` accepts omitted and `null` optional fields (`errors`, `idempotencyKey`, `message`, `data`). The login data schema drops extra fields and accepts nullable optional user fields. `inquiryResultSchema` / `InquiryResult` is `{ rows, hasMore }`. Saved and URL modes accept only `IDLE`, `VIEW`, `EDIT`.                                                                                                                                                                                                                                                                                          |
| `verify:parsers`                                                | `verify-data-parsers.ts`     | `parseAuthWirePayload` is covered since Phase 2 (case 3). `flattenCoreData` for one record (with `auditData` beside or inside `record`), a list, `recordIds`, a record with and without `auditData`. Audit clean-up: a missing `auditData`, `null`, `{}`, and `null` or `""` fields all give a record with no `auditData`, and the Form, Model, Inquiry and Menu record schemas still parse it. `isPendingCopy` for `UA`, `HLD`, `AU` and no audit. `parseFormConfig(model, form)` replaces the `parseGfcResponse` cases.                                                                                                                                                                                                                                                                                                                                                            |
| `verify:access`                                                 | `verify-cbs-access.ts`       | One right per function: `ID`, `N`, `U`, `Q`, `L`, `H` each allowed or refused on its own; no `I` right left. `DEL` needs `D`, `REV` needs `R`; `verifyUserRecordAccess` refuses a pair outside `CBS_REQUEST_PAIRS` by itself. `RECORD_ACTIONS`, row by row (including `Return` in `VIEW`): each button sends its pair and is enabled only with its right (`Edit` in `IDLE` checks `S`). Four-Eyes: the maker and a record that names no maker get Authorize and Reverse disabled with the reason; the maker keeps Delete. No status changes which buttons are enabled: the same rights give the same buttons on `UA`, `AU`, `HLD` and no status. `resolveRecordStatus`: a sent status as it is, origin `new` gives `NEW`, otherwise unknown. `verifyFourEyes` refuses the maker (403) and a record that names no maker (409), and lets every other user through whatever the status. |
| `verify:client`                                                 | `verify-cbs-client.ts`       | Every factory method from Phase 6.4 sends a pair from `CBS_REQUEST_PAIRS` with its exact request type, function and `data` (`get` is `GET` + `S`, `queryData` for lists and ID search with `list()` defaults, `PUT` + `H` with the whole draft for hold). No `save`. The menu reads `MENU.ONE`. Lookups send `perPage` = `lookupPageSize`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `verify:record`                                                 | `verify-cbs-record.ts`       | Remove the `recordSaveData` section; dirty-state cases stay. `resolveLoadedState`: a found record with `EDIT` asked and the `U` right gives `EDIT` and origin `loaded`; without `U`, `VIEW` with the reason; a missing record with `EDIT` asked gives `EDIT` and origin `new`; a missing record otherwise gives `IDLE`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `verify:inquiry`                                                | `verify-cbs-inquiry-spec.ts` | `composeInquiryQuery` returns `queryField`, `queryOperator` (lowercase), `queryValue`; fixed selection and the branch pin are still added. `inquiryPageSize` gives `perpageItem` with paging on and `INQUIRY_UNPAGED_MAX_ROWS` with it off.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `verify:grpc`                                                   | `verify-infra-grpc.ts`       | Becomes the REST transport suite (renamed in Phase 8): `toCoreRequest` builds `context` and `data` per request (Phase 4.2 tables), `servicePath` is `default` for the core, `idempotencyKey` only on mutations, `ip` and `dateTime` present, saves and holds carry `auditData`; microservices are called at base URL + `/transaction`; replies normalized; 503 for an unknown service.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `verify:config`                                                 | `verify-core-config.ts`      | `DATA_SOURCE=rest` needs http(s) `CORE_URL` (trailing slashes stripped); `SERVICE_<NAME>_URL` must be an http(s) base URL; `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` defaults to 1000.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `verify:redis`                                                  | `verify-infra-redis.ts`      | Session TTL follows `idleTimeoutMinutes`; nothing with `L`, `Q` or `H` is cached; a pending spec copy is never cached.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `verify:screen`                                                 | `verify-cbs-screen.ts`       | Each state shows its buttons (6.3 table, including `Return` in `VIEW`), each enabled only by its right; Commit needs `N` or `U` from the origin. A requested `EDIT` on a found record without the `U` right opens `VIEW` with the reason; one on a missing record opens a new entry. `dockTabPayloadSchema` accepts `recordOrigin` (`new`, `loaded`) and refuses any other value. After a successful action the record is read again and the state stays; after a Delete that leaves no record, `IDLE`.                                                                                                                                                                                                                                                                                                                                                                              |
| `verify:command`                                                | `verify-cbs-command.ts`      | Every letter needs only the `S` right to open a record (`CUSTOMER A 1` opens without the `A` right); `I` with an ID asks for `EDIT`; no letter, `S`, `A`, `D`, `R`, `H`, `L` open `VIEW`; no ID opens `IDLE`; `ID`, `Q`, `N`, `U`, `M` are refused as letters.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `verify:utils`, `verify:logger`, `verify:layers`, `verify:mock` |                              | Should pass unchanged (`verify:mock` tests the out-of-scope mock as it is).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `verify:api`                                                    | `verify-api-live.ts`         | Runs against the live core with `DATA_SOURCE=rest` and the dev server: login, read, list, ID search, new ID, insert, update, hold, inquiry, logout. The core at `172.18.18.66` is reachable from the dev machine.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all` all green.
- `pnpm verify:api` against the core at `172.18.18.66`.

**Done when:** every suite passes, and the live suite passes against the core.

## Phase 8: Cleanup, from gRPC to REST

Everything left of gRPC goes, and the remaining names change to REST ones. Nothing behaves differently after this phase; it only removes and renames.

### 8.1 Delete

1. Delete `src/lib/infra-grpc/client.ts` (removing its export from `src/lib/infra-grpc/index.ts`) and `src/lib/infra-grpc/generated/`. Its `isStaticMode` goes or moves with the owner's decision on the mock (see the note at the top).
2. `proto/` and `scripts/tools/proto-gen.ts`.
3. Packages: `pnpm remove @grpc/grpc-js @bufbuild/protobuf ts-proto`. Remove the `proto:gen` script from `package.json`.
4. From `src/types/protocol.ts`: every request type except `GET`, `PUT`, `DEL`, `REV`. `CBS_MUTATION_REQUEST_TYPES` becomes those three writes. `pnpm typecheck` then shows any caller still using an old one; there should be none.
5. `decodeProtobufValue` in `src/lib/data-parsers/protobuf-decoder.ts`. Move what's still used (`unwrapRecordsPayload`, `extractRecordInputter`) into `core-record-parser.ts` and delete the file. **Drop the gRPC shape guessing as they move:** every reply now comes through `flattenCoreData`, so there is one shape, `{ records: [...] }` with flat records carrying `auditData`.
   - `unwrapRecordsPayload` keeps only the shapes the REST samples show; its `list`, `items`, `data`, `menuTree` and nested `data` / `record` branches go.
   - `extractRecordInputter` reads `auditData.recInputter` on the flat record; the `data`, `record` and `auditFields` candidates go.
   - `model-config-parser.ts` stops turning `auditFields` into `auditData`, and case 6b in `verify-data-parsers.ts` goes with it.
   - The local `asObject` merges with `asFieldMap` in `core-record-parser.ts`: one helper.
   - **Keep** `auditFields` in `AUDIT_BLOCK_KEYS` (`_lib/record-guards.ts`): `withoutClientAudit` strips it from what the browser sends, so a maker can't name another inputter under that name. Remove it only once the core confirms it never reads `auditFields`.
6. `serverConfig.grpc` and `SERVICE_PROTOCOL` in `src/lib/core-config/server.ts`; the `host:port` address check and old endpoint comments in `env-schema.ts` and `common-schema.ts`.

### 8.2 Rename

| Old                                                  | New                                   | Where                                                                                                                                                                                                                                                                       |
| ---------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/lib/infra-grpc/`                                | `src/lib/infra-core/`                 | folder, every `@/lib/infra-grpc` import, and in `scripts/verify/verify-layers.ts` the header comment, `EXCLUDED`, `SERVER_SPECIFIERS` and `SEALED_DIRS` (lines 10, 25, 46, 51; remove `@grpc/` from `SERVER_SPECIFIERS`); `LAYERS` matches `lib/infra-` and needs no change |
| `GrpcEnvelope`, `grpcEnvelopeSchema`                 | `CoreEnvelope`, `coreEnvelopeSchema`  | `common-schema.ts` and every user                                                                                                                                                                                                                                           |
| `buildGrpcEnvelope`                                  | `buildCoreEnvelope`                   | `src/app/api/_lib/envelope.ts` and the three routes                                                                                                                                                                                                                         |
| `grpcLogger` (`"GRPC"`)                              | `coreLogger` (`"CORE"`)               | `dispatch.ts`                                                                                                                                                                                                                                                               |
| `scripts/verify/verify-infra-grpc.ts`, `verify:grpc` | `verify-infra-core.ts`, `verify:core` | file, `package.json`, `verify-all.ts`                                                                                                                                                                                                                                       |

### 8.3 Settings

1. Remove `GRPC_HOST`, `GRPC_USE_TLS`, `GRPC_TIMEOUT_MS`, `GRPC_FINANCIAL_TRANSACTION_TYPES` from `env-schema.ts` and `.env.example`. Remove `"grpc"` from `DATA_SOURCE`.
2. **Production `.env`, a one-time edit, no aliases:** delete the four `GRPC_*` lines, set `DATA_SOURCE=rest`, add `CORE_URL` and `CORE_TIMEOUT_MS`, and check every `SERVICE_<NAME>_URL` is the service's http(s) base URL, without /transaction. Do it in the same deploy as this phase.

### 8.4 Documentation

Update every file that describes gRPC or the old modes:

- `AGENTS.md`: the request path, runtime switches (`DATA_SOURCE=rest`), the commands table (`proto:gen` and `verify:grpc` go, `verify:core` comes), "never gRPC or Redis" in the opening line, and the RIDASHL entry in the architecture map (rights `S L ID Q N U M H A D R`; form modes `IDLE` / `VIEW` / `EDIT`).
- `docs/devs/`: `PRODUCTION_OPERATIONS.md`, `PROJECT_ROADMAP.md`, `PROJECT_TREE.md`, `MODEL_AND_FORM_CONFIG.md` (GFC is gone), `README.md`, `ARCHITECTURE_AUDIT_CHECKLIST.md`, `MASTER_AUDIT_RUNBOOK.md`.
- `docs/manual/`: the three form modes and the `I` shortcut, Hold, password change and inquiry totals.
- Unit READMEs: `src/lib/infra-core/README.md` (rewritten), `core-config`, `data-parsers`, `cbs-inquiry-spec` and `cbs-inquiry-engine` (paging), `cbs-screen` (the three form modes), `cbs-access` (rights 1:1, the 6.3 button table).
- **Extension checklists**, so the system grows without a plan like this one:
  - a new record function (`cbs-access` README): add it to `CbsRecordFunction`, a row in `CBS_REQUEST_PAIRS` (1.3), a factory method (6.4) and, if a button sends it, a row in `RECORD_ACTIONS` (6.3); its right exists by itself, 1:1.
  - a new button (`cbs-access` README): one row in `RECORD_ACTIONS`, with the state that shows it, the pair it sends and its right. No enabled-when rule: the core answers.
  - a new kind of screen (`cbs-screen` README): it declares its own states, as forms and inquiries do; it never borrows record function letters.
  - a new screen that edits records (`cbs-screen` README): it calls `useRecordLifecycle` and `resolveLoadedState` and never writes its own insert-or-update or re-read.
  - a new microservice (`PRODUCTION_OPERATIONS.md`, already there): one `SERVICE_<NAME>_URL` base URL; no code change.

### Check

- `pnpm lint:fix`, `pnpm typecheck`, `pnpm verify:all`, `pnpm knip` (no unused files, exports or packages), `pnpm deprecated`.
- Search for leftovers: `grpc`, `protobuf`, `proto`, `GNI`, `GRL`, `SBI`, `GFC`, `GMC`, `SMC`, `SFC`, `GUM`, `HLD`, `INQ`, `AUT`, `recordFunctionOfMode`, `REQUEST_TYPE_RIGHTS`, `recordSaveData`, `extractInquiryTotal`, `CbsRecordFunction.INPUT`, `auditFields`, `.list`, `.items`, `menuTree`. Only intended hits remain (for example the `HLD` record status, and `auditFields` in `AUDIT_BLOCK_KEYS` until the core confirms).
- `pnpm build`, then `pnpm start` with the production-style `.env`.

**Done when:** no gRPC code, package, setting or doc remains, and every gate is green.

## Deviations from the plan

Where the work differed from the plan as first written, newest last. The phase text above already describes what was done; this log keeps what the plan said and why it changed. Add a row in the same change as the deviation.

| Phase | The plan said                                                                                                                                                                                                                                               | Done instead                                                                                                                                                                                                                                                                                                    | Why                                                                                                         |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| 1.1   | `CbsCommandLetter` as a literal union                                                                                                                                                                                                                       | Derived from `CBS_FUNCTION_CODES` (an `as const` array); `command-resolver.ts` reads the same array                                                                                                                                                                                                             | One list of letters; the resolver can't accept the send-only `N` / `U` / `M` as typed letters               |
| 1.6   | Core paths in `serverConfig.core.paths`                                                                                                                                                                                                                     | Phase 1 shipped them there; Phase 2 moved them to `CbsCorePath` in `src/types/protocol.ts`                                                                                                                                                                                                                      | Fixed paths are constants, not settings                                                                     |
| 2     | Session `userId` = `data.userId`                                                                                                                                                                                                                            | `data.user.signOnName`, until the deployed core sends `userId`                                                                                                                                                                                                                                                  | The deployed core doesn't send `userId` yet. Four-Eyes holds only if the core stamps makers the same way    |
| 2–8   | An offline mock core on REST: `sendToCore` as the one offline / live switch, mock login (2.5) and logout (3.1), mock wiring in the transport (4.3, 4.4), a REST offline core (4.6), new `verify:mock` cases, offline walk-throughs, mock cleanup (8.1, 8.4) | Removed from the plan. `sendToCore` posts only to the live core, and login and logout go there whatever `DATA_SOURCE` says. `mock/` restored to the Phase 1 commit and left as it is                                                                                                                            | Owner decision (2026-12-09): live core only; the mock's future is decided later, before Phase 8             |
| 2     | `verify:parsers` 3, `verify:schemas` 3, `verify:mock` 2 fail until Phase 7                                                                                                                                                                                  | The two live-contract cases rewritten in Phase 2; `verify:mock` untouched (passes on the unchanged mock)                                                                                                                                                                                                        | A red suite hides new breakage; the login contract is final                                                 |
| 2     | `accessibilitySchema` cleanup in Phase 8 (8.1 step 5)                                                                                                                                                                                                       | Done in Phase 2 (2.2 step 5): `accessibility` is a plain array                                                                                                                                                                                                                                                  | The parser is the only source of rights                                                                     |
| 2     | Not in the plan                                                                                                                                                                                                                                             | `.env.example`: `rest` in the header, `CLIENT_ID` for both transports, `NEXT_PUBLIC_APP_KEY` and `NEXT_PUBLIC_MAX_OPEN_TABS` listed; docs updated: `AGENTS.md` runtime switches, `infra-grpc` and `data-parsers` READMEs, `PROJECT_ROADMAP.md`; `verify-api-live.ts` signs in with `restLogin` (2.4 steps 4, 5) | The template and docs must match the code                                                                   |
| 3.2   | The memory sweep keeps the global lifetime as an upper bound                                                                                                                                                                                                | Each memory session is swept by its own lifetime                                                                                                                                                                                                                                                                | A user whose core timeout is longer than `NEXT_PUBLIC_LOGOUT_TIME` would be signed out early with Redis off |
| 3     | Not in the plan                                                                                                                                                                                                                                             | Docs updated: `infra-redis` README rule 4, `PRODUCTION_OPERATIONS.md` (3.2 step 4)                                                                                                                                                                                                                              | The docs must match the code                                                                                |
| 4.1   | The core is REST at `CORE_URL` when `DATA_SOURCE=rest`                                                                                                                                                                                                      | The core is REST at `CORE_URL` whatever `DATA_SOURCE` says (`static` still goes to the mock); `grpc` behaves like `rest` until Phase 8                                                                                                                                                                          | 4.4 removes the gRPC branch, so nothing could serve `grpc` any more; same rule as login                     |
| 4.1   | Old endpoint comments in `env-schema.ts` cleaned up in Phase 8                                                                                                                                                                                              | The `SERVICE_<NAME>_URL` comments and messages that became wrong now (`GRPC_HOST` as the core, "exact URL") rewritten in Phase 4; trailing slashes stripped there                                                                                                                                               | A start-up error must not point at the wrong setting                                                        |
| 4.2   | `toCoreRequest` calls `nowIsoDateTime()`                                                                                                                                                                                                                    | `buildGrpcEnvelope` sets `envelope.dateTime` with `nowIsoDateTime()`; `toCoreRequest` reads it                                                                                                                                                                                                                  | `core-utils` (rank 2) can't be imported by `infra-grpc` (rank 1): `verify:layers` refuses it                |
| 4.4   | `client.ts` deleted in Phase 8 (8.1 step 1)                                                                                                                                                                                                                 | Its gRPC callers (`financialProcess`, `nonFinancialProcess`, the channel pool) deleted in Phase 4; `isStaticMode` and `grpcStatusToHttp` stay until Phase 8                                                                                                                                                     | No dead code: nothing calls them once `dispatch` is REST only                                               |
| 4     | Not in the plan                                                                                                                                                                                                                                             | Docs updated: `infra-grpc` and `core-config` READMEs, `PRODUCTION_OPERATIONS.md`, `AGENTS.md`, `README.md` (4.4 step 5)                                                                                                                                                                                         | The docs must match the code                                                                                |
| 5.2   | Set `CBS_CONTROLLED_FUNCTIONS = Object.values(CbsRecordFunction)`                                                                                                                                                                                           | `CBS_CONTROLLED_FUNCTIONS` deleted; `verifyUserRecordAccess` checks the function sent itself                                                                                                                                                                                                                    | Nothing read the list once every function is checked; `pnpm knip` would flag it                             |
| 5.1   | `isAllowedPair` replaces the known request type check                                                                                                                                                                                                       | The schema also trims and uppercases `requestType` and `recordFunction`                                                                                                                                                                                                                                         | The pair check normalizes; without this the proxy would forward `' s '` after checking `S`                  |
| 5.2   | `verifyUserRecordAccess` refuses a pair outside the table (403)                                                                                                                                                                                             | Its result's `funcCode` is optional: set only when a right is missing, absent for a refused pair                                                                                                                                                                                                                | A refused pair names no right; the proxy logs the message instead                                           |
| 5.4   | Phase 6 updates the inquiry screen                                                                                                                                                                                                                          | `run-inquiry.ts`, `use-inquiry-runner.ts`, `ops-inquiry.tsx` and `inquiry-table.tsx` (its `total` prop) drop `total` now (the toast reads `hasMore`); the rest stays in 6.6                                                                                                                                     | `pnpm typecheck` must stay green                                                                            |
| 5.6   | Not in the plan                                                                                                                                                                                                                                             | `verifySavedModel` still skips a hold (`PUT` + `H`)                                                                                                                                                                                                                                                             | Behaviour kept: a hold saves nothing live                                                                   |
| 5.7   | Skip the write when `isPendingCopy(reply)`                                                                                                                                                                                                                  | `isCacheableReply` in `cache.ts` is passed to `getOrSet` as its keep-predicate                                                                                                                                                                                                                                  | The rule lives with the cache, beside `resolveCacheDescriptor`, and `verify:redis` tests it                 |
| 5.8   | Take the name from the record                                                                                                                                                                                                                               | Read through `parseBranchDirectory`; the profile shows the code only, the branch switcher the code when the name is empty                                                                                                                                                                                       | Reuses the one branch parser                                                                                |
| 4.1   | Not in the plan                                                                                                                                                                                                                                             | The `DEFAULT_SERVICE` comment in `common-schema.ts` says `CORE_URL` (it still said `GRPC_HOST`)                                                                                                                                                                                                                 | A Phase 4 miss, fixed here                                                                                  |
| 5     | Check: `verify:access`, `verify:schemas`, `verify:inquiry`, `verify:redis`                                                                                                                                                                                  | Also updated: `verify:grpc` 5 and `verify:config` 3.3. `verify:client` fails at 6.2 until Phase 6.4 (`account.save` builds `PUT` + `I`)                                                                                                                                                                         | Both broke on the new pairs; the client factories are Phase 6 work                                          |
| 5     | Not in the plan                                                                                                                                                                                                                                             | Docs updated: `cbs-access` and `infra-redis` READMEs, `AGENTS.md` request path                                                                                                                                                                                                                                  | The docs must match the code                                                                                |

## Answers to the open questions

Every question raised while planning is answered except the three in [Waiting on the core](#waiting-on-the-core). Password change is the one feature left for later.

| Question                                             | Answer                                                                                                                                                                                                                                                                                                  | Used in              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| Where `txnDate` sits in the login reply              | `data.user.txnDate`, as in `rest/auth.json`                                                                                                                                                                                                                                                             | Phase 2              |
| Which user ID the session and `context.userId` carry | `data.userId` from the login reply (`MA0329900`, the token's subject), not `signOnName` (`MA032990`). The deployed core doesn't send it yet, so the session uses `signOnName` until it does (deviation log)                                                                                             | Phases 2, 4.2        |
| Where the loaded `recCurrNumber` goes in a save      | `data.auditData { recCurrNumber }` beside `record`, empty for a new record (the core ignores it for now). The proxy drops every other audit field the browser sends, so a maker can't be faked.                                                                                                         | Phases 4.2, 5.3      |
| `context.servicePath` for the core                   | `default`                                                                                                                                                                                                                                                                                               | Phase 4.2            |
| Microservice token and URL                           | The core's login token; each `SERVICE_<NAME>_URL` is a base URL, and the BFF adds `/transaction`                                                                                                                                                                                                        | Phase 4.1            |
| Inquiry operator case                                | lowercase (`eq`)                                                                                                                                                                                                                                                                                        | Phase 5.5            |
| Screen modes                                         | Screen states, owned by each kind of screen: a form has `IDLE`, `VIEW`, `EDIT`; an inquiry `SELECTION`, `RESULTS`                                                                                                                                                                                       | Phase 6.1            |
| Typed command letters                                | Opening a record needs `S`, whatever the letter; `I` asks for `EDIT`, and the loaded record decides; no letter or any other letter opens `VIEW`; inquiry row buttons use the same check; saved tabs and URLs hold only the new states, with no mapping (not live)                                       | Phases 6.1, 6.2      |
| Which copy a read returns                            | The core decides: `GET` + `S` returns the copy to work on, with its status, and the screen takes its state from that reply. Runtime config, the menu and the proxy's checks take the copy the core returns; the app adds no rule of its own (question 1 in [Waiting on the core](#waiting-on-the-core)) | Phases 5.5, 5.6, 6.8 |
| Audit data                                           | Optional, never guessed. Missing, `null` or empty counts as no audit, cleaned up once in `flattenCoreData`, which reads it beside or inside `record` until a core sample shows which. Without it there is no maker, so only Authorize and Reverse are off                                               | Phases 1.5, 5.6, 6.3 |
| Buttons                                              | Each button sends one record function. The app checks only the right and Four-Eyes before sending; the core decides whether the action is allowed, the form shows its answer and re-reads. No separate Reject: Reverse on a pending copy is a reject, and the core knows which                          | Phases 6.2, 6.3      |
| Screen state after an action                         | The same for the form and every designer: re-read the record, then `EDIT` after a Hold and `VIEW` after Commit, Authorize, Reverse or Delete; `IDLE` when the record is gone                                                                                                                            | Phases 6.2, 6.7      |
| Inquiry paging                                       | `showPagination` on: pages of `perpageItem` with First, Prev and Next; off: one page of `INQUIRY_UNPAGED_MAX_ROWS` (500), with a warning when more rows exist                                                                                                                                           | Phases 5.5, 6.6      |
| Designer actions                                     | Each designer keeps the actions it has today, through the same `useRecordLifecycle` as `OpsForm`; Menu Designer still saves and authorizes only                                                                                                                                                         | Phase 6.7            |
| Where each rule lives                                | One owner per concern: the table in [Design principles](#design-principles)                                                                                                                                                                                                                             | every phase          |
| The `I` right                                        | Gone: Commit needs `N` or `U`, Hold `H`                                                                                                                                                                                                                                                                 | Phase 6.1            |
| The menu                                             | One menu for everyone: `MENU.TREE` record `MENU.ONE`. Later one per role, read by the user's `roleId`; only the menu query changes                                                                                                                                                                      | Phase 6.4            |
| Rights                                               | All rights for every user, through `DEFAULT_ACCESSIBILITY`. Later from `data.userActivity.activities`, turned into rights in the login parser; the shape isn't known yet                                                                                                                                | Phases 1.1, 2.2      |
| How a lookup gets every row                          | `perPage` = `NEXT_PUBLIC_LOOKUP_PAGE_SIZE` (default 1000), `curPage: 1`, warning on a full page                                                                                                                                                                                                         | Phases 1.6, 6.4      |
| Form and model                                       | Read separately; the model ID is the part of the form ID before the comma; `CONFIG.FORM` holds the layout                                                                                                                                                                                               | Phase 6.8            |
| Live core for `verify:api`                           | Reachable from the dev machine                                                                                                                                                                                                                                                                          | Phase 7              |
| Hold                                                 | `PUT` + `H` with the whole draft; needs the `H` right; reopened with `GET` + `S`, status `HLD`                                                                                                                                                                                                          | Phases 4 to 7        |
| Change password                                      | `/api/change-password` answers 501 until the core provides it                                                                                                                                                                                                                                           | Phase 5.9            |
