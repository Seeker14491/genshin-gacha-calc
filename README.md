# Genshin Gacha Calc

Exact odds of reaching each milestone of a Genshin Impact wish plan (every character copy and weapon
copy) as a function of pulls, for the Character Event and Weapon Event banners. Design, model and
evidence: [`PLAN.md`](PLAN.md). Python prototypes behind the numbers: [`research/`](research/).

SvelteKit + Svelte 5 + Tailwind CSS v4 + TypeScript, built as a static site (`adapter-static`).

## Status

| Phase                | Scope                                                                                  | State   |
| -------------------- | -------------------------------------------------------------------------------------- | ------- |
| 0. Scaffold          | SvelteKit, Tailwind, Vitest, Playwright, adapter-static, CI                            | done    |
| 1. Engine core       | pity, character chain, composition, exact support, `Prob` and formatting, test oracles | done    |
| 2. Weapon objectives | weapon chain, both-weapon objectives, min-E policy, Fate Point switch timing           | done    |
| 3. Inputs and state  | starting state, objective cards, counter helper, currency, autosave, share links       | done    |
| 4. Visualizations    | milestone curves, budget panel, outcome bar, pulls-needed chart, table                 | done    |
| 5. Starglitter       | cost-domain kernels, Starglitter support analysis, slider UI                           | next    |
| 6. Polish            | methodology page, accessibility pass, performance                                      | planned |

## Engine

`src/lib/engine/` is pure TypeScript with no Svelte imports.

```ts
import { computePlan, probAt, formatProb } from '#lib/engine/index.js';

const result = computePlan({
	start: {
		character: { pity: 20, guaranteed: false, counter: 1 },
		weapon: { pity: 0, guaranteed: false }
	},
	objectives: [{ kind: 'character', id: 'a', name: 'Furina', current: -1, target: 1 }]
});
for (const m of result.milestones) {
	console.log(m.label, formatProb(probAt(m, 160)).text, `guaranteed from ${m.guaranteedFrom}`);
}
```

- `model/`: rates and outcome chains, with every constant in `model/params.ts`.
- `dist/`: dense distributions (sums of non-negative products only) and the `Prob` type.
- `plan/`: normalization, kernels, composition across objectives, exact support analysis, and the
  Fate Point strategy (`strategy.ts`: switch-timing candidates scored at the budget).
- `testing/`: test oracles: a pull-by-pull brute force, an exact BigInt rational chain, a path
  enumerator and the per-pull optimal Fate Point DP.

## App

`src/lib/state/` holds the editable plan (`schema.ts`), autosave, share links (`#p=…` in the URL
hash) and the Fate Point control's view model; `plan.svelte.ts` is the reactive store. The engine
runs in a Web Worker (`src/lib/worker/`). Components live in `src/lib/components/`.

## Commands

```sh
npm install
npm run dev          # dev server
npm run test:unit    # Vitest (watch); add -- --run for a single pass
npm run test:e2e     # Playwright (downloads Chromium on first run)
npm run lint         # Prettier + ESLint
npm run check        # svelte-check / TypeScript
npm run build        # static site in build/
```
