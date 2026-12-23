# Genshin Gacha Calc

Exact odds of reaching each milestone of a Genshin Impact wish plan (every character copy and weapon
copy) as a function of pulls, for the Character Event and Weapon Event banners and the Chronicled Wish
(any number of items of one type from one wish per objective, designated for the fewest 5★s on
average; the Lightrace Wish shares its rules and pity). An optional
Starglitter mode counts the Masterless Starglitter the plan's own pulls refund on every banner.
It works in fates and is approximate. With the ownership slider and unknown 4★ pity, it was within
0.2 percentage points of simulation for the tested plans with separate pools (PLAN.md §1.7). The plan can also track chosen 4★ characters
and weapons: the copies its own pulls give them, as expected copies and the exact chance of each
constellation (C0–C6) or number of weapon copies within N pulls (PLAN.md §1.8). Outside Starglitter
mode, a card can pull for its wish's 4★s too, or for them alone (PLAN.md §1.9). Design, model and
evidence: [`PLAN.md`](PLAN.md); the app's own "How it works" page (`/methodology`) computes its
figures from the same parameters the engine uses. Python prototypes behind the numbers:
[`research/`](research/).

SvelteKit + Svelte 5 + Tailwind CSS v4 + TypeScript, built as a static site (`adapter-static`).

## Status

| Phase                          | Scope                                                                                  | State |
| ------------------------------ | -------------------------------------------------------------------------------------- | ----- |
| 0. Scaffold                    | SvelteKit, Tailwind, Vitest, Playwright, adapter-static, CI                            | done  |
| 1. Engine core                 | pity, character chain, composition, exact support, `Prob` and formatting, test oracles | done  |
| 2. Weapon objectives           | weapon chain, both-weapon objectives, min-E policy, Fate Point switch timing           | done  |
| 3. Inputs and state            | starting state, objective cards, counter helper, currency, autosave, share links       | done  |
| 4. Visualizations              | milestone curves, budget panel, outcome bar, pulls-needed chart, table                 | done  |
| 5. Starglitter                 | cost-domain kernels, Starglitter support analysis, slider UI, Monte Carlo validation   | done  |
| 6. Polish                      | methodology page, accessibility pass, performance, error and empty states              | done  |
| 7. Chronicled Wish             | Chronicled pity and chain, one target per card, card and pity field                    | done  |
| 8. Chronicled Starglitter      | the wish's 5★ and 4★ character counts, exact Chronicled 4★ refunds, support, simulator | done  |
| 9. 4★ copies                   | tracked 4★s' expected copies and exact copy counts (C0–C6, ×1–×5), the "4★ copies" tab | done  |
| 10. Assumed milestones         | a milestone assumed reached: chances given it, and the pulls after it                  | done  |
| 11. Several Chronicled targets | any number of items of one type per Chronicled card, min-E designation, outcome steps  | done  |
| 12. One phase                  | cards grouped into phases, whose character cards share their featured 4★s              | done  |
| 13. 4★ targets                 | cards that also want 4★s up to a level, or only them, with copies from every wish      | done  |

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

Pass `starglitter: { maxedShare }` (the share of other characters already at C6, 0–1, plus an
optional `leftover` of Starglitter in hand) and the budget and every curve are in fates instead.
On the first character objective of a phase, `featured4: [-1, 2, 6]` sets the starting trio to
unowned, C2 and C6. Omit `featured4` to use the slider. If weapon objectives come first on that
phase, set `trioFromWeapon` on the first character objective to the first such weapon's id.
Later character objectives with `samePhase: true` share the trio and its drops.
The guaranteed budget allows for unowned 4★s you enter to drop on earlier banners, even
across phases. The odds estimate only tracks a trio's levels within its phase.
Each banner's optional `fourStar` start applies to both refunds
and tracked copies. For example, `start.character.fourStar = { pity: 9, guaranteed: true }`
makes the next non-5★ a featured 4★. The Chronicled Wish takes only `pity`.

A tracked 4★ with a `goal: { on, current, target }` is wanted on objective `on`, which is done when its
5★s and its 4★s are; `fiveStar: false` on the objective wants only the 4★s. Nothing guarantees one
given 4★, so `guaranteedFrom` is `Infinity` from there on.

- `model/`: rates and outcome chains (`character.ts`, `weapon.ts`, `chronicled.ts`), with every
  constant in `model/params.ts`;
  `starglitter.ts` holds the refunds (standard 5★ losses, the 4★ refund distributions).
- `dist/`: dense distributions (sums of non-negative products only) and the `Prob` type;
  `cost.ts` has the Starglitter-mode helpers, including the FFT.
- `plan/`: normalization, kernels, composition across objectives, exact support analysis, and the
  Fate Point strategy (`strategy.ts`: switch-timing candidates scored at the budget). Starglitter
  mode composes in `cost.ts` and bounds its supports in `support-sg.ts`. The tracked 4★s' expected
  copies are in `fourstar.ts` and their copy counts in `copycount.ts`, run as one task that yields
  between slices of work (`slice.ts`). Plans with 4★ targets run a pull-by-pull DP per wish
  (`targets.ts`), sliced too, within a limit on its work (`targetsize.ts`).
- `testing/`: test oracles: a pull-by-pull brute force, an exact BigInt rational chain, a path
  enumerator, the per-pull optimal Fate Point DP and a pull-by-pull search for the Starglitter
  supports.
- `methodology.ts`: the figures on the methodology page, computed from `model/params.ts`.

`src/lib/sim/` is the Monte Carlo reference simulator (pull by pull, with real 4★ and 5★ owners and
a running Starglitter balance), used by `npm run validate`.

## App

`src/lib/state/` holds the editable plan (`schema.ts`), autosave, share links (`#p=…` in the URL
hash) and the Fate Point control's view model; `plan.svelte.ts` is the reactive store. The engine
runs in a Web Worker (`src/lib/worker/`); the 4★ copies follow the 5★ results there, as a separate
task that carries on through changes to names or refund settings. Components live in `src/lib/components/`. Routes: the
planner (`/`), the methodology page (`/methodology`) and a not-found page (`404.html`). Playwright
runs axe-core accessibility checks (WCAG 2.2 A and AA) on every page in both color schemes.

## Commands

```sh
npm install
npm run dev          # dev server
npm run test:unit    # Vitest (watch); add -- --run for a single pass
npm run test:e2e     # Playwright (downloads Chromium on first run)
npm run lint         # Prettier + ESLint
npm run check        # svelte-check / TypeScript
npm run build        # static site in build/
npm run validate     # engine vs the simulator (~6 min); VALIDATE_SCALE=10 for release runs (~1 h)
```
