Review the entire codebase in this repository, not a diff. Every tracked file was written for this project (see `git log`: phases 0–6 plus one config commit), so all of it is in scope:

- `src/` — SvelteKit 2 / Svelte 5 (runes) app, the pure-TypeScript probability engine under `src/lib/engine/`, the Web Worker client, state/persistence/share-link code, components and charts, unit tests (`*.test.ts`), validation runs (`*.validate.ts`) and Playwright tests (`*.e2e.ts`).
- `research/` — Python scripts whose results the engine relies on.
- Config and CI: `vite.config.ts`, `vitest.validate.config.ts`, `playwright.config.ts`, `eslint.config.js`, `tsconfig.json`, `package.json`, `.github/workflows/`.

Skip `node_modules/`, `build/`, `test-results/` and `package-lock.json`.

`PLAN.md` is the specification. Read it first, especially §2 (game mechanics, exactness rules in §2.8, performance in §2.9) and §6 (testing). The engine is meant to be exact: no Monte Carlo in the app, no truncation or approximation beyond what PLAN.md explicitly allows. The person this is for is an expert in Genshin Impact's gacha mechanics and expects rigorous probability handling.

Look for, in priority order:
1. Correctness bugs: wrong probabilities, pity/guarantee/Capturing Radiance/Fate Point/Starglitter mechanics that differ from PLAN.md or the game, off-by-one errors, lost probability mass, numerical problems, wrong support bounds ("possible from"/"guaranteed from"), state or persistence bugs, share-link decoding issues, worker/UI races.
2. Places where code silently disagrees with PLAN.md, or PLAN.md/README claims that the code doesn't back up.
3. Tests that don't test what they claim, or oracles that share a bug with the code they check.
4. Security issues (e.g. untrusted share-link or localStorage input), accessibility problems, and performance problems that matter.

Report only real issues you have checked against the code. For each finding give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. Do not modify any files. You may run the existing tests (`npx vitest run`) if the sandbox allows it.
