Review the uncommitted changes on `master` against HEAD (b38e7c0): `git diff HEAD`. Ignore `research/reviews/`. They fix the four findings of your review of b38e7c0, in `research/reviews/2026-10-22-codex-helper-review-gpt-6.1-sol-xhigh.md` (its prompt is `2026-10-22-codex-helper-review-prompt.md`). The "Review (Codex, GPT-6.1 Sol xhigh; `research/reviews/2026-10-22-codex-helper-review-*`)" notes at the end of PLAN.md §7 describe the fixes, and §1.2 is the updated specification.

`PLAN.md` is the specification. The engine is meant to be exact, and the person this is for is an expert in Genshin Impact's gacha mechanics who expects rigorous probability handling: no displayed number may be wrong or mislabeled, and 0% or 100% appear only for exact results (§3).

The fixes:
1. A counter settled from the long run now goes to the plan as its 5★s (`{ recent }`), so it follows the counter-2 setting; only a list back to 5.0 becomes a plain counter (`CounterHelper.svelte`, `apply`). The starting state (`StartState.svelte`) shows odds that leave one counter as that counter, with "Settled by your latest 5★s."
2. `ObjectiveList.svelte` ends a drag, the card back in place, whenever the objectives' order changes under it.
3. The helper and the starting state format each counter's odds with `formatProb` through a new `counterProb` (`history.ts`).
4. The warning for an impossible loss at counter 2 with a 100% win chance is reworded (`history.ts`, `nearest`).
Also: focus moves on to the add row when "Lost 50/50" disables itself and when "Clear" removes itself (`CounterHelper.svelte`, `add` and `clear`).

Check:
1. Whether each fix is complete and correct. For 1: can the starting state, the helper and the engine disagree about the counter, the guarantee or the odds in any state (a guarantee toggle, picking a counter by hand, reopening the helper, an invalid counter-2 setting, an impossible list, share links, which carry `{ recent }` but not the helper's list)? Is the claim that a list back to 5.0 sets the counter at any counter-2 setting right? For 3: is `counterProb`'s exactness claim (zero odds are exact, so 0% and 100% only when one counter is left) true for every setting, including the extremes?
2. Whether the fixes introduce new bugs, including in the drag (an effect that ends the drag on every order change, including the move its own release makes) and the focus moves.
3. Whether the new tests (`history.test.ts`, `planner.e2e.ts`) verify what they claim, and whether PLAN.md §1.2, the §7 notes and the methodology page's new paragraph say anything the code doesn't back up.
4. Anything in b38e7c0 that your previous review missed, if you find it.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. Do not modify any files. You may run the unit tests (`npx vitest run`) if the sandbox allows it. The Playwright tests need a build and a browser, so read them rather than run them.
