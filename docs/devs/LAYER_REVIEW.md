# Layer-by-Layer Code Review

Use this page to review the codebase, or one change, from the lowest layer to the highest. At each layer it asks three questions: is the code **correct**, will it **scale** (new screens, functions and services without new code paths), and can it be **maintained** (one home for each rule, small files, nothing dead)?

It turns the rules into checks. The rules themselves live in `AGENTS.md` and `.agents/rules/` (`00-core-pillars`, `01-architecture-layers`, `02-nextjs-and-react19`, `03-cbs-domain-security`, `04-styling-and-tokens`). The layer ranks come from `LAYERS` in `scripts/verify/verify-layers.ts`; if this page and the script disagree, the script wins.

> [!NOTE]
> The commands run in Git Bash (or any POSIX shell) from the repository root. A command's hits are **candidates to look at**, not automatic failures: each section says which hits are expected.

> [!IMPORTANT]
> **Resuming a review?** Start at section 15, "Review progress", at the end of this page: it says which layer is open, what has been fixed, what is waiting for later layers, and the next step. In a new chat, ask the agent to read section 15 and continue from its **Next step**.

---

## 1. How to run a review

1. **Choose the scope.** A full review walks every layer. A review of one change walks only the files it touches: list them by layer with the command below, then read each in its layer's section. The checks in section 3 apply to every file either way.
2. **Run the gates** (section 2). A red gate makes reading code pointless; fix it first.
3. **Walk the layers upward**, L0 to L6 (sections 4 to 10), then the offline core (section 11). Everything above stands on the layers below, so a problem low down shows up in many places higher up. Fix it once, in the lowest layer that owns the rule, never in each caller.
   - In each layer, **run its commands before reading files**, then read the files they point to and the files changed since the last review. Reading every file is slow and misses less than you'd hope.
4. **Search each rule by its meaning, not only its name.** When you meet a rule (who may authorize, whether a command opens an inquiry, which state a read leads to), search for the words it is built from (`is`, `has`, `can`, `resolve` plus the noun, and the values it compares). A second copy under another name is the redundancy no command finds. One name must also mean one thing: two different rules sharing a name are as harmful as one rule written twice.
5. **Run the extension tests** (section 12): they show whether the design scales.
6. **Write each finding down** with its severity, layer, file and rule (section 14).

```bash
# Files changed since the branch left main (committed, uncommitted and new), with their layer
{ git diff --name-only "$(git merge-base main HEAD)" -- src mock; git ls-files --others --exclude-standard -- src mock; } | sort -u | awk '
  /^src\/(types|lib\/data-schemas)\//                        { print "L0   " $0; next }
  /^src\/lib\/(core-config|core-logger|data-parsers|infra-)/ { print "L1   " $0; next }
  /^src\/lib\/(core-utils|cbs-)/                             { print "L2   " $0; next }
  /^src\/store\//                                            { print "L3   " $0; next }
  /^src\/hooks\//                                            { print "L3.5 " $0; next }
  /^src\/components\//                                       { print "L4   " $0; next }
  /^src\/features\//                                         { print "L5   " $0; next }
  /^src\/(app\/|proxy\.ts)/                                  { print "L6   " $0; next }
  /^mock\//                                                  { print "mock " $0 }' | sort
```

```mermaid
flowchart BT
  L0["L0 · types, data-schemas<br/>contracts"] --> L1["L1 · infra-*, core-config, core-logger, data-parsers<br/>server, config, logging, parsing"]
  L1 --> L2["L2 · cbs-*, core-utils<br/>banking logic"]
  L2 --> L3["L3 · store<br/>Zustand stores"]
  L3 --> L35["L3.5 · hooks<br/>shared client hooks"]
  L35 --> L4["L4 · components<br/>engines, scaffold, layout"]
  L4 --> L5["L5 · features<br/>screens, designers"]
  L5 --> L6["L6 · app, proxy.ts<br/>routes, API, request guard"]
```

A file may import its own rank or lower, never higher.

---

## 2. Step 0: the automated gates

| Command           | Proves                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------ |
| `pnpm lint`       | Biome: formatting, `noConsole`, restricted imports                                                           |
| `pnpm typecheck`  | the types hold                                                                                               |
| `pnpm verify:all` | the 16 suites, `verify:layers` among them (ranks, barrels, server boundary)                                  |
| `pnpm knip`       | no unused files, exports or dependencies                                                                     |
| `pnpm deprecated` | no use of `@deprecated` symbols                                                                              |
| `pnpm build`      | the production build compiles                                                                                |
| `pnpm verify:api` | the live core answers our reads (needs `TEST_USERNAME` / `TEST_PASSWORD`); run before shipping a wire change |

When `verify:all` fails, rerun the named suite (`pnpm verify:<name>`) to see its full output.

---

## 3. Checks that apply to every layer

- [ ] **Size budget** (`AGENTS.md` §1): components ≤ 300 lines (350 if cohesive), hooks, helpers and stores ≤ 250 (280). A file over budget is split along a real responsibility, not cut in half.
- [ ] **One barrel per unit**: outside code imports a unit's `index.ts` (or `server.ts`), never a file inside it. `verify:layers` enforces it.
- [ ] **A README per `src/lib` unit and engine**, and it still matches the code.
- [ ] **Docs follow behaviour**: when a change alters what a screen, rule or route does, the matching `docs/devs` or `docs/manual` page changes with it.
- [ ] **No fake IDs**: a record ID comes from input or the core (`GET` + `ID`), never from `Date.now()`.
- [ ] **Server Actions** (`"use server"`), in whatever layer they live, are public endpoints: each validates its arguments with a schema and checks the session.
- [ ] **No dead code**: unused exports, props, branches and files go in the same change (`pnpm knip`).
- [ ] **No legacy inside the code**: no shims, deprecated aliases or dual parameters. The only exceptions are the three compatibility boundaries (`.agents/rules/00-core-pillars.md` §1), which the owner must approve.
- [ ] **No magic strings**: codes, modes, routes and keys come from `@/types` and `clientConfig`.
- [ ] **Logging through `logger`** (`@/lib/core-logger`), never `console.*`.
- [ ] **New logic that isn't trivial has a case** in the matching `verify:*` suite.
- [ ] **Names**: files `kebab-case`, components and types `PascalCase`, constants `UPPER_SNAKE_CASE`, hooks `use*`.

```bash
# Files over budget (.tsx over 300, .ts over 250); read each hit against the 350 / 280 allowance
find src -name "*.tsx" -not -path "src/components/ui/*" -print0 | xargs -0 wc -l | awk '$2!="total" && $1>300'
find src -name "*.ts" -not -path "src/components/ui/*" -not -name "*.d.ts" -print0 | xargs -0 wc -l | awk '$2!="total" && $1>250'

# A lib unit or engine without a README (expected: nothing)
for d in src/lib/*/ src/components/cbs-*-engine/; do [ -f "$d/README.md" ] || echo "no README: $d"; done

# Date.now() (expected: timestamps and timers only, such as session expiry and idle or rate-limit
# windows; a value that becomes a record ID or key is a finding)
grep -rn 'Date\.now()' src --include=*.ts --include=*.tsx

# Server Actions (expected: each one parses its arguments with a schema and checks the session)
grep -rln '"use server"' src

# Type escapes (expected: nothing, or a window global with a comment saying why)
grep -rn 'as unknown as' src --include=*.ts --include=*.tsx | grep -v components/ui

# Names exported from more than one file (expected: Next.js route exports such as POST, dynamic,
# runtime and metadata; a hit inside one file is a const and a type sharing a name, which is fine)
grep -rhoE "export (async )?(const|function|type|interface|class|enum) [A-Za-z0-9_]+" src --include=*.ts --include=*.tsx --exclude-dir=ui | awk '{print $NF}' | sort | uniq -d | while read n; do echo "$n: $(grep -rlE "export (async )?(const|function|type|interface|class|enum) $n\b" src --include=*.ts --include=*.tsx --exclude-dir=ui | tr '\n' ' ')"; done
```

A name declared in two files is either one rule written twice (merge it into the lower layer) or two rules sharing a name (rename one). Either way, it is a finding.

---

## 4. L0: types and contracts

**Where:** `src/types/` (enums and tables: `CbsRecordFunction`, `CbsRequestType`, `CBS_REQUEST_PAIRS`, `CBS_SCREEN_MODES`, `CbsRecordStatus`) and `src/lib/data-schemas/` (the Zod schemas for everything that crosses a boundary).

**Correct**

- [ ] Imports only `zod` and other L0 files. No runtime logic beyond schemas, enums and small pure predicates.
- [ ] Every value from outside (route body, core reply, URL parameter, cross-window message, storage) has a schema here, and callers use `.safeParse()`.
- [ ] Types are derived from schemas (`z.infer`), not written twice by hand.

**Scales**

- [ ] A new record function is one entry in `CbsRecordFunction` and one in `CBS_REQUEST_PAIRS`; the proxy's pair check, the rights check and `verify:client` all read that table.
- [ ] Read schemas are lenient and save schemas strict: a draft in progress can be held and reopened before it is valid.

**Maintainable**

- [ ] A code (`"GET"`, `"UA"`, `"S"`) is written as a literal only here. A one-letter function code can't be searched for on its own, so the last command below finds it where it is compared.
- [ ] A change to a wire field name or request type is a compatibility boundary: it needs the owner and a migration.

```bash
# L0 importing anything but zod and L0 (expected: nothing)
grep -rhoE 'from "[^"]+"' src/types src/lib/data-schemas --include=*.ts | sort -u | grep -vE '"(zod|@/types|@/lib/data-schemas|\.{1,2}/[^"]*)"'

# Request types written as literals outside L0 (expected: record statuses and option labels only)
grep -rnE '"(GET|PUT|DEL|REV)"' src --include=*.ts --include=*.tsx | grep -v 'src/types/'

# Record statuses written as literals outside L0 (expected: comments and examples only)
grep -rnE '"(UA|AU|HLD)"' src --include=*.ts --include=*.tsx | grep -v 'src/types/'

# A function, status or request code compared against a literal (expected: nothing)
grep -rnE '(Function|Status|requestType)\)?\s*[!=]==?\s*"[A-Z]{1,3}"' src --include=*.ts --include=*.tsx | grep -v 'src/types/'
```

Suites: `verify:schemas`.

---

## 5. L1: infrastructure, config, logging, parsers

**Where:** `src/lib/infra-core/` (the REST transport to the core and microservices), `src/lib/infra-redis/` (sessions, login limits, spec cache), `src/lib/core-config/` (`client.ts`, `server.ts`, `env.ts`), `src/lib/core-logger/`, `src/lib/data-parsers/`.

**Correct**

- [ ] Every file in `infra-core` and `infra-redis` starts with `import "server-only"`, as do `core-config/server.ts` and `env.ts` (`verify:layers` rule 4).
- [ ] Environment variables are read in `core-config` only.
- [ ] A core reply is flattened once (`flattenCoreData`); parsers take flat records and return typed results.
- [ ] The logger masks PII (passwords, IDs, account and card numbers, tokens) before anything is written.

**Scales**

- [ ] Offline and live differ in one place: `sendToCore` (`DATA_SOURCE=static` or `rest`).
- [ ] A new microservice is one `SERVICE_<NAME>_URL` line, with no code change ([Production Operations](PRODUCTION_OPERATIONS.md) §6).
- [ ] With Redis down, sessions and the cache fall back to memory and recover on reconnect (`verify:redis`).

**Maintainable**

- [ ] The REST body `{ context, data }` is built in one function (`rest-client.ts`); nothing else knows its shape.

```bash
# process.env outside core-config (expected: core-logger's LOG_LEVEL / NODE_ENV only)
grep -rn 'process\.env' src --include=*.ts --include=*.tsx | grep -v 'lib/core-config/'
```

Suites: `verify:core`, `verify:redis`, `verify:config`, `verify:logger`, `verify:parsers`.

---

## 6. L2: banking logic and utilities

**Where:** `src/lib/cbs-access` (rights, Four-Eyes, the `RECORD_ACTIONS` table), `cbs-client` (payload factories, `cbs.send`), `cbs-command` (command grammar, gateway), `cbs-form-spec` and `cbs-inquiry-spec` (compilers), `cbs-record` (dirty state, deltas, record lifecycle states), `cbs-screen` (action bar, workbench bus), `cbs-hotkeys`, `core-utils`.

**Correct**

- [ ] Never imports `@/store`, `@/hooks`, `@/components`, `@/features` or `@/app`. Upward news goes through `registerCommandAdapter` / `notifyUser` (`@/lib/cbs-command`).
- [ ] No React components (`.tsx`) in `src/lib`. Hooks are allowed where a unit owns one (`cbs-hotkeys`).
- [ ] Never imports server-only code: these units run in the browser too (`verify:layers` rule 5).
- [ ] Functions are pure where they can be: same input, same output, and no `window` at import time.

**Scales**

- [ ] A toolbar button is one row in `RECORD_ACTIONS` (state, right, open records it acts on, Four-Eyes); `evaluateCbsAccess` and `resolveCbsActionBar` read the table.
- [ ] A request is built by a payload factory in `cbs-client`, never by hand in a screen.

**Maintainable**

- [ ] **One home for each rule.** Search a rule's name: you find one definition, and only callers. Rights → `evaluateCbsAccess`; dirty state → `evaluateDirty` / `computeDelta`; hotkeys → `useCbsHotkeys`; state after a read → `resolveLoadedState`.
- [ ] Browser storage only through `cbsStorage` (`core-utils`), with keys from `clientConfig`.
- [ ] **Operator commands are a compatibility boundary.** The command grammar, the commands and aliases (`MASTER_COMMAND_DEFINITIONS` in `src/lib/cbs-command/registry/catalog.ts`), and the `/screen/...` URL and its parameters (`popupSearchParamsSchema`) are what operators type and bookmark. Removing or renaming one needs the owner and a migration.

```bash
# React components in lib (expected: nothing)
find src/lib -name "*.tsx"

# Browser storage outside cbsStorage (expected: nothing)
grep -rnE '\b(localStorage|sessionStorage)\.' src --include=*.ts --include=*.tsx | grep -v 'lib/core-utils'

# Commands, aliases and popup URL parameters changed since the branch left main
# (expected: additions only; a removed or renamed one needs the owner)
git diff "$(git merge-base main HEAD)" -- src/lib/cbs-command/registry src/lib/data-schemas/screen-params-schema.ts
```

Suites: `verify:access`, `verify:client`, `verify:command`, `verify:form-spec`, `verify:inquiry`, `verify:record`, `verify:screen`, `verify:utils`.

---

## 7. L3 and L3.5: stores and shared hooks

**Where:** `src/store/` (`session`, `workbench`, `alert`, `theme`, `scoped-store.ts`) and `src/hooks/` (`use-cbs-access`, `use-idle-timeout`, `use-activity-reporter`, `use-single-tab`, `use-container-width`, `use-mobile`).

**Correct**

- [ ] Stores are created per provider (`useLazyStore` / `useScopedStore`) and read only under `CbsAppStoreProvider`.
- [ ] Updates are immutable: never change state or nested objects in place.
- [ ] Browser APIs (`window`, `cbsStorage`) are read after mount, in effects, never during render.
- [ ] Effects clean up their listeners and timers.

**Scales**

- [ ] Stores hold state, not network calls. A store never calls `cbs.send` or `fetch`.
- [ ] A hook combines a store with `lib` logic and adds no rule of its own (`useCbsAccess` only calls `evaluateCbsAccess`).

**Maintainable**

- [ ] What a store persists (`WorkbenchTab`, session, popup drafts) is a compatibility boundary: a shape change needs a migration and the owner.

```bash
# Network calls in stores (expected: nothing)
grep -rnE 'fetch\(|cbs\.send' src/store
```

---

## 8. L4: components and engines

**Where:** `src/components/`: `cbs-form-engine` and `cbs-inquiry-engine` (draw any form or inquiry from its spec), `cbs-screen` (the screen scaffold, header, record lifecycle hooks), `cbs-command`, `cbs-menu`, `cbs-settings`, `feedback`, `layout`, and `ui/` (vendored shadcn / Base UI, never edited by hand).

**Correct**

- [ ] Screen-agnostic: no screen names, and no imports from `@/features` or `@/app`.
- [ ] Mutations go through `useIdempotentSend().sendMutation()` (UUIDv4 key), and a failure raises one toast, from `cbs.send()`.
- [ ] React 19: `ref` as a prop (no `forwardRef`), pure render functions, side effects in effects or handlers.
- [ ] No `dangerouslySetInnerHTML` with data from the core or the user.

**Scales**

- [ ] A rendering bug is fixed in the compiler or engine, never for one screen. One engine draws the running forms and the inspectors of every designer.
- [ ] Screen header buttons use `ActionBtn`, with the disabled reason in its tooltip.

**Maintainable (styling)**

- [ ] Semantic tokens only (`bg-primary`, `border-border`), no numbered colours; `cn()` for classes.
- [ ] `h-8 text-xs`, the 12-column grid, `font-mono` for amounts and IDs, and only `text-2xs` / `text-3xs` below `text-xs`.

```bash
# Direct cbs.send calls outside cbs-client (expected: reads and comments only; every PUT, DEL and
# REV goes through sendMutation())
grep -rn 'cbs\.send(' src --include=*.ts --include=*.tsx | grep -v 'lib/cbs-client/'

# Numbered colours (expected: nothing)
grep -rnE '\b(bg|text|border|ring|fill|stroke)-(red|blue|gray|zinc|slate|green|amber|yellow|orange|neutral|stone|emerald|sky|indigo|violet|rose)-[0-9]{2,3}' src --include=*.tsx | grep -v components/ui

# Arbitrary pixel text, forwardRef, raw HTML, raw key listeners outside cbs-hotkeys (expected: nothing)
grep -rnE 'text-\[[0-9]+px\]' src --include=*.tsx | grep -v components/ui
grep -rn 'forwardRef' src --include=*.tsx | grep -v components/ui
grep -rn 'dangerouslySetInnerHTML' src --include=*.tsx | grep -v components/ui
grep -rn 'addEventListener("keydown"' src --include=*.ts --include=*.tsx | grep -vE 'components/ui|lib/cbs-hotkeys'
```

---

## 9. L5: features

**Where:** `src/features/`: `operations/forms` (`OpsForm`) and `operations/inquiries` (`OpsInquiry`), the designers in `system/` (`model-config`, `form-config`, `inquiry-config`, `menu-designer`), `workbench` (screen registry, popup screen), `auth`, `docs`.

**Correct**

- [ ] Screens open only through `cbsCommand.execute("…")` or `data-cbs-command`, never `<Link href="/screen/…">`, `router.push()` or `router.replace()`.
- [ ] A record opens through `useRecordOpener`, and every action runs through `useRecordLifecycle`, the same for the form and every designer.
- [ ] Sibling features import each other only through their barrels.

**Scales**

- [ ] A config-driven screen needs no feature code: `resolveScreen()` (`src/features/workbench/registry.tsx`) falls through to `OpsForm` or `OpsInquiry`.
- [ ] Heavy bespoke screens are lazy-loaded in the registry.

**Maintainable**

- [ ] Every designer has the same inner shape: `sys-<x>.tsx`, `hooks/use-<x>.ts` (load, validate, wire), the actions hook, the validation mapper, the persistence hook, `fields/`, `components/`. The same **shape** is good: a reader knows where to look. The same **code** in several designers is not: when two designers' actions, persistence or validation-mapping hooks differ only in names, that wiring belongs in one shared unit (`src/components/cbs-screen` or `src/lib/cbs-screen`), and each designer keeps only what is its own.
- [ ] A designer that grows its own rule for rights, dirty state or lifecycle is a finding.

The command below compares the actions, persistence and validation hooks of every pair of designers, with each designer's prefix and name masked (`fc` form-config, `ic` inquiry-config, `md` menu-designer, `mc` model-config; a new designer adds its prefix to both lists). It prints the share of lines that differ, most alike first. Read any pair under about 40% side by side: what they share is wiring that belongs in one unit.

```bash
# Designer hooks that repeat each other (a low share of differing lines = shared code)
mask() { sed -E 's/\b(fc|ic|md|mc|Fc|Ic|Md|Mc|FC|IC|MD|MC)([A-Z_]|\b)/X\2/g; s/(Form|Inquiry|Model)Config|MenuDesigner|(form|inquiry|model)Config|menuDesigner|(FORM|INQUIRY|MODEL)_CONFIG|MENU_TREE/X/g' "$1"; }
for kind in use-%-actions use-%-persistence %-validation; do
  for a in fc ic md mc; do for b in fc ic md mc; do [[ "$a" < "$b" ]] || continue
    fa=$(ls src/features/system/*/hooks/${kind//%/$a}.ts); fb=$(ls src/features/system/*/hooks/${kind//%/$b}.ts)
    d=$(diff <(mask "$fa") <(mask "$fb") | grep -c '^[<>]'); t=$(cat "$fa" "$fb" | wc -l)
    echo "$(( 100 * d / t ))% differ  ${kind//%/$a} vs ${kind//%/$b}"
  done; done
done | sort -n
```

```bash
# Navigation to a screen outside the command gateway, plain or template hrefs (expected: nothing)
grep -rnE 'router\.(push|replace)\([^)]*screen|href=\{?["`]/screen' src --include=*.ts --include=*.tsx
```

---

## 10. L6: routes, API and the request guard

**Where:** `src/app/` (`(auth)`, `(docs)`, `(workbench)` pages; `api/` routes: `proxy`, `login`, `logout`, `session`, `change-password`, `cache`; `api/_lib`) and `src/proxy.ts` (the session guard).

**Correct**

- [ ] `cookies()`, `headers()`, `params` and `searchParams` are awaited.
- [ ] Every API route declares `export const dynamic = "force-dynamic"`.
- [ ] Every body and parameter is checked with a schema (Server Actions: section 3).
- [ ] User, branch and channel come from the session and config, never from the browser (`buildCoreEnvelope`).
- [ ] `authLevel` is the one value the browser chooses: `sendMutation()` stamps it from the command (`0` for a trailing-comma screen). A level-0 mutation authorizes the record in the same step, so the proxy's `verifyZeroAuthAccess` refuses it with 403 unless the user also holds `A`. Never weaken it.
- [ ] Four-Eyes holds on the server: before every authorize and reverse, the proxy reads the record and refuses its maker, and any record it can't read or that names no maker (`verifyFourEyes`). Never weaken it.

**Scales**

- [ ] The proxy runs one fixed order for every request: session → wire schema (`CBS_REQUEST_PAIRS`) → rights (`verifyUserRecordAccess`, then `verifyZeroAuthAccess`) → save / hold schemas → envelope → record guards → inquiry → cache → dispatch → decode → invalidate. A new kind of request fits that order without a new branch.

**Maintainable**

- [ ] Route handlers stay thin: logic lives in `api/_lib` or a `lib` unit, where a suite can test it.

```bash
# API routes without force-dynamic (expected: nothing)
for f in $(find src/app/api -name route.ts); do grep -q 'dynamic = "force-dynamic"' "$f" || echo "missing: $f"; done

# URL parameters cast instead of parsed (expected: nothing)
grep -rn 'searchParams' src/app src/features --include=*.ts --include=*.tsx | grep ' as '
```

---

## 11. The offline core (`mock/`)

- [ ] The mock answers the same REST pairs as the core, through `sendToCore`; the request and reply path runs as it does live.
- [ ] A new offline screen adds its table in `mock/db/`, then passes `pnpm verify:mock`.

---

## 12. Scalability: extension tests

Ask how many places a common change touches. If it needs more than the table says, a rule is duplicated somewhere: find it and move it to its home.

| Change                     | Should touch                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------- |
| A new data screen (form)   | No code: a Model Config record and a Form Design record, both authorized                       |
| A new inquiry              | No code: an inquiry record                                                                     |
| A new bespoke screen       | Its feature, a `MASTER_COMMAND_DEFINITIONS` entry and a `BESPOKE_SCREENS` entry                |
| A new microservice         | One `SERVICE_<NAME>_URL` line                                                                  |
| A new record function      | `CbsRecordFunction` and `CBS_REQUEST_PAIRS`, plus a payload factory method if the app sends it |
| A new toolbar button       | One `RECORD_ACTIONS` row, its look in the header (`LOOKS`) and its handler in the scaffold     |
| A new save rule for config | The save schema, which the screen and the proxy share                                          |
| A new browser storage key  | `clientConfig` and `cbsStorage`                                                                |
| A new offline table        | `mock/db/`, then `verify:mock`                                                                 |

---

## 13. Maintainability signals

| Healthy                                        | Needs work                                      |
| ---------------------------------------------- | ----------------------------------------------- |
| Searching a rule's name finds one definition   | The same check appears in two screens           |
| A unit's README explains what `index.ts` can't | The README describes code that is gone          |
| Files stay inside the size budget              | One file mixes loading, rules and drawing       |
| `knip` and `deprecated` are clean              | Exports kept "for later"                        |
| Every non-trivial rule has a `verify:*` case   | A rule checked only by clicking through the app |
| Comments say why                               | Comments repeat what the code says              |

---

## 14. Writing down a review

Keep findings in one table. Give each a severity and fix in that order:

1. **security**: a check can be bypassed or weakened (rights, Four-Eyes, validation, the server boundary).
2. **correctness**: a wrong result, a crash or lost data.
3. **maintainability**: a duplicated rule, an oversized file, dead code or a stale README.

Within a severity, sort by layer, lowest first, so each fix lands in the layer that owns the rule:

| Severity | Layer | File | Rule | Finding | Fix in |
| -------- | ----- | ---- | ---- | ------- | ------ |
| security | L2    |      |      |         |        |

For the reading order of the codebase itself, see the [Project Roadmap](PROJECT_ROADMAP.md); for the folder map, the [Project Tree](PROJECT_TREE.md).

---

## 15. Review progress

The running record of the current full review. Update it at the end of every step, in the same change as the fixes, so the review can be resumed from any session.

### How a layer moves

1. **Not started.**
2. **Reviewed and fixed**: the agent runs the layer's commands, reads its files, fixes the findings, runs the gates and commits.
3. **Owner audit**: the owner checks the layer's commit against its record below. Corrections go in a follow-up commit.
4. **Done**: the owner says so. Only then does the next layer start.

Findings that belong to a higher layer are not fixed early: they go in the deferred list and are fixed when that layer is reviewed.

### Next step

**The owner audits L0** with the checklists in the three L0 records (the first pass `f6524afc`, the second pass and the owner-led audit below). When L0 is marked done, L1 starts with deferred item D1.

### Status

| Stop | Layer                                                       | Status                     | Commit                                                                                              |
| ---- | ----------------------------------------------------------- | -------------------------- | --------------------------------------------------------------------------------------------------- |
| 1    | L0: `src/types`, `src/lib/data-schemas`                     | Fixed, waiting owner audit | `f6524afc`, `190d43d4`, `987d5964`, `f9516609`, `6fc3fc4b`, `4d0e61df` and the schema family commit |
| 2    | L1: `core-config`, `core-logger`, `data-parsers`, `infra-*` | Not started                |                                                                                                     |
| 3    | L2: `core-utils`, `cbs-*`                                   | Not started                |                                                                                                     |
| 4    | L3 / L3.5: `store`, `hooks`                                 | Not started                |                                                                                                     |
| 5    | L4: `components`                                            | Not started                |                                                                                                     |
| 6    | L5: `features`                                              | Not started                |                                                                                                     |
| 7    | L6: `app`, `proxy.ts`                                       | Not started                |                                                                                                     |
| 8    | `mock/`                                                     | Not started                |                                                                                                     |

Gate baseline after the L0 second pass: `lint`, `typecheck`, `verify:all` (16/16) and `knip` clean; `pnpm deprecated` reports 3 uses of `priority` (deferred item D6); `pnpm format:check` fails on its own script (`--write=false` is not a Biome flag), `pnpm lint` covers formatting meanwhile.

### L0 record (`f6524afc`)

**What changed**

- **Security**: the menu designer's catalog drag is a schema (`menuCatalogActionItemSchema`) read through its own MIME type, so a drop from another window is parsed before it reaches the tree. Both designers read drags through `readJsonDrag` (`src/lib/core-utils/json.ts`).
- **One home per rule**: the 0 to 9 auth level range (`authLevelSchema`, `MAX_AUTH_LEVEL`); the command letters (`CBS_COMMAND_LETTERS`, `isCbsCommandLetter`, and the inquiry `COMMAND_PATTERN` built from them); the inquiry tab state (`inquiryTabStateSchema`, shared with the dock message); menu types (`menuTypeSchema`, used by the menu parser); `DEFAULT_SERVICE`; `InquiryRow` and `InquiryResult` from `z.infer`; JSON + schema parsing (`parseJsonWith`, also used by `cbsStorage.readJson`).
- **Lean**: dead `userGroup` field and the core envelope's never-run checks removed.
- **Names**: `CbsRecordFunction.INSERT` → `INPUT` (wire value still `"I"`), `CBS_FUNCTION_CODES` → `CBS_COMMAND_LETTERS`, `CbsRecordLifecycleStatus` → `CbsRecordStatus`, `CbsControlTable.MODEL_CONFIG` → `MODEL_DEFINITION`.
- **Structure**: form save rules in `form-config-save-schema.ts` and the `PARAMETER` contract in `form-parameter-schema.ts` (the two over-budget files split); `MenuDesignerValidationError` moved to the menu designer as `CbsScreenValidationError<…>`; the data-schemas README lists every file.
- **Tests**: `verify:utils` cases 8.1 and 8.2 (`parseJsonWith`, validated drag data).

**Owner decisions**

- `AUTHLEVEL` (model) and `authNumber` (form) both stay: the core stores both; the frontend only shows and saves them.
- No wire value, persisted browser data or operator command changed. The menu drag's MIME type changed, but drag data lives only inside the page.

**Owner audit checklist**

- [ ] Read the change: `git show --stat f6524afc`, then `git show f6524afc -- src/types src/lib/data-schemas`.
- [ ] Rerun the L0 commands (section 4): only the expected hits.
- [ ] Rerun the gates (section 2): clean except the 3 `priority` uses.
- [ ] Open the menu designer: dragging a catalog item onto the tree and onto a folder still works.
- [ ] Open the form designer: dragging fields and containers still works.
- [ ] Open a model in Model Config: the Authorization Level help text reads "0 to 9".
- [ ] Mark L0 done in the status table.

### L0 second pass (`190d43d4`, `987d5964`)

A file-by-file pass over `src/types`, `src/lib/data-schemas` and the env setup (`core-config`, `.env.example`, `docker-compose.yml`). `190d43d4` holds the types, `common-schema` and env part; `987d5964` the rest. The system is treated as fresh: no reader keeps an old stored shape alive.

**What changed**

- **Security**:
  - `/api/proxy` checks every MENU.TREE save with `menuTreeSaveSchema` (`menu-designer-save-schema.ts`: depth, no empty folder, no command placed twice) and every hold with the read schema, like the other three config tables. The designer validates with the same schema; `validateMenuTreeDomain` is gone.
  - A form's `authNumber` saves only as a whole number from 1 to `MAX_AUTH_LEVEL`.
  - An inquiry search filter is a strict three-key object: the `{ [name]: value }` mirror key is gone from the browser and refused by the proxy.
  - A form drag can't claim a `field` container.
  - Env booleans are strict, and `REDIS_URL` must be `redis://` or `rediss://` when the cache is on.
  - `NEXT_PUBLIC_*` keys are parsed once (`publicEnvSchema`, `core-config/client.ts`) and passed to the Docker build as build args.
- **One home per rule**:
  - The password rules: `PASSWORD_RULES`, shared by the schema and the change-password form, where any non-alphanumeric character counts as special.
  - The widget rules: `widgetIneligibleReason`.
  - One definition of a menu folder: `isMenuFolderNode`.
  - One inquiry criterion type: `InquiryOperatorCriterion`, which replaces `InquiryCriteriaParam`.
  - Control actions and types are built from the menu enums.
- **No legacy**:
  - A form field `WIDTH` is a known token or unset; it is not coerced to `md`.
  - A text date offset is refused.
  - The physical-column unknown-type fallback is gone.
  - Removed fields: `MenuItem.title`, `MenuTreeRecord.id`, the routine `id`, the bare `ID` row-command token (`@ID` and `recordId` stay), and the `RETRY` status.
  - Every "predates a rule" comment now gives the real reason (a held draft).
- **Lean**: dead config keys, exports and banners are removed, as are `.default().optional()` pairs that did nothing (`.prefault({})` fills nested defaults). `FormElementsContainer` and `MenuItem` are derived from their schemas.
- **Tests**:
  - `verify:schemas` 5c: a text date offset is refused.
  - `verify:schemas` 9: an unknown width is refused and a null one is unset.
  - `verify:schemas` 10d: no extra filter key.
  - `verify:inquiry` 2.1: no mirror key.
  - Five test records gained the form defaults. `verify:core-config` 2b reads `publicEnvSchema`.

**Owner decisions**

- Fresh system: no fallback or comment for old stored data. Leniency stays only for held drafts and what the core sends today.
- A form's authorization level is 1 to 9; a model's `AUTHLEVEL` stays 0 to 9.
- Row-command key words: `@ID` and `recordId`.
- `USE_HTTPS` stays `false` for now.
- Still open:
  - A 32-character minimum for `CACHE_INVALIDATE_TOKEN`.
  - Maximum lengths for the login username and password, which must match the core.
  - Whether the core accepts any special character in a password.

**Owner audit checklist**

- [ ] Read the diff: `git diff 190d43d4 -- src/types src/lib/data-schemas scripts/verify src/app/api/proxy/route.ts src/lib/cbs-inquiry-spec/criteria-mapper.ts src/lib/data-parsers/menu-designer-parser.ts src/features/system/menu-designer`.
- [ ] Rerun the L0 commands (section 4) and the gates (section 2).
- [ ] Menu designer: Validate flags an empty folder, a command placed twice and a fifth level. The mock `MENU.ONE` places `INQ USER.MGT.NAU.LIST` twice: remove one copy, then save.
- [ ] Form designer: an Authorization Level of 0 or 10 can't be saved; clearing it saves 1.
- [ ] Run an inquiry with filters: results come back and the request body carries no mirror key.
- [ ] Mark L0 done in the status table.

### L0 owner-led audit (`f9516609`, `6fc3fc4b`, `4d0e61df` and the schema family commit)

An owner-led pass over every `data-schemas` file for keys that claim something untrue, rules defined twice, and legacy leniency.

**What changed: common-schema**

- **One check per thing**: the core's audit block is no longer checked by its own schema (`coreAuditSchema`) before `flattenCoreData` cleans it; the key is `z.unknown().optional()`. A record whose audit block is malformed now flattens with no audit instead of reaching the screen unflattened.
- **Types that tell the truth**:
  - `CoreEnvelope` and `ApiResponse` are plain types: neither schema was ever parsed, so their `.default()`s never ran. `clientIp` and `dateTime` are required (`buildCoreEnvelope` always sets them).
  - `auditDataSchema.recStatus` no longer allows `""`: the cleaner drops it before any schema runs. The 7 mock inquiry records that held `recStatus: ""` lost the line.
  - The browser request requires `recordFunction` (the pair check already refused a missing one). `controlName` stays optional: an inquiry search sends none, and the proxy takes the saved inquiry's table.
  - `servicePath` is a service name or missing; `""` is refused (the browser never sends it).
- **Tests**: `verify:schemas` 7 dropped its `apiResponseSchema` check (a hand-made sample that could not fail); `verify:core-config` 3.3 now expects `""` to be refused; five test envelopes gained `clientIp` and `dateTime`.

**What changed: auth-schema and env-schema**

- The session user has no defaults: the login parser fills every field, so its defaults live in one place. `userStatus` is gone (always 1: an inactive user never gets a session), and with it the profile tab's Active/Inactive label.
- Every blank env value (`KEY=`) means "not set" and takes the default; before, a blank number was refused or silently `0`, and blank text silently `""`. Booleans use `z.stringbool`. `LOG_LEVEL` has no default here (the logger owns it). `REDIS_URL` has no default: with the cache on, a missing URL stops start-up instead of pointing at localhost.

**What changed: the config families**

- One stored auth level reader, `storedAuthLevelSchema` (blank reads as 1), for a model's `AUTHLEVEL` and a form's `authNumber` (the schema part of D1).
- Inquiry text settings are trimmed once in the read schema; the save rules no longer trim each one (the readers above L0 are D17).
- The widget helpers take `PropertyType` / `FormWidgetType` only; their callers already normalise. `resolvePhysicalLength` lost the `fallback` every caller filled with the default.
- `orderIndex` is gone from menu items: the array order is the menu order. The designer, parser and mock menu no longer write it.
- Model records and columns keep unknown keys: the core's models carry keys the designer doesn't edit (`VIEWDEF`, `IDROUTINE`, `PREDIFINEID`, `AUTHORIZE`, `FIELDBASED` in the old core's samples), and a save sends the whole record.
- The read/save wording says what a held draft still needs (a model's table name, description, table type, service path and column names; a form field's name; a menu's description and item labels).

**Owner decisions**

- `userStatus` and `orderIndex` removed; `TRANSFORM: "none"` stays until L2 (D18).
- Still open: whether the REST core keeps keys in a CONFIG.FORM, INQUIRY or MENU.TREE record beyond those the schemas list. Those records drop unknown keys on save, so any such key would be deleted; check against a REST sample.

**Owner audit checklist**

- [ ] Read the diffs: `git show --stat f9516609 6fc3fc4b 4d0e61df` and the schema family commit.
- [ ] Open a record and an inquiry: the audit panel and the results show as before.
- [ ] Settings → Profile: the user ID shows, with no Active label.
- [ ] Menu designer: add, move and delete items, then save; the order on the sidebar follows the tree.
- [ ] Model designer: open a model, change a description, save; the model's other keys survive (check the record at the core).

### Deferred findings

Found while reviewing a lower layer; fixed when their layer is reviewed.

| ID  | Layer          | Where                                                                                                                                                | Finding                                                                                                                                                                                                                             | Fix                                                                                                                 |
| --- | -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| D1  | L1 (and up)    | `model-config-parser.ts`, `model-config-schema.ts`, `cbs-auth-level.tsx`, `form-handler.ts`, `use-mc-persistence.ts`, `api/_lib/envelope.ts`         | The default auth level `1` is written in six places; the parser repeats the read schema's "empty means 1"                                                                                                                           | One `DEFAULT_AUTH_LEVEL` beside `MAX_AUTH_LEVEL`; the parser relies on the read schema                              |
| D2  | L2             | `src/lib/cbs-screen/more-actions.ts`                                                                                                                 | Reads and writes `sessionStorage` directly and casts `JSON.parse`, bypassing `cbsStorage`                                                                                                                                           | Use `cbsStorage` with a key from `clientConfig`                                                                     |
| D3  | L5             | `menu-tree-ops.ts`, `use-canvas-dnd.ts`                                                                                                              | The "is a folder" rule is re-derived instead of calling `isMenuFolderNode`; `use-canvas-dnd.ts` ignores `GROUP`, so it differs                                                                                                      | Call `isMenuFolderNode` (owner to confirm the `GROUP` behaviour change)                                             |
| D4  | L5             | `menu-tree-ops.ts`                                                                                                                                   | Dead `as MenuType` / `as MenuAction` casts                                                                                                                                                                                          | Remove                                                                                                              |
| D5  | L5             | `action-inspector.tsx`                                                                                                                               | `PRESET_MODES` hand-lists the command letters                                                                                                                                                                                       | Derive from `CBS_COMMAND_LETTERS`                                                                                   |
| D6  | L4, L6         | `sidebar-header.tsx`, `dashboard/page.tsx`                                                                                                           | 3 uses of the deprecated `priority` (`pnpm deprecated`)                                                                                                                                                                             | Replace with the current API                                                                                        |
| D7  | security       | `DEFAULT_ACCESSIBILITY` (`src/types/access.ts`)                                                                                                      | Every user gets every right until the core sends rights                                                                                                                                                                             | Blocked on the core; replace the one line when the login reply carries rights                                       |
| D8  | L2             | `src/lib/cbs-client/queries/lookups.ts`                                                                                                              | The core's `CONTROL` records become commands with `as` casts: an unknown `controlAction` / `controlType` passes unchecked and opens as a tab with no icon                                                                           | Parse each record with the control schema; an unknown value falls back to `SCREEN` / `FORM` and is logged           |
| D9  | L1             | `src/lib/data-parsers/model-config-parser.ts` (`extractModelConfigRecord`), used by `api/_lib/record-guards.ts`                                      | Returns the saved model from the core unparsed (a cast); the proxy's saved-model check compares against it                                                                                                                          | Parse with `modelConfigRecordSchema`; refuse the save (503) when the stored model doesn't parse                     |
| D10 | L2             | `src/lib/cbs-form-spec/field-normalizer.ts` (`deriveSemanticWidth`), `src/lib/cbs-form-spec/field-rules.ts` (`condition.operator \|\| "eq"`)         | Both repeat work the form schema now does: the width is lowercased and trimmed again (the schema only lets a valid token through), and the operator falls back to `eq` (the schema's default)                                       | Use `width` as given when set; use `condition.operator` directly                                                    |
| D11 | L1             | `src/lib/data-parsers/menu-designer-parser.ts` (`normalizeNode`, `sanitizeMenuTreeNode`)                                                             | Old alternative keys are still read (`children ?? items`, `id ?? menuId`), and the serializer has its own idea of a folder (`children.length > 0`), a third beside `isMenuFolderNode`                                               | Read only `children` and `id`; use `isMenuFolderNode`                                                               |
| D12 | L1, L6         | `src/lib/data-parsers/form-config-serializer.ts` (`frmRoutine` guards), `src/app/api/_lib/inquiry.ts` (`curPage ?? 1`)                               | Fallbacks the L0 schemas now make dead: `frmRoutine` and its lists are always filled, `curPage` defaults to 1                                                                                                                       | Drop the `?.` / `\|\| []` guards and the `?? 1`                                                                     |
| D13 | L1             | `src/lib/data-parsers/core-record-parser.ts` (`flattenRecord`)                                                                                       | The audit block is read beside `record`, then inside it, "until a core sample shows which": the old core put it inside the record, the mock puts it beside, and there is no REST sample yet (`mock/db/.rawResponse/rest/` is empty) | When a REST reply sample lands, read the one place the core uses                                                    |
| D14 | L1             | `src/lib/infra-core/rest-client.ts` (`CoreTransactionReply`, `toCoreRequest`)                                                                        | `CoreTransactionReply` is a third copy of the reply shape (`ApiResponse` with every key filled and the status not yet checked); `toCoreRequest` fills `servicePath` again although every envelope already has one                   | Derive the reply type from `ApiResponse`; send `envelope.servicePath` as it is                                      |
| D15 | L5             | `src/features/workbench/standalone-screen.tsx` (`SESSION_RESTORED`)                                                                                  | A popup applies the session from a cross-window message with `payload as CurrentUser`, unchecked; AGENTS.md requires every cross-window message to be parsed                                                                        | `currentUserSchema.safeParse(payload)`; ignore the message when it fails                                            |
| D16 | L1             | `src/lib/core-logger/index.ts`                                                                                                                       | The logger casts `process.env.LOG_LEVEL` without a check and repeats the level list in its own `LogLevel` type, beside `envSchema.LOG_LEVEL`                                                                                        | Export `LOG_LEVELS` from env-schema; the schema and the logger both use it, and the logger ignores an unknown level |
| D17 | L1, L2, L5, L6 | `inquiry-config-serializer.ts`, `criteria-mapper.ts`, `column-compiler.ts`, `command-resolver.ts`, `filter-criterion-row.tsx`, `api/_lib/inquiry.ts` | Trim (and `?.` / `\|\| ""` guard) inquiry text the read schema now trims once: names, labels, the locked operator, positions, commands, controller and service path                                                                 | Use the parsed values as they are                                                                                   |
| D18 | L2, L5         | `field-rules.ts`, `field-override-badges.ts`, `use-field-rule-view.ts`, `fieldTransformSchema`                                                       | `TRANSFORM: "none"` and an unset `TRANSFORM` mean the same; the designer writes `"none"` when a validation rule is added and the engine checks for both                                                                             | Drop `"none"` from the enum; the designer leaves `TRANSFORM` unset                                                  |
