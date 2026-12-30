# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Claude Code notes

- `AGENTS.md` (above) is the single source for gates, commands, invariants and the architecture map. Don't repeat it here.
- `README.md` is a product overview; where it disagrees with `AGENTS.md`, `AGENTS.md` wins.
- `.claude/skills/*` are pointers: each one loads the matching `.agents/skills/*/SKILL.md`. Edit the `.agents` file, never the pointer.
- `.agents/rules/*` are not imported: Read the matching file before touching its area (layers, Next.js, security, styling).
- New here? `docs/devs/PROJECT_ROADMAP.md` is the reading order; levels 5 (request path) and 6 (schema-driven forms) are the heart of the system.
- A layer-by-layer review is under way. `docs/devs/LAYER_REVIEW.md` §15 holds its status and the deferred findings: check there before reporting or fixing something you noticed in passing, since a deferred finding waits for its layer's turn.

### Running the gates

- On Windows the PowerShell tool is 5.1, which has no `&&`: run gate chains (`pnpm lint:fix && pnpm typecheck && pnpm verify:all`) in the Bash tool, or chain with `;` / `if ($?) { … }` in PowerShell.
- `verify:all` runs the suites one after another and prints a failing suite's full output, so read that before rerunning anything. While fixing, run only that suite (`pnpm verify:<name>`, or `pnpm exec tsx scripts/verify/<file>.ts`). The suites are plain `tsx` scripts with no watch mode and no per-case filter; they don't depend on each other, so several can run at once.
- To run every gate faster, use this in the Bash tool. `lint:fix` goes first because it writes files; typecheck and the 18 offline suites (six at a time) then run side by side. It prints a suite's output only on failure and ends with `gates exit 0` when all pass. For the suites alone, run just the `ls … | xargs …` part. A new `verify-*.ts` file is picked up here by its name, but `verify:all` needs it added to `SUITES`.

  ```bash
  pnpm lint:fix && {
    pnpm typecheck & t=$!
    ls scripts/verify/verify-*.ts | grep -vE 'verify-(all|api-live)' | xargs -P 6 -I{} sh -c 'o=$(pnpm exec tsx {} 2>&1) && echo "PASS {}" || { echo "FAIL {}"; echo "$o"; exit 1; }' & s=$!
    r=0; wait $t || r=1; wait $s || r=1; echo "gates exit $r"; (exit $r)
  }
  ```
- A `pnpm lint` failure can be a layer violation, not a style one: `biome.json` mirrors the `LAYERS` ranks as per-directory `noRestrictedImports` overrides (L0 contracts, `core-*`/`infra-*`, `lib/cbs-*`, `store`, `hooks`, `components`). Fix the import direction or notify upward via the adapter bus — never relax `biome.json` or the `verify:layers` table.
- Biome skips `src/components/ui/`, `src/hooks/use-mobile.ts`, `*.css` and `mock/db/.rawResponse`, so a clean `pnpm lint` says nothing about those. Add primitives with `pnpm ui:add`, never by hand.
- After deleting or adding exports, run `pnpm knip` (unused files/exports/deps) and `pnpm deprecated` — they back the "no dead code" and "zero legacy" rules that `verify:all` can't see. `pnpm deprecated` already exits 1 on three known uses of `priority` (deferred finding D6 in `docs/devs/LAYER_REVIEW.md` §15); only a new one is yours.
- **Check `DATA_SOURCE` in `.env.local` before `pnpm dev`.** The file is gitignored and the owner switches it between the mock and a live core; with `rest`, every save, authorize or delete you try is a real write on that core. To work offline, leave the file alone and override it in the shell, which wins over `.env.local`: `DATA_SOURCE=static CACHE_ENABLED=false pnpm dev` (Bash tool). Sign on with a user from `mock/db/SC_USER.ts`.
- The other env files: `.env` (also gitignored) is what Docker Compose reads. `verify:api` reads `.env.local` itself, so it signs on at whatever `CORE_URL` is there. `cache:clear` and `cache:inspect` read neither file: they use `REDIS_URL` / `REDIS_KEY_PREFIX` from the shell, or `redis://127.0.0.1:6379` and `cbs`. `cache:clear` removes only spec and menu keys, never sessions; `cache:inspect` prints every key with the start of its value, sessions included, so treat its output as sensitive. Both exit 0 even when Redis can't be reached: read the output, not the exit code.

### Conventions Claude tends to get wrong here

- The `node_modules/next/dist/docs/` guides are the Next.js 16 reference — check them instead of recalling older App Router behaviour.
- `next dev` generates two blocks in `AGENTS.md`, between `BEGIN:nextjs-agent-*` markers: the rules at the top and the upgrade reminders at the bottom. Leave them in the diff rather than deleting them; deleting only re-creates the uncommitted change.
- `NEXT_PUBLIC_*` values are compiled into the browser bundle, and the `Dockerfile` build stage forces `DATA_SOURCE=static` only for `pnpm build`. After changing a `NEXT_PUBLIC_*` value, rebuild with `docker compose up -d --build`; a restart keeps the old value (`docs/devs/PRODUCTION_OPERATIONS.md` §8).
- `next.config.ts` sets `output: "standalone"`, so `pnpm start` prints a warning that `next start` doesn't work with it. Production runs `node server.js` from `.next/standalone`, with `public/` and `.next/static` copied in beside it (see the `Dockerfile`).
- The AGENTS.md commit rule overrides Claude Code's default: never add a `Co-Authored-By` trailer or a "Generated with Claude Code" line to commits or PRs.
