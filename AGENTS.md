<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Janata CBS Workbench — Agent Guide

A production core-banking frontend + BFF: Next.js 16 (App Router), React 19, Tailwind v4, Biome, Zustand, TanStack Query, Zod. The browser reaches the Java core only through `/api/proxy`, never the core's REST API or Redis.

## 0. How to work here

- **Smallest safe change.** Fix what was asked; don't refactor around it. Justify every new file. Before writing:
  1. **Does it need to exist?** Skip anything not asked for, and name what you skipped in one line.
  2. **Map the reach**: grep every caller of what you touch, plus fixtures, `mock/`, config, docs and the three compatibility boundaries (§1).
  3. **Reuse before writing**: an existing `src/lib` unit or component, then the platform, then an installed dependency. Never add a dependency for a few lines.
  4. **Fix the root cause once**, in shared code (the compiler, engine or `src/lib` unit), never per caller or per screen.
  5. **Moved or merged code keeps its validation and error handling.**
  6. **New logic that isn't trivial gets a test**: propose a case for the matching `verify:*` suite (suites need the owner, see below), never an ad-hoc assert or a new test framework.
- **Never commit or push** unless the owner asks. Leave changes in the working tree for review.
- **Commit message**: one line, `type(scope):short lowercase summary` (no space after the colon), matching `git log`, for example `fix(auth):redis sessions safe rate limits and server checked branch`. No body, no `Co-Authored-By` or AI attribution trailer.
- **Before amending or rewriting history**, check `git reflog`: the owner may have reset or committed in between. Never amend a commit you didn't make.
- **Stop and ask** before touching a compatibility boundary (§1), weakening a security check, or changing a `verify:*` suite.
- **Report honestly**: say what you verified, what you couldn't (for example, no live core), and what is left.

## 1. Quality gates (every task)

`pnpm lint:fix`, `pnpm typecheck` and `pnpm verify:all` (or the `verify:*` suite for each module you changed). All must be clean. There is no CI, so these gates are the only check before production.

Before saving any file:

- **DRY**: delegate to `src/lib` (access → `@/lib/cbs-access`, dirty → `@/lib/cbs-record`, hotkeys → `@/lib/cbs-hotkeys`).
- **Zero legacy in code**: no shims, deprecated aliases or dual params (`?id=`).
- **No dead code**: delete unused exports, imports, props, branches and files in the same change.
- **Logging**: `logger` from `@/lib/core-logger` (it masks PII), never `console.*`. Biome's `noConsole` enforces this; only `core-logger` and `scripts/` are exempt.
- **Production compatibility**: persisted browser data (`WorkbenchTab`, session, popup drafts), the core wire contract (the REST `{ context, data }` body, request types, control and field names) and operator-facing commands, aliases and `/screen/...` URLs must stay compatible or ship a migration. **Flag any change to them to the owner.** The system isn't launched yet, so until launch persisted browser data needs no migration (`.agents/rules/00-core-pillars.md` §1).
- **No magic strings**: enums from `@/types` (`CbsRecordFunction`, `CbsRecordStatus`, `CbsRequestType`, `CbsControlTable`, `CBS_SCREEN_MODES`, `CBS_IDLE_MODE`); routes and keys from `clientConfig`.
- **No fake IDs**: never `Date.now()`; record IDs come from input or the core (`GET` + `ID`).
- **Size budget**: components ≤ 300 lines (350 if cohesive); hooks, helpers and stores ≤ 250 (280). Split along real responsibilities only.

## 2. Commands

```bash
pnpm install            # Node 20+
cp .env.example .env.local  # offline: DATA_SOURCE=static + CACHE_ENABLED=false
pnpm dev                # dev server
pnpm build              # production build
pnpm start              # next start; warns it does not support output: "standalone" (production runs .next/standalone/server.js)
pnpm lint               # Biome check only (no writes)
pnpm lint:fix           # Biome format + safe fixes
pnpm format             # Biome format only (writes)
pnpm format:check       # Biome format check only (no writes)
pnpm typecheck          # tsc --noEmit
pnpm ui:add <name>      # add a shadcn/Base UI primitive (never hand-edit src/components/ui/)
pnpm cache:clear        # flush the Redis cache
pnpm cache:inspect      # list cached keys
pnpm knip               # unused files, exports and dependencies (Knip)
pnpm deprecated         # usages of @deprecated symbols (scripts/tools/check-deprecated.ts)
```

Verification suites are standalone `tsx` scripts in `scripts/verify/` (not Jest/Vitest; no per-case filter). Run one directly with `pnpm exec tsx scripts/verify/<file>.ts`.

| Suite              | Covers                                                | Suite            | Covers                                                                                                            |
| ------------------ | ----------------------------------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------- |
| `verify:all`       | the 18 below (no `api`); shows output only on failure | `verify:layers`  | ranks, barrels, client/server boundary (strict, no allowlist)                                                     |
| `verify:access`    | RIDASHL, Four-Eyes                                    | `verify:command` | grammar, aliases, RBAC                                                                                            |
| `verify:client`    | payload factories                                     | `verify:record`  | deltas, dirty state                                                                                               |
| `verify:form-spec` | form compiler                                         | `verify:inquiry` | inquiry spec                                                                                                      |
| `verify:schemas`   | Zod contracts                                         | `verify:parsers` | wire parsers                                                                                                      |
| `verify:config`    | env, services                                         | `verify:logger`  | PII redaction                                                                                                     |
| `verify:utils`     | formatters, storage, IDs                              | `verify:core`    | REST transport, what the proxy sends the core                                                                     |
| `verify:redis`     | cache, sessions                                       | `verify:mock`    | offline core                                                                                                      |
| `verify:screen`    | screen, popups                                        | `verify:api`     | **live** REST core at `CORE_URL`, read-only (`TEST_USERNAME` / `TEST_PASSWORD`); run before shipping wire changes |
| `verify:store`     | stores, providers, tabs                               | `verify:hooks`   | React hooks, opening and saving on `OpsForm` and every designer, the designers' audit panel                       |

## 3. Invariants

1. **Layers**: `app → features → components → hooks → store → lib/cbs-*, core-utils → lib/infra-*, core-config, core-logger, data-parsers → types, data-schemas`. Defined in `LAYERS` (`scripts/verify/verify-layers.ts`). `src/lib` never imports store, hooks, components, features or app; it notifies upward via `registerCommandAdapter` / `notifyUser`. Import units only through `index.ts` (or `server.ts`); some barrels are at sub-feature level (`@/features/operations/forms`).
2. **Server boundary**: `infra-*`, `core-config/server.ts` and `src/proxy.ts` are `server-only`. Validate everything from outside (route bodies, Server Action args, URL params, cross-window messages) with `data-schemas` + `.safeParse()`. Server Actions are public endpoints.
3. **Four-Eyes**: the inputter never verifies, authorizes or rejects their own record. Enforced **twice**: the UI disables Verify, Authorize and Reject (`evaluateCbsAccess`), and the proxy loads the pending copy before every verify, authorize or reject and refuses the maker with 403, or any record it can't read or that names no maker (`verifyFourEyes`). Never weaken either check. The screen lets only its maker discard a held draft; the core decides.
4. **Navigation**: screens open only via `cbsCommand.execute("…")` or `data-cbs-command`, never `<Link href="/screen/…">` or `router.push()`.
5. **Mutations**: through `useIdempotentSend().sendMutation()` (adds the required UUIDv4 key). One toast per failure, raised by `cbs.send()`.
6. **Styling**: semantic tokens only (`bg-primary`, `border-border`), no numbered colours; `h-8 text-xs`, 12-column grid, `font-mono` amounts and IDs; `cn()` for classes.
7. **Next.js 16**: `cookies()`, `headers()`, `params` and `searchParams` are Promises; `await` them.

## 4. Architecture map

- **Rights (RIDASHL)**: one right per record function (`CbsRecordFunction`), 1:1: `S` See, `I` Input (maker), `L` List, `ID` New ID, `Q` Query, `N` Insert only, `U` Update, `M` Upsert, `H` Hold, `V` Verify (a step before Authorize at level 2 or more), `A` Authorize (checker), `D` Delete (a live record, or one's own held draft), `R` Reject (a pending record; the core calls it reverse). Forms are `IDLE` / `VIEW` / `EDIT`; a record opens with `GET` + `S`, `I` (to edit, locked), `A`, `D` or `R`. Buttons are rows of `RECORD_ACTIONS` (state, right, the open function and status it acts on, Four-Eyes), enabled by `evaluateCbsAccess`. An open record shows every `VIEW` and `EDIT` button, disabled where not allowed. The status is the core's `auditData.recordStatus` (`""` LIVE, `INAU`, `IHLD`, `REVE`, `VERF`, `HNAU`; a missing one is LIVE), and the core still answers (`src/lib/cbs-access/README.md`).
- **Runtime switches** (`.env.local` from `.env.example`), independent of each other: `DATA_SOURCE=static` uses the in-memory REST core in `mock/` (`@mock/core`, `@mock/db`; add a table for new offline screens, then `verify:mock`), `rest` (the default) is the REST core at `CORE_URL`. `sendToCore` is the one offline / live switch: with `static` the mock answers login, logout and every transaction, and the REST request and reply path runs as it does live. `CACHE_ENABLED=true` uses Redis at `REDIS_URL` for sessions, login limits and the spec cache. With it off, or with Redis down, those fall back to per-process memory, and Redis takes over again on reconnect. Production: `rest` + cache on.
- **Request path**: `cbs.send(payload)` → `POST /api/proxy`, the payload being the core's REST body `{ context, data }` without the session fields. The proxy: session (401 / 403 on `initLogin`) → `cbsWirePayloadSchema.safeParse` (only pairs in `CBS_REQUEST_PAIRS`, `data` in the core's shape for the record function, 400) → `verifyUserRecordAccess` (the pair again, then one right per record function, 403) → `verifyZeroAuthAccess` (a mutation at `authLevel` 0, from a trailing-comma screen, authorizes in the same step, so it also needs `A`, 403) → save schema for config saves, read schema for config holds (`SAVE_SCHEMAS` / `HOLD_SCHEMAS`) → `buildCoreRequest` (adds user, branch, channel, time and address from the session and config; a save or hold forwards the record without its `auditData`, `withoutClientAudit`) → `resolveAuthLevel` (`src/app/api/_lib/auth-level.ts`: a write from a form gets the level of its saved form, `authNumber`; level 0 stays 0; any other write carries none, so the core uses the model's) → checks against the stored record, read fresh (`src/app/api/_lib/record-guards.ts`, one read: Four-Eyes on every verify, authorize and reject (`GET` + `A`, the pending copy), the saved table and columns on a MODEL.DEFINITION save (`GET` + `S`)) → for an inquiry search (`GET` + `Q`), `resolveInquiryRequest` (controller, service, fixed selection and branch pin taken from the saved inquiry; the browser sends only the inquiry ID and filter values) → cache (`resolveCacheDescriptor` → `getOrSet`; only `GET` + `S` on a spec table, never a pending copy (`INAU`, `VERF`, `IHLD`, `HNAU`)) → `askCore()` (`src/app/api/_lib/ask-core.ts`: the request in the core's terms where they differ from the app's, CORE_CONTRACT §11) → `dispatch()` (the request posted as it is to the core at `CORE_URL` or a `SERVICE_<NAME>_URL` microservice at base URL + `/transaction`, or mock; an unknown service is a 503; the reply comes back as the core sent it, `data` as `{ recordId, record }`, `{ records }` or `{ recordIds }`, the audit as `auditData`, a list of one stamp, inside `record`) → `autoInvalidateOnMutation`. Other routes: `login`, `logout`, `session`, `change-password`, `cache` (token-guarded). `src/proxy.ts` is the session guard and lets `/screen/*` through for the popup lock screen.
- **Screens**: `resolveScreen()` (`src/features/workbench/registry.tsx`): alias → `BESPOKE_SCREENS` → `INQ` prefix → `OpsInquiry` → otherwise `OpsForm`. Forms and inquiries come from the core's config (`MODEL.DEFINITION`, `CONFIG.FORM`, `INQUIRY`), compiled by `lib/cbs-form-spec` / `lib/cbs-inquiry-spec` and drawn by the `cbs-*-engine` components. Fix rendering in the compiler or engine, never per screen. A bespoke screen needs `MASTER_COMMAND_DEFINITIONS` + `BESPOKE_SCREENS`.
- **Workbench**: `panel` mode = tabs in `WorkbenchShell` at `/dashboard`; `window` mode = popups at `/screen/[id]`, rebuilt from URL + staged draft, synced over `BroadcastChannel` (`CBS_SCREEN_MESSAGE`). Only the main shell runs the idle watcher.
- **Stores**: `session`, `workbench`, `alert` (Zustand, per provider) via `CbsAppStoreProvider`, mounted in `WorkbenchShell` and each popup. The theme is next-themes, in `app/layout.tsx`.
- **Docs**: `docs/devs` and `docs/manual` render at `/devs` and `/manual`. Update them when behaviour changes. Each `src/lib` unit and engine has a README. In `docs/devs`, start with `PROJECT_ROADMAP.md` (reading order) and `PRODUCTION_OPERATIONS.md` (go-live config, cache, Redis outage, unlocking users, adding a microservice). `CORE_CONTRACT.md` is what the frontend needs from the core, built from the core's enums and the REST samples in `mock/db/.rawResponse/rest/`; read it before touching the wire contract (§11 lists where the frontend doesn't follow the core yet), and when the core changes, update it first, then the code.

## 5. Rules & skills (read when the task touches the area)

- `.agents/rules/`: `00-core-pillars` (invariants, compatibility boundaries) · `01-architecture-layers` (ranks, barrels, boundary) · `02-nextjs-and-react19` · `03-cbs-domain-security` (validation, RIDASHL, Four-Eyes) · `04-styling-and-tokens`.
- `.agents/skills/`: `cbs-access-control` · `cbs-client-wire-protocol` · `cbs-command-and-navigation` · `cbs-compact-ui-and-layout` · `cbs-form-and-record-lifecycle` · `cbs-verification-suite` · `documentation-authoring`.

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
