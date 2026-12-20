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

**Where:** `src/lib/infra-core/` (the REST transport to the core and microservices), `src/lib/infra-redis/` (sessions, login limits, spec cache), `src/lib/core-config/` (`client.ts`, `server.ts`), `src/lib/core-logger/`, `src/lib/data-parsers/`.

**Correct**

- [ ] Every file in `infra-core` and `infra-redis` starts with `import "server-only"`, as does `core-config/server.ts` (`verify:layers` rule 4).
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
# process.env outside core-config (expected: core-logger's LOG_LEVEL / NODE_ENV and
# instrumentation's NEXT_RUNTIME only)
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

**L1, owner-led**: each file is read and audited with the L0 method (who uses each export, whether it runs, whether each optional and default is true, nothing declared twice, no legacy leniency, a readable order). Order: `data-parsers` (`core-record-parser`, `auth-parser`, `model-config-parser`, the form parser and serializer, the inquiry parser, serializer and rows, `menu-designer-parser`, `branch-parser`), then `core-logger`, `core-config`, `infra-core` and `infra-redis`. The L1 deferred items (D1, D9, D11 to D14, D16, D17) are fixed when their file comes up.

Every L1 unit is reviewed and fixed: `data-parsers` (`42b82d84`), `core-logger` (`e019eb47`), `core-config` (`f1256ad3`), `infra-core` (`3d0715aa`, then its layout: login moved out, one hop fewer) and `infra-redis` (`2439159d`). Next: the owner runs the **Owner audit checklist** of the L1 record. L2 starts only when the owner marks L1 done.

### Status

| Stop | Layer                                                       | Status             | Commit                                                                                                                                                              |
| ---- | ----------------------------------------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | L0: `src/types`, `src/lib/data-schemas`                     | Done               | `f6524afc`, `190d43d4`, `987d5964`, `f9516609`, `6fc3fc4b`, `4d0e61df`, `e7727574`                                                                                  |
| 2    | L1: `core-config`, `core-logger`, `data-parsers`, `infra-*` | Fixed, owner audit | `42b82d84` (`data-parsers`), `e019eb47` (`core-logger`), `f1256ad3` (`core-config`), `3d0715aa` (`infra-core`), `2439159d` (`infra-redis`), the `infra-core` layout |
| 3    | L2: `core-utils`, `cbs-*`                                   | Not started        |                                                                                                                                                                     |
| 4    | L3 / L3.5: `store`, `hooks`                                 | Not started        |                                                                                                                                                                     |
| 5    | L4: `components`                                            | Not started        |                                                                                                                                                                     |
| 6    | L5: `features`                                              | Not started        |                                                                                                                                                                     |
| 7    | L6: `app`, `proxy.ts`                                       | Not started        |                                                                                                                                                                     |
| 8    | `mock/`                                                     | Not started        |                                                                                                                                                                     |

Gate baseline after L1 `data-parsers` (`42b82d84`, rerun 2026-12-20): `lint`, `typecheck`, `verify:all` (16/16) and `knip` clean; `pnpm deprecated` reports 3 uses of `priority` (deferred item D6); `pnpm format:check` fails on its own script (`--write=false` is not a Biome flag), `pnpm lint` covers formatting meanwhile.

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

### L0 owner-led audit (`f9516609`, `6fc3fc4b`, `4d0e61df`, `e7727574`)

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
- Model records and columns keep unknown keys: the core's models carry keys the designer doesn't edit (`VIEWDEF`, `IDROUTINE`, `PREDIFINEID`, `AUTHORIZE`, `FIELDBASED` in the old core's samples), and a save sends the whole record. Reversed in L1: the save already wrote only known keys, and the REST core's model holds only these.
- The read/save wording says what a held draft still needs (a model's table name, description, table type, service path and column names; a form field's name; a menu's description and item labels).

**Owner decisions**

- `userStatus` and `orderIndex` removed; `TRANSFORM: "none"` stays until L2 (D18).
- Still open: whether the REST core keeps keys in a CONFIG.FORM, INQUIRY or MENU.TREE record beyond those the schemas list. Those records drop unknown keys on save, so any such key would be deleted; check against a REST sample.

**Owner audit checklist**

- [ ] Read the diffs: `git show --stat f9516609 6fc3fc4b 4d0e61df e7727574`.
- [ ] Open a record and an inquiry: the audit panel and the results show as before.
- [ ] Settings → Profile: the user ID shows, with no Active label.
- [ ] Menu designer: add, move and delete items, then save; the order on the sidebar follows the tree.
- [ ] Model designer: open a model, change a description, save; the model's other keys survive (check the record at the core).

### L1 owner-led audit (`42b82d84`, `e019eb47`, `f1256ad3`, `3d0715aa`, `2439159d`)

The L0 owner-led method, one file at a time, in the order of the **Next step**. `42b82d84` holds `data-parsers`, `e019eb47` `core-logger`, `f1256ad3` `core-config`, `3d0715aa` `infra-core`, `2439159d` `infra-redis`; the `infra-core` layout change came after them.

**What changed: core-record-parser**

- `unwrapRecordsPayload` has no type parameter: it returns plain objects (`Record<string, unknown>[]`) and skips anything else, so no caller claims a record shape unchecked (the branch, inquiry config, inquiry rows and record lookup readers).
- `flattenRecord` drops a `recordId` field from inside the record, so it can't replace the core's `recordId`.
- The REST samples confirm the four reply shapes `flattenCoreData` reads (one record, a list, IDs, a new ID), with no paging keys to lose. None carries audit data yet (D13).

**What changed: auth-parser**

- The session user is built as a typed `CurrentUser`, no longer parsed a second time: every field is already checked by the login schema or filled by the parser. The default rights are copied, so a session can't change the shared list.
- The login schema trims `userName`, `roleId` and `txnDate` once; a blank role is no role. The parser documents that the REST core sends neither `initLogin` nor `commandLine` yet.

**What changed: model-config-parser**

- **Types that tell the truth**: the model and column schemas are plain objects. The L0 reason for keeping unknown keys was wrong: the sanitizer always wrote only the known keys, and the REST core's model (`auditData.json`) holds only these. The old core's keys left the mock (`PREDIFINEID`, `VIEWDEF`, a column `LABEL`).
- **D9**: `parseModelConfigRecord` replaces `extractModelConfigRecord`, whose four envelope branches never ran after `flattenCoreData`. The proxy refuses (503) a save whose stored model fails the read schema; an empty reply is a new model. The model designer and the form reader no longer open an invalid model (the form reader's `.partial()` retry is gone): every stored model passed the proxy's save or hold check, so an invalid one came from outside the app and is fixed at the core.
- **One home per rule**: `ACCESS` is `G` or `B` in the read schema (the save schema's own check is gone; anything not starting with `B` used to become Global). `DEFAULT_AUTH_LEVEL` sits beside `MAX_AUTH_LEVEL`, and the sanitizer reads a cleared level through `storedAuthLevelSchema` (D1, the rest is L2 and up).
- **No hidden defaults**: a blank description no longer copies the table name; the column type, name, `REQUIRED`, `PROP` and SN are used as typed (no unknown-type fallback, no SN from the position).
- **Wire**: the sanitizer writes every key, empty values too (`READONLY: false`, `PREFIX: ""`, an empty `IDDEF`), as the REST request sample does; the core's `SEQUENCELENGTH: 0` is still written as `""`.
- **Tests**: `verify:schemas` 4 and 4b read `ACCESS: "G"`, and 4b checks the read schema refuses `"Global"`; `verify:parsers` 5 and 6 and `verify:form-spec` use `G` / `B`.

**What changed: form-config-parser**

- The parser takes the model the model query already parsed (no second parse) and parses only the layout.
- The layout repair loop is gone (`dropAtPath`, `readStoredLayout`, up to 200 passes, `repairs`, Form Design's "Stored Layout Repaired" toast). A stored layout that fails the read schema is an error in Form Design and on a running screen, never a new form. After launch, a stricter read rule needs a data migration instead.
- `isNew` is gone: the form is new exactly when `form` is `null`.
- **Tests**: `verify:parsers` 4 uses a stored layout in today's shape (the old `rows` / `fields` fixture only passed because the repair loop dropped it) and checks that a failing layout is an error; `verify:mock` 9 parses the model first; `verify:schemas` 4d adds a stored model that fails its schema (503) and an empty reply (a new model). All 15 mock models and 16 mock layouts pass their read schemas.

**What changed: form-config-serializer**

- **Merged into `form-config-parser.ts`**, as the model, inquiry and menu files keep their read and save code together. The read path already ran the sanitizer, so the split didn't match the code; callers import through the barrel and didn't change.
- **Bug**: a field with no SN was saved as SN `"1"`, so two such fields shared one ID in Form Design (`SN || NAME`) after a reload. The SN is kept as given.
- **Types that tell the truth**: the record-level keys are always written (`title`, `description`, `authNumber`, the three routine lists, `frmElements`), so the read path no longer hands Form Design and the compiler a record without them. Sections and fields stay sparse: their keys are optional, and unset means "use the model's value". A cleared auth level reads as `DEFAULT_AUTH_LEVEL`, as on the model.
- **D12** (this file's part) and the dead fallbacks on typed values are gone: `frmRoutine` / `frmElements` guards, `|| []`, `TYPE || "String"`, `action || "copy"`, `containerType || "card"`, `String(...)` around typed strings, `opt.label ?? opt.code`, `Array.isArray` on optional arrays. The validation bounds still accept numbers only (a number input can hand over text).

**What changed: inquiry-config-parser**

- `parseInquiryConfig` is the read schema's `safeParse` (221 lines → 20). The field-by-field cleaning repeated the schema: all 12 mock inquiries parsed the same with and without it.
- Gone with it: the envelope digging (dead after `flattenCoreData`), the SN-keyed format (`"1_8"` for `controllerName`, captured from the pre-REST core; no REST sample uses it), text booleans (`"Y"`, `1`), a filter type or operator in any case (an unknown type became `text`), header fields at the top level, and any orientation but `Landscape` read as Portrait.
- **No hidden defaults**: a blank display label is no longer filled with the field name, so the save rules ask for one.
- A failure names the first issue (path and message).
- **Tests**: `verify:parsers` 7.1 reads the flat record; 7.2 (SN keys) is gone.

**What changed: inquiry-config-serializer**

- The file is gone: `sanitizeInquiryConfigRecord` (now in `inquiry-config-parser.ts`) is the read schema's `parse`. The serializer had a second copy of every default (`"30"`, `"DFT"`, `"DC"`, `"1,1"`, `"20,L"`, `"text"`, `"EQ"`, a literal `"default"`), and dead guards on typed values.
- **One rule for a blank setting**: the read schema's `trimmedText` reads a blank value as its default, as well as a missing one (the env rule). A stored, a drafted and a proxied inquiry now agree: a stored `inqServicePath: ""` reads as `default` everywhere.
- **No hidden defaults**: a blank display label was saved as the field name, and validation cleaned the draft before checking it, so "Display Label is required" and "Display Header is required" could never show. Now they do.
- Filter default values and the fixed selection are saved as typed (L0 keeps them untrimmed; the fixed-selection parser and the search request trim what they read).

**What changed: inquiry-rows-parser**

- `parseInquiryRecords` moved into `core-record-parser.ts` beside `unwrapRecordsPayload`; the file is gone.
- A row's key is the core's `recordId` as sent, or `""`. Gone: the fallback to a column named `id` (a row button could open whatever record that column named), the numeric-key branch and the trim (a flattened list only holds string keys; a request trims its `recordId` anyway). The REST sample `getCustomQuery.json` keys every row by `recordId`.
- **Tests**: `verify:parsers` 7 reads flat rows and checks that an `id` column is never the key.

**What changed: menu-designer-parser**

- **Bug**: a hidden item inside a folder still showed in the sidebar (only top-level items were filtered, and the sidebar doesn't filter). `parseMNU` now drops a hidden item, and everything it holds, at every level.
- `parseMNU` and `parseMenuTreeRecord` are the read schema's `safeParse` (234 lines → 85). Gone: the hand normalizer (`RawMenuNode`), the envelope digging (dead after `flattenCoreData`), reading a bare item list or a single item as a tree, and the old keys (`items`, `id ?? menuId`, a made-up `m-0` ID, the label falling back to the ID). A failure names the first issue.
- **D11**: one rule for an item's type (`menuTypeOf`): the stored type, else `GROUP` for a folder (`isMenuFolderNode`), `INQUIRY` for an `INQ …` command, else `FORM`. The reader and the serializer each had their own, and the serializer had a third idea of a folder (`children.length > 0`). The REST core's stored items carry no type.
- `componentName` is gone from menu items: nothing read it, and the REST tree (`getSee.json`) doesn't carry it.
- The sanitizer lost its dead guards on typed values (`Array.isArray`, the item filter, `record.id`, `?? ""`, a made-up `node-1` ID) and its final parse, whose failure returned the unparsed record anyway. A folder keeps an empty command, as the core stores it.
- The sidebar no longer upper-cases commands: the command grammar and `isCommandMatch` already do.

**What changed: branch-parser**

- **No hidden defaults**: the branch model requires a title and a type, so a blank title no longer reads as the code and a blank type no longer as `"General"`. Only text is read (`String(...)` turned an object into `"[object Object]"`). The session route's note was already right: a branch with no title gives `""`.
- **One shape**: the parser's `BranchDirectoryItem` (`code`, `name`, `branchType`) is what the switcher lists; the L2 copy (`type`) is gone, with its made-up labels (`"Head Office"` for the central branch matched by digits only, `"General"`). `type` was never shown, only searched. The parser's type was called `BranchRecord`, the name of the mock's stored branch record.
- **Tests**: `verify:parsers` 12 (new): rows in order, text trimmed, a title that isn't text reads as `""`, a row with no code dropped. Before, only the live `verify:api` read a branch.

**What changed: core-logger**

- **D16**: the level list lives once, in `logLevelSchema` (`env-schema.ts`), whose order is the priority. The logger reads `LOG_LEVEL` through it, trimmed, and falls back to `debug` in development and `info` in production. Before, an unknown or padded value (`INFO`, `" info"`) matched no level and the server wrote no log at all; a padded one also passed the env check.
- **Lean**: `setLevel` (no caller) is gone; `LogEntry` and `LogLevel` are no longer exported from the logger.
- **One way to name a log's source**: `withContext("X")`. The third `context` argument is gone; its 13 calls in 10 files above L1 use `withContext`.
- **Redaction**: one `/pass/i` pattern replaces `password`, `passwd` and the old core's `confpass` and `(curr|new|old)pass`; it is stricter (it also catches `passport`). An object used twice side by side is no longer logged as `[Circular]`: the guard holds only the current path.
- **README**: no "color-coded" output; it says where the level comes from, and that the redact helpers are exported for `verify:logger` only.
- **Tests**: `verify:logger` 5 checks the change-password form's keys (`oldPassword`, `newPassword`, `confirmPassword`); 6 (new) checks a shared object.
- **Still open**: the bare account-number rule masks only `AC`, `SB`, `CD`, `FD` or `LN` plus 6 to 14 digits, a shape no mock or REST sample holds. Ask the core team what a Janata account number looks like before changing it.

**What changed: core-config**

- **One name per setting**: `serverConfig` no longer copies `clientConfig` (no server code read a client setting through it) and holds only the server's own settings. Each cookie name lives once, in `clientConfig.storage.cookies` (`sid`, `initLogin`, `themeAccent`); `clientConfig.auth` and `THEME_COOKIE_NAME` are gone. `rateLimitWindowSec` (60) moved to `serverConfig.auth` beside `loginLimit`, since only the server's rate limiter reads it, and `idleWarningWindowMs` moved out of `storage` to sit beside `logoutTime`. No cookie value changed, so no one is signed out.
- **Env keys listed once**: `server.ts` parses the whole environment. The hand list of 15 keys is gone, so a key added to `envSchema` can't silently keep its default. With the list gone, `env.ts` held two lines read only by `server.ts`, so it merged into `server.ts` (and the `Env` type, read only there, is gone).
- **Types that tell the truth**: `CbsThemeAccent` is `"color" | "bw"` (the presets use `satisfies`; the type annotation had widened it to `string`). The theme hook lost the cast that widened the presets again, and `ThemePreset` is no longer exported.
- **Start-up check**: `src/instrumentation.ts` (new) loads the server config when the server starts, and logs the routing table there (moved from `infra-core/dispatch.ts`, where it ran on the first request). Tested with `pnpm build` and both `next start` and the standalone `server.js`: a bad `LOG_LEVEL` or a leftover `SERVICE_URM_BASE_URL` is logged at start-up as `Failed to prepare server` with the key and the reason, and every request answers 500 while the process keeps running. Before, nothing checked the environment until a request needed server config.
- **Docs**: the core-config and infra-core READMEs, the env schema, `.env.example` and [Production Operations](PRODUCTION_OPERATIONS.md) describe that behaviour (they said a bad value stops the app). The routing-table example is the JSON line production writes. The Next.js rule's cookie example reads `clientConfig.storage.cookies.sid`.
- **Tests**: `verify:layers`' server pattern names `core-config/server` only (`env` is gone).
- **Still open**: `src/instrumentation.ts` has no rank in `LAYERS` (`verify:layers`), so its imports aren't layer-checked.

**What changed: infra-core**

- **Risk**: a failed request was logged at `warn` with the whole request and reply, record `data` included, so a refused save wrote the customer's details into the production log. It now logs the record ID and the core's message and errors; only `LOG_LEVEL=debug` logs the whole request.
- **D14**: `CoreTransactionReply`, a third copy of the reply shape, is gone: `restProcess` returns an `ApiResponse` whose status `dispatch` still checks. `toCoreRequest` sends `servicePath` as the envelope holds it (trimmed by the wire schema, `default` when missing).
- **No legacy**: a login reply with `statusCode 0` no longer counts as success; every REST sample answers 200.
- **Types that tell the truth**: `LoginResult.statusCode` is required, since every return sets it; the login route's `|| 401` is now dead (D12).
- **README**: a core 401 ends the session in `/api/proxy` only (`/api/change-password` never calls the core); the envelope, not `dispatch`, fills `default`; the logging rule. The ops guide gained `NODE_EXTRA_CA_CERTS`, for a core or service on https with an internal CA.
- **Tests**: `verify:core` feeds `dispatch` the envelopes the proxy builds (`servicePath` `default`, or `FinXURM` to prove any case), no longer `""` or a padded name, which only the removed trim accepted.
- **Sound, no change**: one send function and one offline/live switch (`sendToCore`), one body builder (`toCoreRequest`), routing by `servicePath` with 503 for an unknown service, transport failures as 502/503/504, the core's status checked, a core 401 ending the session. Retries (the browser retries with the same idempotency key), per-service timeouts and a circuit breaker for the core are deliberately absent.
- **Owner side, to seal it**: run `verify:api` against the live core; one live save, then an authorize by a second user (D13); ask the microservice teams whether they accept the core's token at `{base URL}/transaction` and answer with the same envelope; rights in the login reply (D7); check that `CORE_TIMEOUT_MS` (8 s) fits the slowest inquiry.

**What changed: infra-redis**

- **Risk**: the connect log printed `REDIS_URL` whole, so a password in it (`rediss://:secret@host`) reached the production log. It now names the host and port only.
- **One list of cached tables**: `SPEC_POLICIES` (a map) is the only list. A read of one of its records is cached and a write to one clears it; `INVALIDATABLE_CONTROLS`, a second copy of the same five tables, is gone, and so is `requiresRecordId`, which every policy set to `true`.
- **D23**: `resolveCacheDescriptor` and `autoInvalidateOnMutation` take the envelope's own fields (`CoreEnvelope`), which the wire schema has already trimmed and upper-cased, so the second trim and upper-case and the `CacheDescriptorTarget` type are gone. The cache test is one rule: the core's service, `GET`, `S`, a cached table and a record ID. `serviceNameOf` and `resolveService` take a `string` and only lowercase it.
- **D24**: `defaultTtlSeconds` (a day, never used) is gone; `getOrSet` needs its TTL and its `shouldCache` test, which the proxy always passes. It no longer checks `enabled` and the circuit itself: `cacheRead`, `cacheSet` and `cacheDelete` already do.
- **Invalidation tells the truth**: a config write clears its record ID and, for a model, its `TABLENAME` (read only when it is a string). `formId`, `inquiryId` and `targetModel` are gone (no saved config record carries them), and so is the `menu:user*` pattern, a key nothing writes.
- **Lean**: `session.ts` no longer re-exports `CurrentUser` (no reader; it comes from `@/types`).
- **README**: the menu key is `menu:<ID>` only (there never was a `menu:user:<userId>` key); a read with no record ID, or sent to a microservice, isn't cached; the invalidation and `getOrSet` rules as above; the usage example matches the proxy (`isCacheableReply`, so a pending copy is never cached).
- **Tests**: `verify:redis` builds its 15 cache targets with an `envelope()` helper (the fields the proxy fills, `servicePath` `default`); `verify:core` 2.1 and 2.7 route `default` (any case), not `""`, which the envelope never holds.
- **Sound, no change**: fail open with a 5 s circuit and a memory fallback, Redis as the source of truth for sessions, one active login per user, a rate limiter that never fails open, `SCAN` deletes, one fetch per cold key, the spec cache dropped when Redis comes back, and "clear all" never touching sessions.
- **Owner side**: put the Redis password or TLS in `REDIS_URL` (`rediss://`), and keep Redis's `maxmemory-policy` at `noeviction`, so sessions and login counters are never evicted to make room for specs.

**What changed: infra-core layout (owner request, after the L1 audit)**

The owner asked whether the gRPC-era layout of `infra-core` still fits a REST core. It does: one sender, one body builder, one routing table, no folders needed for 3 files. Two leftovers were fixed; renaming the `rest*` names and giving the body builder its own file were offered and left for later.

- **The login flow moved out of the gateway**: `loginUser` and `logoutUser` (core login, `parseAuthWirePayload`, the Redis session) moved from `infra-core/auth.ts` to `src/app/api/_lib/auth.ts`, beside the proxy's own flow, so `infra-core` only talks to the core and no longer imports `infra-redis`. Its barrel now exports `dispatch`, `restLogin`, `restLogout` and `RestTransportError`; only `/api/login` and `/api/logout` call the flow. No code in it changed.
- **One hop fewer**: `restProcess`, a pass-through left from when `dispatch` chose between gRPC and REST, is gone. `dispatch` sends with `sendToCore` and `toCoreRequest` and builds the `ApiResponse` itself, so the in-between type (`ApiResponse` with an unchecked `status`) is gone too. `sendToCore` takes the service `dispatch` resolved (`name`, `address`), not a second `{ name, url }` shape. Offline, its error label is "The core" for every service, since the mock answers them all.
- **Docs**: the infra-core README (layout, pipeline, sign-in section) and the data-parsers README name the new places.
- **Tests**: none changed; `verify:core` already goes through `dispatch`, and no suite called `loginUser`.

**What changed: infra-redis session split (owner request)**

- **Size budget**: `session.ts` was 311 lines, over the 280 allowance, which the infra-redis audit missed. It is split along its two jobs: `session-store.ts` (135 lines) keeps where a session lives (Redis, or memory while Redis is off or down; the keys, the lifetime, pruning) behind six named operations (`loadSession`, `saveSession`, `dropSession` and the same for the user's active-session ID); `session.ts` (204 lines) keeps the rules (single active login, idle expiry, the branch switch) and the cookies. The barrel exports the same names as before (`SessionData`, `sessionTtlSeconds` come from `session-store.ts`); nothing outside the unit changed, and no rule changed.
- **Tests**: none changed. `verify:redis` checks only the session lifetime (`sessionTtlSeconds`): the rest needs `cookies()`. A throwaway offline run with stubbed cookies and the memory store (not kept) passed: sign-in, a second sign-in for the same user ending the first session, the branch switch, and sign-out.

**Owner audit checklist**

- [ ] Open a record, the record finder and the branch switch: each loads as before.
- [ ] Sign in: the profile shows your name, role and date.
- [ ] Model designer: open a model, save it unchanged (allowed), shorten a saved column (refused); the JSON tab shows every key.
- [ ] Form designer and an operational form open from their model as before.
- [ ] Inquiry designer: clear a filter's Display Label and validate (refused); clear the page size and the JSON tab shows 30.
- [ ] Run an inquiry and open one in the Inquiry designer: both load as before; ask the core team whether any stored INQUIRY record is still SN-keyed.
- [ ] Form designer: the JSON tab shows `title`, `description` and the three routine lists even when empty; clear the authorization level and the JSON shows 1.
- [ ] Menu designer: hide an item inside a folder and save it; after a reload the sidebar no longer shows it, and folders, forms and inquiries keep their icons.
- [ ] Branch switcher: the list shows each branch's code and name; searching by code, name or type (`BR`) finds it; switching branch shows the new name.
- [ ] Logger: with `LOG_LEVEL=warn`, `pnpm dev` shows no `[INFO]` lines; with `LOG_LEVEL=" info"` (quoted, with a space) they show.
- [ ] Sign in with a wrong password: the browser console shows `[ERROR] [AUTH_FEATURE]: Login attempt failed`.
- [ ] Sign in and out, and a first login that must change its password still goes to Change Password (the cookie names now come from `clientConfig.storage.cookies`).
- [ ] Settings → Appearance: switch the accent and reload; it stays.
- [ ] Stay idle: the logout warning still shows a minute before the idle logout.
- [ ] `pnpm build`, then start with `LOG_LEVEL=verbose`: the log shows `Failed to prepare server` and every page answers 500. With a good value, the log shows the `Services:` line once.
- [ ] Make a save fail at the core: the server's `warn` line names the record ID and the core's message, with no record fields.
- [ ] Sign in with a wrong password, then with the core stopped: the login page shows the core's message, then that the core is unreachable.
- [ ] With `CACHE_ENABLED=true` and a password in `REDIS_URL`, start the server: the `Redis connected successfully at` line shows the host and port, no password.
- [ ] Open a form twice (`pnpm cache:inspect` lists its `spec:form:` key), save its config, and open it again: the change shows at once.
- [ ] Save a model whose ID differs from its table name (`USER.MGT`, `USER_MGT`): the model and its form open with the change.
- [ ] Sign in, sign in with a wrong password, and sign out (the login flow now lives in `src/app/api/_lib/auth.ts`): each behaves as before; a microservice screen still opens.
- [ ] Sessions after the split: sign in on two browsers as one user (the first is signed out on its next request), stay idle past the timeout (signed out), switch branch (kept), and with `CACHE_ENABLED=false` sign in and out.

### Deferred findings

Found while reviewing a lower layer; fixed when their layer is reviewed.

| ID  | Layer                    | Where                                                                                                                                                                                              | Finding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Fix                                                                                                                                           |
| --- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | L2 and up                | `cbs-auth-level.tsx`, `form-handler.ts`, `inquiry-handler.ts`, `grammar.ts`, `use-mc-persistence.ts`, `use-fc-persistence.ts`, `api/_lib/envelope.ts`                                              | The default auth level `1` is still written by hand in these files. `DEFAULT_AUTH_LEVEL` (beside `MAX_AUTH_LEVEL`) and the model parser's use of the read schema were done in L1                                                                                                                                                                                                                                                                                                                                                                                         | Use `DEFAULT_AUTH_LEVEL`                                                                                                                      |
| D2  | L2                       | `src/lib/cbs-screen/more-actions.ts`                                                                                                                                                               | Reads and writes `sessionStorage` directly and casts `JSON.parse`, bypassing `cbsStorage`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Use `cbsStorage` with a key from `clientConfig`                                                                                               |
| D3  | L5                       | `menu-tree-ops.ts`, `use-canvas-dnd.ts`                                                                                                                                                            | The "is a folder" rule is re-derived instead of calling `isMenuFolderNode`; `use-canvas-dnd.ts` ignores `GROUP`, so it differs                                                                                                                                                                                                                                                                                                                                                                                                                                           | Call `isMenuFolderNode` (owner to confirm the `GROUP` behaviour change)                                                                       |
| D4  | L5                       | `menu-tree-ops.ts`                                                                                                                                                                                 | Dead `as MenuType` / `as MenuAction` casts                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Remove                                                                                                                                        |
| D5  | L5                       | `action-inspector.tsx`                                                                                                                                                                             | `PRESET_MODES` hand-lists the command letters                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | Derive from `CBS_COMMAND_LETTERS`                                                                                                             |
| D6  | L4, L6                   | `sidebar-header.tsx`, `dashboard/page.tsx`                                                                                                                                                         | 3 uses of the deprecated `priority` (`pnpm deprecated`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Replace with the current API                                                                                                                  |
| D7  | security                 | `DEFAULT_ACCESSIBILITY` (`src/types/access.ts`)                                                                                                                                                    | Every user gets every right until the core sends rights                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Blocked on the core; replace the one line when the login reply carries rights                                                                 |
| D8  | L2                       | `src/lib/cbs-client/queries/lookups.ts`                                                                                                                                                            | The core's `CONTROL` records become commands with `as` casts: an unknown `controlAction` / `controlType` passes unchecked and opens as a tab with no icon                                                                                                                                                                                                                                                                                                                                                                                                                | Parse each record with the control schema; an unknown value falls back to `SCREEN` / `FORM` and is logged                                     |
| D9  | L1 (fixed)               | `src/lib/data-parsers/model-config-parser.ts`, `api/_lib/record-guards.ts`                                                                                                                         | The saved model from the core was returned unparsed (a cast) and the proxy's saved-model check compared against it                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Fixed in L1: `parseModelConfigRecord`; the proxy refuses (503) a save whose stored model fails its schema                                     |
| D10 | L2                       | `src/lib/cbs-form-spec/field-normalizer.ts` (`deriveSemanticWidth`), `src/lib/cbs-form-spec/field-rules.ts` (`condition.operator \|\| "eq"`)                                                       | Both repeat work the form schema now does: the width is lowercased and trimmed again (the schema only lets a valid token through), and the operator falls back to `eq` (the schema's default)                                                                                                                                                                                                                                                                                                                                                                            | Use `width` as given when set; use `condition.operator` directly                                                                              |
| D11 | L1 (fixed)               | `src/lib/data-parsers/menu-designer-parser.ts` (`normalizeNode`, `sanitizeMenuTreeNode`)                                                                                                           | Old alternative keys are still read (`children ?? items`, `id ?? menuId`), and the serializer has its own idea of a folder (`children.length > 0`), a third beside `isMenuFolderNode`                                                                                                                                                                                                                                                                                                                                                                                    | Read only `children` and `id`; use `isMenuFolderNode`                                                                                         |
| D12 | L6                       | `src/app/api/_lib/inquiry.ts` (`curPage ?? 1`), `src/app/api/login/route.ts` (`result.statusCode \|\| 401`)                                                                                        | Fallbacks made dead below: `curPage` defaults to 1 (L0), and `LoginResult.statusCode` is always set (L1). The `form-config-serializer.ts` part was fixed in L1                                                                                                                                                                                                                                                                                                                                                                                                           | Drop the `?? 1` and the `\|\| 401`                                                                                                            |
| D13 | L1 (blocked on the core) | `core-record-parser.ts` (`flattenRecord`, `extractRecordInputter`, `isPendingCopy`), `auditDataSchema`, `rest-client.ts` (`recCurrNumber`)                                                         | No REST reply sample (`mock/db/.rawResponse/rest/`) carries an audit block yet, so it is still read beside `record`, then inside it. The `auditData.json` sample model declares `auditData` as a column inside the record, named `recordStatus`, `currNumber`, `inputter`, `authorizer`, `branchCode`; the code reads `recStatus`, `recCurrNumber`, `recInputter`, `recAuthorizer`, `recBranchCode`. If the core sends those names, Four-Eyes refuses every authorize and reverse (409, no maker), the cache can store a pending `UA` copy, and the audit panel is empty | When the core returns audit data: read the one place it uses, rename the fields once (`auditDataSchema` and its readers) and run `verify:api` |
| D14 | L1 (fixed)               | `src/lib/infra-core/rest-client.ts` (`CoreTransactionReply`, `toCoreRequest`)                                                                                                                      | `CoreTransactionReply` is a third copy of the reply shape (`ApiResponse` with every key filled and the status not yet checked); `toCoreRequest` fills `servicePath` again although every envelope already has one                                                                                                                                                                                                                                                                                                                                                        | Fixed in L1: `restProcess` returns an `ApiResponse`; `servicePath` is sent as it is                                                           |
| D15 | L5                       | `src/features/workbench/standalone-screen.tsx` (`SESSION_RESTORED`)                                                                                                                                | A popup applies the session from a cross-window message with `payload as CurrentUser`, unchecked; AGENTS.md requires every cross-window message to be parsed                                                                                                                                                                                                                                                                                                                                                                                                             | `currentUserSchema.safeParse(payload)`; ignore the message when it fails                                                                      |
| D16 | L1 (fixed)               | `src/lib/core-logger/index.ts`                                                                                                                                                                     | The logger casts `process.env.LOG_LEVEL` without a check and repeats the level list in its own `LogLevel` type, beside `envSchema.LOG_LEVEL`                                                                                                                                                                                                                                                                                                                                                                                                                             | Fixed in L1: `logLevelSchema` in env-schema, read by both; the logger ignores an unknown level                                                |
| D17 | L2, L5, L6               | `criteria-mapper.ts`, `column-compiler.ts`, `command-resolver.ts`, `filter-criterion-row.tsx`, `api/_lib/inquiry.ts`                                                                               | Trim (and `?.` / `\|\| ""` guard) inquiry text the read schema now trims once: names, labels, the locked operator, positions, commands, controller and service path. The read schema also reads a blank setting as its default, so the proxy's `inqServicePath.trim() \|\| DEFAULT_SERVICE` is dead. The L1 part (the serializer) was fixed in L1                                                                                                                                                                                                                        | Use the parsed values as they are                                                                                                             |
| D18 | L2, L5                   | `field-rules.ts`, `field-override-badges.ts`, `use-field-rule-view.ts`, `fieldTransformSchema`                                                                                                     | `TRANSFORM: "none"` and an unset `TRANSFORM` mean the same; the designer writes `"none"` when a validation rule is added and the engine checks for both                                                                                                                                                                                                                                                                                                                                                                                                                  | Drop `"none"` from the enum; the designer leaves `TRANSFORM` unset                                                                            |
| D19 | L3.5                     | `src/components/cbs-screen/hooks/use-record-lookup.ts`                                                                                                                                             | Still reads a raw array and plain string IDs; an ID list always arrives as `{ records: [{ recordId }] }` (`flattenCoreData`)                                                                                                                                                                                                                                                                                                                                                                                                                                             | Read `unwrapRecordsPayload(res.data)` only                                                                                                    |
| D20 | L0, L2, L4, L5           | `formSectionSchema.columns`, `compile.ts`, `card-container.tsx`, `field-grid.tsx`, `canvas-card-container-block.tsx`, `use-section-drop-slot.ts`, `canvas-inspectors.tsx`, `form-config-parser.ts` | "A section with no column count has 1 column" is written in eight places (`?? 1` / `\|\| 1`); the schema leaves `columns` optional                                                                                                                                                                                                                                                                                                                                                                                                                                       | `columns: .default(1)` in the section schema; every reader uses `section.columns`                                                             |
| D21 | L5                       | `ic-general-tab.tsx` (a cleared page size → `"30"`), `column-item.tsx` (`fieldLength \|\| "20,L"`)                                                                                                 | The inquiry defaults are written again by the designer; the read schema reads a blank or missing setting as its default                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Store what the user typed; read the defaults from the parsed record                                                                           |
| D22 | L4                       | `branch-switcher.tsx` (`activeBranchObj`)                                                                                                                                                          | The active branch is matched by digits only (`JB9999` = `XX9999` = `9999`), and falls back to the first branch                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Match the code exactly; no first-branch fallback                                                                                              |
| D23 | L1 (fixed)               | `core-config/server.ts` (`serviceNameOf`, `resolveService`), `infra-redis/cache.ts` (`CacheDescriptorTarget`)                                                                                      | Guard against a missing, blank or padded `servicePath` that can't arrive: the wire schema, the inquiry save rule and the envelope all give a trimmed service name, so only `.toLowerCase()` does work                                                                                                                                                                                                                                                                                                                                                                    | Fixed in L1: both take a `string`; the cache reads the `CoreEnvelope` fields                                                                  |
| D24 | L1 (fixed)               | `serverConfig.redis.defaultTtlSeconds`, `getOrSet` (`cache.ts`)                                                                                                                                    | The one-day default TTL is never used: `getOrSet`'s only caller always passes its own TTL                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Fixed in L1: the key is gone; `ttlSeconds` and `shouldCache` are required                                                                     |
| D25 | L3                       | `src/store/theme/use-theme-accent.ts`                                                                                                                                                              | Casts the `data-theme` attribute and the cookie value to `CbsThemeAccent` before checking them against the presets                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Check first, then use the matched preset's `id` (no cast)                                                                                     |
