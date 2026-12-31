# Janata CBS Architecture & Project Tree Reference

> **System Profile:** Enterprise Core Banking Solution (CBS) Frontend & BFF
> **Framework & Engine:** Next.js 16 (App Router) + React 19 + TypeScript (Strict) + Tailwind CSS v4 + Biome
> **Target Scale:** 150 to 1,000 Dynamic Model Fields, Multi-Tab MDI Shell, Multi-Window Detached Popups with BroadcastChannel Sync
> **Domain Invariants:** Pure TypeScript Subsystems, Unidirectional Layering, RIDASHL Security Matrix & Maker-Checker Four-Eyes Enforcement
> **Purpose of this Document:** High-level architectural orientation for developers and AI agents. Focuses on **architectural anchors, subsystem boundaries, and entrypoints** rather than fragile micro-components.

---

## 1. High-Level Architectural Map & Layer Boundaries

```text
app → features → components → hooks → store → lib/cbs-*, core-utils → lib/infra-*, core-config, core-logger, data-parsers → types, data-schemas
```

1. **Strict Layer Directionality:**
   - Higher layers consume lower layers (the ranks enforced by `pnpm verify:layers` are the `LAYERS` table in `scripts/verify/verify-layers.ts`). Imports never point upward: `src/lib` never imports `@/store`, `@/hooks`, `@/components`, `@/features` or `@/app`, and `src/store` never imports `@/hooks` or anything above.
   - Upward notifications from headless subsystems to React/UI use decoupled event adapters (e.g., `registerCommandAdapter`).
2. **Server/Client Boundary (`"server-only"`):**
   - `src/lib/infra-*`, `src/lib/core-config/server.ts` and `src/proxy.ts` are `server-only`: Redis (`ioredis`), the core transport (`@/lib/infra-core`) and environment secrets never reach the browser. They are used by the route handlers in `src/app/api/`.
   - The browser reaches the core only through those routes: `/api/proxy` for every transaction (through `@/lib/cbs-client`), plus `/api/login`, `/api/logout`, `/api/session` and `/api/change-password`.
3. **Core Subsystem Anchors:**
   - **Form Engine (`src/components/cbs-form-engine`):** Renders compiled form specs; form values stay with the screen (`useCbsPersistence`). Supports arbitrary root layout ordering (independent fields, card containers, tab groups in any order).
   - **Inquiry Engine (`src/components/cbs-inquiry-engine`):** Config-driven filter bar, result table and row commands. The core returns one page of rows at a time (`curPage`); the table sorts and shows them. Export (CSV, HTML, XML) and print live in the inquiry header (`src/components/cbs-screen/header`).
   - **Visual Designers (`src/features/system/*`):** Drag-and-drop form canvas (`form-config`), query designer (`inquiry-config`), metamodel dictionary (`model-config`), and navigation tree hierarchy builder (`menu-designer`).

---

## 2. Architectural Anchor Tree

```text
janata-cbs/
├── .env.example / .env.local                  # Environment variable contract & local secrets
├── AGENTS.md                                  # Mandatory agent rules, quality gates & invariants
├── CLAUDE.md                                  # Claude Code notes (imports AGENTS.md)
├── README.md                                  # Product overview
├── Dockerfile / docker-compose.yml            # Container build and run (Compose reads .env)
├── biome.json                                 # Biome linter, formatter, import sorting & layer import rules
├── knip.json                                  # Unused files, exports and dependencies (pnpm knip)
├── next.config.ts                             # Next.js configuration
├── package.json                               # Dependencies & verification scripts
├── tsconfig.json                              # TypeScript strict configuration & module path aliases
│
├── .agents/                                   # Domain Skills & Architectural Runbooks
│   ├── rules/                                 # Invariant rules (pillars, layers, react19, security, tokens)
│   └── skills/                                # Domain skills (access-control, wire-protocol, form-lifecycle, etc.)
├── .claude/skills/                            # Claude Code pointers to the .agents skills
│
├── docs/                                      # Enterprise Documentation & Manuals
│   ├── devs/                                  # Developer portal (roadmap, project tree, layer review, core contract, operations)
│   └── manual/                                # Core banking business & operator manuals
│
├── mock/                                      # Offline Core Banking Simulator & Database Fixtures
│   ├── core/                                  # In-memory REST core (@mock/core)
│   │   ├── handlers/                          # Handlers by request pair (auth, query, inquiry, mutation)
│   │   ├── index.ts                           # mockCore(path, body, token): answers sendToCore when DATA_SOURCE=static
│   │   ├── transaction.ts                     # Reads the { context, data } of a /transaction request
│   │   ├── database-router.ts                 # Dynamic table router resolving canonical DB tables
│   │   └── response-factory.ts                # The core's REST reply envelope (coreSuccess, coreFail)
│   └── db/                                    # Simulated Core Banking In-Memory Tables (@mock/db)
│       ├── .rawResponse/rest/                 # Real core REST requests and replies, one pair per file
│       ├── SC_FORM_CONFIG/                    # Form layouts, one file per form; index.ts lists them
│       ├── SC_MODEL_CONFIG/                   # Models, one file per model; index.ts lists them
│       └── [TABLES].ts                        # The other canonical tables (AC_ACCOUNT, CUST_CUSTOMER, SC_MENU, etc.)
│
├── scripts/                                   # Standalone Tooling & Verification Harnesses
│   ├── cache/                                 # Redis cache maintenance scripts (clear, inspect)
│   ├── tools/                                 # Dev utilities (check-deprecated)
│   └── verify/                                # 19 verification suites (18 offline via pnpm verify:all, plus verify:api)
│       ├── verify-all.ts                      # Master runner executing the 18 offline suites
│       ├── hook-harness.ts                    # Runs React hooks without a DOM library (verify-store, verify-hooks)
│       └── verify-*.ts                        # Dedicated suites (access, client, command, form-spec, record, etc.)
│
└── src/                                       # Janata CBS Application Source Code
    ├── proxy.ts                               # Route session validation & security middleware
    │
    ├── app/                                   # Next.js 16 App Router (Layouts, Pages & BFF Endpoints)
    │   ├── (auth)/                            # Public operator authentication (login, change-password)
    │   ├── (docs)/                            # In-app markdown documentation portal (devs, manual)
    │   ├── (workbench)/                       # Core Banking Multi-Tab Workstation (MDI)
    │   │   ├── dashboard/                     # Main shell: renders the open workbench tabs (panel mode)
    │   │   └── screen/[id]/                   # Detached popup window for one screen (window mode)
    │   └── api/                               # Server-Side Backend-For-Frontend (BFF) Routes
    │       ├── proxy/route.ts                 # Canonical Core Gateway Proxy Route
    │       ├── login/route.ts                 # Operator authentication & session cookie minting
    │       ├── logout/route.ts                # Session revocation & cookie cleanup
    │       ├── session/route.ts               # Active session & branch context resolver
    │       ├── change-password/route.ts       # Authenticated password update endpoint
    │       ├── cache/route.ts                 # Token-guarded cache invalidation (DELETE)
    │       └── _lib/                          # Shared route helpers (sign-in flow, buildCoreRequest, askCore, auth level, record guards, inquiry rules, replies)
    │
    ├── components/                            # Reusable UI Primitives & CBS Scaffolding
    │   ├── cbs-command/                       # Command search palette (app-search) & command guidance; the grammar is in lib/cbs-command
    │   ├── cbs-form-engine/                   # Headless Dynamic Form Presentation Engine (FormRenderer, FormPreview)
    │   │   ├── components/                    # form-renderer, form-preview, form layout context
    │   │   │   ├── containers/                # Grouping layout containers (card-container, tab-group-container, audit-container)
    │   │   │   ├── fields/                    # field-factory, field-grid, field-row, object-field
    │   │   │   └── widgets/                   # High-density typed inputs (amount, date, rate, select, text, etc.)
    │   │   └── hooks/                         # use-field-options, use-model-lookup, use-multi-value
    │   ├── cbs-inquiry-engine/                # Inquiry rendering (InquiryTable, InquiryFilterBar, InquiryPreview) + useInquiryRunner()
    │   │   ├── components/                    # inquiry-table, inquiry-filter-bar, inquiry-preview, row actions (table/, filters/ parts)
    │   │   ├── hooks/                         # use-inquiry-runner
    │   │   └── run-inquiry.ts                 # Runs a saved inquiry: one page of rows from the core
    │   ├── cbs-menu/                          # Universal UI Navigation Menu Renderer (CbsMenuTree, CbsMenuTreeItem)
    │   │   ├── components/                    # cbs-menu-tree, cbs-menu-tree-item
    │   │   ├── hooks/                         # use-cbs-menu (active tree query)
    │   │   └── utils.ts                       # Tree traversal, active child matching & command resolution
    │   ├── cbs-screen/                        # Standard Banking Screen Layout & Lifecycle Scaffolding
    │   │   ├── header/                        # Form and inquiry headers, record actions, record-lookup-bar, validation checklist
    │   │   ├── hooks/                         # use-record-editor (on use-record-opener, use-record-lifecycle), use-idempotent-send, use-cbs-persistence, use-guarded-action, use-record-lookup
    │   │   ├── states/                        # Standard states (cbs-idle-state, cbs-error-state, cbs-system-skeleton)
    │   │   ├── tabs/                          # JSON viewer tab (cbs-json-viewer-tab, JSON diff)
    │   │   ├── cbs-auth-level.tsx             # The screen's authorization level, sent with every mutation
    │   │   └── cbs-screen-scaffold.tsx        # Outer container standardizing header, content & footer
    │   ├── cbs-settings/                      # Workstation Preferences Dialog (Appearance, profile, security, deactivation)
    │   ├── feedback/                          # Confirm dialog, empty state
    │   ├── layout/                            # Shell scaffolding (workbench-shell, app-sidebar, app-tabbar, idle-timeout & single-tab watchers)
    │   │   ├── sidebar/                       # Navigation tree, branch switcher & theme toggle
    │   │   └── tabs/                          # MDI Multi-tab bar & detached multi-window controls
    │   └── ui/                                # Atomic Design System Primitives (Tailwind v4 semantic tokens)
    │
    ├── features/                              # Pure Banking Domain Screens & Workflows
    │   ├── auth/                              # Operator login & password management flows
    │   ├── docs/                              # In-app Markdown/Mermaid docs viewer & PDF compiler
    │   ├── operations/                        # Generic screens (forms/ops-form.tsx, inquiries/ops-inquiry.tsx)
    │   ├── system/                            # Banking System Administration & Visual Designers
    │   │   ├── form-config/                   # Visual Form Designer (FORM.SCHEMA records)
    │   │   │   ├── components/designer/       # DnD canvas, field palette, property inspector, 12-col grid
    │   │   │   ├── hooks/                     # use-form-config, use-fc-field-movement, use-fc-persistence
    │   │   │   └── sys-form-config.tsx        # Form Designer screen entrypoint
    │   │   ├── inquiry-config/                # Inquiry Designer Studio (INQUIRY.SCHEMA records)
    │   │   │   ├── components/                # Column configurator, filter builder, actions, preview
    │   │   │   ├── hooks/                     # use-inquiry-config, use-ic-column-ops, use-ic-filter-ops
    │   │   │   └── sys-inquiry-config.tsx     # Inquiry Designer screen entrypoint
    │   │   ├── menu-designer/                 # Menu Designer Studio (MENU.MGT records)
    │   │   │   ├── components/canvas/         # Catalog, tree canvas, node inspector, menu-tree/ subcomponents
    │   │   │   ├── fields/                    # Declarative form specs (md-general-fields, md-inspector-fields)
    │   │   │   ├── hooks/                     # use-menu-designer, use-canvas-dnd, use-md-tree-ops
    │   │   │   └── sys-menu-designer.tsx      # Menu Designer screen entrypoint
    │   │   └── model-config/                  # Metamodel Dictionary Studio (MODEL.DEFINITION records)
    │   │       ├── components/property/       # Property list, property item, property inspector
    │   │       ├── hooks/                     # use-model-config, use-mc-persistence, use-mc-property-ops
    │   │       └── sys-model-config.tsx       # Metamodel Studio screen entrypoint
    │   └── workbench/                         # MDI Dynamic Screen Loader & Component Registry
    │       ├── loader.tsx                     # ScreenLoader: renders a tab or popup screen
    │       ├── registry.tsx                   # resolveScreen(): alias → BESPOKE_SCREENS → INQ → OpsForm
    │       └── standalone-screen.tsx          # Popup host: rebuilds the tab from URL + draft, docks back
    │
    ├── hooks/                                 # Shared hooks (use-cbs-access, use-idle-timeout, use-single-tab, use-activity-reporter, use-container-width, use-mobile)
    │
    ├── lib/                                   # Headless CBS Core Banking Subsystems (Pure TypeScript)
    │   ├── cbs-access/                        # Banking Entitlements (RIDASHL), RECORD_ACTIONS & Four-Eyes rules
    │   ├── cbs-client/                        # Payload factories, the /api/proxy transport & TanStack queries
    │   ├── cbs-command/                       # Terminal Command Grammar, Aliases & Dispatcher Engine
    │   ├── cbs-form-spec/                     # Form Schema Compiler & 12-Column Grid Coordinate Engine
    │   ├── cbs-hotkeys/                       # Screen keys (F2, F5–F8, F10, Esc) and Ctrl+K
    │   ├── cbs-inquiry-spec/                  # Inquiry columns, filter serialization, row command templates
    │   ├── cbs-record/                        # Baseline & unsaved-change tracking (deltas), how a read opens the screen
    │   ├── cbs-screen/                        # Screen Lifecycle, Persistence Orchestrator & BroadcastChannel Bus
    │   ├── core-config/                       # Isomorphic Configuration & Environment Secrets (server.ts is server-only)
    │   ├── core-logger/                       # Banking-Grade Structured Logger & PII Redaction
    │   ├── core-utils/                        # cn, currency, date, export (CSV/HTML/XML), id, cbsStorage, string
    │   ├── data-parsers/                      # Core reply readers (record, records, audit stamp) & login/config parsers
    │   ├── data-schemas/                      # Zod Runtime Schemas & Domain Invariant Contracts
    │   ├── infra-core/                        # Server-Only REST Core Transport: dispatch, sendToCore, core login/logout
    │   └── infra-redis/                       # Server-Only Redis Session & Cache, with in-memory fallback
    │
    ├── store/                                 # Global Client State Management (Zustand & Context)
    │   ├── alert/                             # Confirmation dialog store
    │   ├── session/                           # Operator session, clearance & branch context store
    │   ├── theme/                             # Theme provider (next-themes) and accent hook
    │   ├── workbench/                         # Workbench tabs (open tabs, active tab, drafts, dirty)
    │   ├── scoped-store.ts                    # useLazyStore / useScopedStore / useScopedStoreApi
    │   └── root-provider.tsx                  # CbsAppStoreProvider (mounted by the shell and each popup)
    │
    └── types/                                 # Canonical Core Banking TypeScript Contracts
        ├── access.ts                          # Record functions (one right each), open functions, command letters, labels
        ├── core-status.ts                     # The core's status codes and categories, and their outcome (coreOutcome)
        ├── protocol.ts                        # Request types, allowed pairs, core paths, list modes & control tables
        ├── screen.ts                          # Screen modes (IDLE, VIEW, EDIT), record origin, inquiry steps
        └── status.ts                          # Record statuses: the core's (LIVE "", INAU, IHLD, REVE, VERF, HNAU) plus the app's NEW and DEL
```

---

## 3. Subsystem Cross-Reference Guide

| Domain Subsystem              | Architectural Location                                      | Primary Role & Invariants                                                                                               |
| :---------------------------- | :---------------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------- |
| **Authentication & Session**  | `src/features/auth/`, `src/store/session/`                  | Operator login, credentials change, session cookie management.                                                          |
| **Access Rights & Four-Eyes** | `src/lib/cbs-access/`, `src/app/api/_lib/record-guards.ts`  | RIDASHL rights and the Maker $\neq$ Checker rule, in the UI and again in the proxy.                                     |
| **Command Gateway**           | `src/components/cbs-command/`, `src/lib/cbs-command/`       | Terminal syntax parser, aliases, and screen navigation router.                                                          |
| **BFF Wire Client**           | `src/lib/cbs-client/`, `src/app/api/proxy/`                 | Typed request payload factories dispatched strictly via `/api/proxy`.                                                   |
| **Core Transport & Cache**    | `src/lib/infra-core/`, `src/lib/infra-redis/`               | Server-only: posts to the core (or the mock), sessions and the spec cache.                                              |
| **Form Engine**               | `src/components/cbs-form-engine/`, `src/lib/cbs-form-spec/` | Spec-driven rendering on a 12-col grid; values stay with the screen.                                                    |
| **Record State**              | `src/lib/cbs-record/`                                       | Baseline vs current values for unsaved-change tracking, and how a read opens the screen. A save sends the whole record. |
| **Inquiry Engine**            | `src/components/cbs-inquiry-engine/`                        | Inquiry execution (one page from the core at a time), filtering, sorting and row commands.                              |
| **Visual Form Designer**      | `src/features/system/form-config/`                          | Visual DnD layout builder supporting root fields, cards, and tab groups.                                                |
| **Menu Hierarchy Designer**   | `src/features/system/menu-designer/`                        | Visual navigation tree builder and hierarchy reordering.                                                                |
| **Metamodel Dictionary**      | `src/features/system/model-config/`                         | Data dictionary schema definitions, datatypes, and foreign lookups.                                                     |
| **Screen Lifecycle**          | `src/components/cbs-screen/`, `src/lib/cbs-screen/`         | Standard action headers, persistence workflows, cross-tab bus sync.                                                     |
| **MDI Workbench Shell**       | `src/components/layout/`, `src/store/workbench/`            | Multi-tab bar, detached popup windows, and navigation sidebar.                                                          |
| **Mock Core Simulator**       | `mock/core/`, `mock/db/`                                    | Offline simulated core banking protocol handlers and DB fixtures.                                                       |
| **Verification Test Suite**   | `scripts/verify/`                                           | 19 standalone tsx suites (18 in `pnpm verify:all`, plus the live `verify:api`).                                         |
