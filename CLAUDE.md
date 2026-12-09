# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Claude Code notes

- `AGENTS.md` (above) is the single source for gates, commands, invariants and the architecture map. Don't repeat it here.
- `README.md` is a product overview; where it disagrees with `AGENTS.md`, `AGENTS.md` wins.
- `.claude/skills/*` are pointers: each one loads the matching `.agents/skills/*/SKILL.md`. Edit the `.agents` file, never the pointer.
- `.agents/rules/*` are not imported: Read the matching file before touching its area (layers, Next.js, security, styling).
- When `verify:all` fails, rerun the named suite with `pnpm verify:<name>` to see its full output.
- On Windows the PowerShell tool is 5.1, which has no `&&`: run gate chains (`pnpm lint:fix && pnpm typecheck && pnpm verify:all`) in the Bash tool, or chain with `;` / `if ($?) { … }` in PowerShell.
- The AGENTS.md commit rule overrides Claude Code's default: never add a `Co-Authored-By` trailer or a "Generated with Claude Code" line to commits or PRs.
