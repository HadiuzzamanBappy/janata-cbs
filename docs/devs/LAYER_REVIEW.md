# Layer-by-Layer Code Review

Use this page to review the codebase, or one change, from the lowest layer to the highest. At each layer it asks three questions: is the code **correct**, will it **scale** (new screens, functions and services without new code paths), and can it be **maintained** (one home for each rule, small files, nothing dead)?

It turns the rules into checks. The rules themselves live in `AGENTS.md` and `.agents/rules/` (`00-core-pillars`, `01-architecture-layers`, `02-nextjs-and-react19`, `03-cbs-domain-security`, `04-styling-and-tokens`). The layer ranks come from `LAYERS` in `scripts/verify/verify-layers.ts`; if this page and the script disagree, the script wins.

> [!NOTE]
> The commands run in Git Bash (or any POSIX shell) from the repository root. A command's hits are **candidates to look at**, not automatic failures: each section says which hits are expected.

---

## 1. How to run a review

1. **Run the gates first** (section 2). A red gate makes reading code pointless; fix it first.
2. **Walk the layers upward**, L0 to L6 (sections 4 to 10), then the offline core (section 11). Everything above stands on the layers below, so a problem low down shows up in many places higher up. Fix it once, in the lowest layer that owns the rule, never in each caller.
   - In each layer, **run its commands before reading files**, then read the files they point to and the files changed since the last review. Reading every file is slow and misses less than you'd hope.
3. **Search each rule by its meaning, not only its name.** When you meet a rule (who may authorize, whether a command opens an inquiry, which state a read leads to), search for the words it is built from (`is`, `has`, `can`, `resolve` plus the noun, and the values it compares). A second copy under another name is the redundancy no command finds. One name must also mean one thing: two different rules sharing a name are as harmful as one rule written twice.
4. **Run the extension tests** (section 12): they show whether the design scales.
5. **Write each finding down** with its layer, file and rule (section 14).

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
- [ ] Read schemas are lenient and save schemas strict: a stored record that predates a rule must still open, so it can be fixed.

**Maintainable**

- [ ] A code (`"GET"`, `"UA"`, `"S"`) is written as a literal only here.
- [ ] A change to a wire field name or request type is a compatibility boundary: it needs the owner and a migration.

```bash
# L0 importing anything but zod and L0 (expected: nothing)
grep -rhoE 'from "[^"]+"' src/types src/lib/data-schemas --include=*.ts | sort -u | grep -vE '"(zod|@/types|@/lib/data-schemas|\.{1,2}/[^"]*)"'

# Request types written as literals outside L0 (expected: record statuses and option labels only)
grep -rnE '"(GET|PUT|DEL|REV)"' src --include=*.ts --include=*.tsx | grep -v 'src/types/'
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

```bash
# React components in lib (expected: nothing)
find src/lib -name "*.tsx"

# Browser storage outside cbsStorage (expected: nothing)
grep -rnE '\b(localStorage|sessionStorage)\.' src --include=*.ts --include=*.tsx | grep -v 'lib/core-utils'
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
# Numbered colours (expected: nothing)
grep -rnE '\b(bg|text|border|ring|fill|stroke)-(red|blue|gray|zinc|slate|green|amber|yellow|orange|neutral|stone|emerald|sky|indigo|violet|rose)-[0-9]{2,3}' src --include=*.tsx | grep -v components/ui

# Arbitrary pixel text, forwardRef, raw HTML, raw key listeners (expected: nothing)
grep -rnE 'text-\[[0-9]+px\]' src --include=*.tsx | grep -v components/ui
grep -rn 'forwardRef' src --include=*.tsx | grep -v components/ui
grep -rn 'dangerouslySetInnerHTML' src --include=*.tsx | grep -v components/ui
grep -rn 'addEventListener("keydown"' src --include=*.ts --include=*.tsx | grep -v components/ui
```

---

## 9. L5: features

**Where:** `src/features/`: `operations/forms` (`OpsForm`) and `operations/inquiries` (`OpsInquiry`), the designers in `system/` (`model-config`, `form-config`, `inquiry-config`, `menu-designer`), `workbench` (screen registry, popup screen), `auth`, `docs`.

**Correct**

- [ ] Screens open only through `cbsCommand.execute("…")` or `data-cbs-command`, never `<Link href="/screen/…">` or `router.push()`.
- [ ] A record opens through `useRecordOpener`, and every action runs through `useRecordLifecycle`, the same for the form and every designer.
- [ ] Sibling features import each other only through their barrels.

**Scales**

- [ ] A config-driven screen needs no feature code: `resolveScreen()` (`src/features/workbench/registry.tsx`) falls through to `OpsForm` or `OpsInquiry`.
- [ ] Heavy bespoke screens are lazy-loaded in the registry.

**Maintainable**

- [ ] Every designer has the same inner shape: `sys-<x>.tsx`, `hooks/use-<x>.ts` (load, validate, wire), the actions hook, the validation mapper, the persistence hook, `fields/`, `components/`. The same **shape** is good: a reader knows where to look. The same **code** in several designers is not: when two designers' actions, persistence or validation-mapping hooks differ only in names, that wiring belongs in one shared unit (`src/components/cbs-screen` or `src/lib/cbs-screen`), and each designer keeps only what is its own.
- [ ] A designer that grows its own rule for rights, dirty state or lifecycle is a finding.

```bash
# Designer hooks that repeat each other: compare two with the screen names masked (few differing lines = shared code)
diff <(sed 's/Mc\|mc\|Model\|model/X/g' src/features/system/model-config/hooks/use-mc-actions.ts) \
     <(sed 's/Ic\|ic\|Inquiry\|inquiry/X/g' src/features/system/inquiry-config/hooks/use-ic-actions.ts) | grep -c '^[<>]'
```

```bash
# Navigation to a screen outside the command gateway (expected: nothing)
grep -rnE 'router\.push\([^)]*screen|href="/screen' src --include=*.ts --include=*.tsx
```

---

## 10. L6: routes, API and the request guard

**Where:** `src/app/` (`(auth)`, `(docs)`, `(workbench)` pages; `api/` routes: `proxy`, `login`, `logout`, `session`, `change-password`, `cache`; `api/_lib`) and `src/proxy.ts` (the session guard).

**Correct**

- [ ] `cookies()`, `headers()`, `params` and `searchParams` are awaited.
- [ ] Every API route declares `export const dynamic = "force-dynamic"`.
- [ ] Every body and parameter is checked with a schema; a Server Action (`"use server"`) validates its arguments and checks the session, because it is a public endpoint.
- [ ] User, branch and channel come from the session and config, never from the browser (`buildCoreEnvelope`).
- [ ] Four-Eyes holds on the server: before every authorize and reverse, the proxy reads the record and refuses its maker, and any record it can't read or that names no maker (`verifyFourEyes`). Never weaken it.

**Scales**

- [ ] The proxy runs one fixed order for every request: session → wire schema (`CBS_REQUEST_PAIRS`) → rights → save / hold schemas → envelope → record guards → inquiry → cache → dispatch. A new kind of request fits that order without a new branch.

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

Keep findings in one table, sorted by layer, lowest first, so each fix lands in the layer that owns the rule:

| Layer | File | Rule | Finding | Fix in |
| ----- | ---- | ---- | ------- | ------ |
| L2    |      |      |         |        |

For the reading order of the codebase itself, see the [Project Roadmap](PROJECT_ROADMAP.md); for the folder map, the [Project Tree](PROJECT_TREE.md).
