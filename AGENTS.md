# Project agent memory

This file is the project's committed home for project-intrinsic agent knowledge: build, test, release, architecture, and sharp-edge notes that should travel with the code.

- This is an engineering-demonstration repo: DO handlers stay thin, all logic in Inversify-resolved services. Architecture and how-to-extend are in `README.md` — keep it authoritative when changing structure.
- Verify with `npm test` (plain vitest, offline) and `npm run typecheck`. No integration test pool; no deploys ever (`wrangler.toml` is local-only by design).
- Inversify wiring uses explicit `@inject(TYPES.X)` tokens on purpose: esbuild (vitest) and Cloudflare's bundler don't emit decorator metadata, so implicit type-based injection would break at runtime.

## Maintaining this file

Keep this file for knowledge useful to almost every future agent session in this project.
Do not repeat what the codebase already shows; point to the authoritative file or command instead.
Prefer rewriting or pruning existing entries over appending new ones.
When updating this file, preserve this bar for all agents and keep entries concise.
