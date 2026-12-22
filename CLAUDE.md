# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Claude Code notes

- `AGENTS.md` (above) is the single source for gates, commands, invariants and the architecture map. Don't repeat it here.
- `README.md` is a product overview; where it disagrees with `AGENTS.md`, `AGENTS.md` wins.
- `.claude/skills/*` are pointers: each one loads the matching `.agents/skills/*/SKILL.md`. Edit the `.agents` file, never the pointer.
- `.agents/rules/*` are not imported: Read the matching file before touching its area (layers, Next.js, security, styling).
- New here? `docs/devs/PROJECT_ROADMAP.md` is the reading order; levels 5 (request path) and 6 (schema-driven forms) are the heart of the system.

### Running the gates

- On Windows the PowerShell tool is 5.1, which has no `&&`: run gate chains (`pnpm lint:fix && pnpm typecheck && pnpm verify:all`) in the Bash tool, or chain with `;` / `if ($?) { … }` in PowerShell.
- When `verify:all` fails, rerun the named suite with `pnpm verify:<name>` to see its full output. The suites are plain `tsx` scripts with no watch mode and no per-case filter — the whole suite runs, and a single file runs directly with `pnpm exec tsx scripts/verify/<file>.ts`.
- A `pnpm lint` failure can be a layer violation, not a style one: `biome.json` mirrors the `LAYERS` ranks as per-directory `noRestrictedImports` overrides (L0 contracts, `core-*`/`infra-*`, `lib/cbs-*`, `store`, `hooks`, `components`). Fix the import direction or notify upward via the adapter bus — never relax `biome.json` or the `verify:layers` table.
- Biome skips `src/components/ui/`, `src/hooks/use-mobile.ts`, `*.css` and `mock/db/.rawResponse`, so a clean `pnpm lint` says nothing about those. Add primitives with `pnpm ui:add`, never by hand.
- After deleting or adding exports, run `pnpm knip` (unused files/exports/deps) and `pnpm deprecated` — they back the "no dead code" and "zero legacy" rules that `verify:all` can't see.
- `.env.local` is gitignored but present in this working copy and already offline-ready (`DATA_SOURCE=static`, `CACHE_ENABLED=false`). Read it before changing env behaviour; don't overwrite it with `.env.example`.

### Conventions Claude tends to get wrong here

- The `node_modules/next/dist/docs/` guides are the Next.js 16 reference — check them instead of recalling older App Router behaviour.
- The block `next dev` writes at the top of `AGENTS.md` is generated. Leave it in the diff rather than deleting it; deleting only re-creates the uncommitted change.
- `NEXT_PUBLIC_*` values are compiled into the browser bundle, and the `Dockerfile` build stage forces `DATA_SOURCE=static` only for `pnpm build`. After changing a `NEXT_PUBLIC_*` value, rebuild with `docker compose up -d --build`; a restart keeps the old value (`docs/devs/PRODUCTION_OPERATIONS.md` §8).
- The AGENTS.md commit rule overrides Claude Code's default: never add a `Co-Authored-By` trailer or a "Generated with Claude Code" line to commits or PRs.
