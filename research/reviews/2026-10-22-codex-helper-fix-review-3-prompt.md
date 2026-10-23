Review the uncommitted changes on `master` against HEAD (b38e7c0): `git diff HEAD`. Ignore `research/reviews/`. They fix the findings of three earlier reviews: your review of b38e7c0 (`research/reviews/2026-10-22-codex-helper-review-gpt-6.1-sol-xhigh.md`), of the first fixes (`2026-10-22-codex-helper-fix-review-1-gpt-6.1-sol-xhigh.md`) and of the second (`2026-10-22-codex-helper-fix-review-2-gpt-6.1-sol-xhigh.md`). The "Review", "Second review" and "Third review" notes at the end of PLAN.md §7 describe the rounds, and §1.2 is the updated specification.

`PLAN.md` is the specification. The engine is meant to be exact, and the person this is for is an expert in Genshin Impact's gacha mechanics who expects rigorous probability handling: no displayed number may be wrong or mislabeled, and 0% or 100% appear only for exact results (§3).

The third round's fixes:
1. `counter2Setting` (`src/lib/state/schema.ts`) stores a custom counter-2 setting on the field's 0.01% steps, for typed values (`store.setCounter2`) and for saved and shared plans (the sanitizer).
2. `asksBeforeV5` and `evidenceStart` (`src/lib/engine/model/history.ts`) decide when the answer about the last 5★ before 5.0 counts: only where the 5★s since leave it open, as the helper's `asks` does. `normalize.ts` reports a missing answer there (`counter-start`) and ignores one elsewhere, and `StartState.svelte` and `CounterHelper.svelte` use the same rule.

Check:
1. Whether each fix is complete and correct. For 1: is there any remaining path by which a counter-2 value off the 0.01% grid reaches the engine or a view (the slider, the number field, the reset buttons, share links, backups), or by which a view shows the setting as a value it is not? Does stepping change a value's meaning at the ends (50% and 100%) in a way the UI doesn't show? For 2: can the helper, the starting state and the engine still disagree about a list back to 5.0 in any state?
2. Whether the third round introduces new bugs, or breaks a fix from an earlier round.
3. Whether the new tests verify what they claim, and whether PLAN.md, the methodology page and the code comments say anything the code doesn't back up.
4. Anything in b38e7c0 or the earlier rounds that your previous reviews missed, if you find it.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. If you find none, say so. Do not modify any files. You may run the unit tests (`npx vitest run`) if the sandbox allows it. The Playwright tests need a build and a browser, so read them rather than run them.
