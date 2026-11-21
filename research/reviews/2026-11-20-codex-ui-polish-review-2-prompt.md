I've fixed the code based on your feedback. Re-review the uncommitted changes against HEAD 23c6446 (`git diff HEAD`); ignore `research/reviews/`.

What changed, by finding:

1. **Outcome bar and two-weapon objectives**: not changed in this round. You're right that the step before an "A + B" completion folds in having one of the two weapons, so "No milestone yet" is false when that objective is first. It predates these commits; a fix needs either new labels or the engine to give partial progress (the marginals don't determine P(any copy) for targets above 1), which is the user's call. It goes to them.

2. **Label dots** (`crossing` in `src/lib/state/results.ts`, used in `MilestoneCurves.svelte`): a label's dot is now where the drawn line crosses its level, on the segment from the last pull below it to the first at or above it, not at that pull and the level. `drawn` gives the path's value at N, shared by the path and the labels. Unit test in `results.test.ts`: two hand-made lines, your pity-89 case (crossing at 0.5, not 1), and, for every curve of a mixed plan at 25/50/75%, the interpolated line at the crossing equals the level to 12 digits.

3. **Strategy text with input errors** (`store.strategyFor`, `src/lib/state/plan.svelte.ts`): returns null while there are input errors or after an engine error, as the results panel hides then. The two-weapon e2e test makes weapon pity invalid at 0 Fate Points and checks the strategy disappears, then comes back when fixed.

4. **Forgetting and the backup** (`forgetHistory`): the same forgetting (`forgetIn`) now applies to the plan a share link set aside (`BACKUP_KEY`), saved back. New e2e test: a plan with a helper 5★, a share link of another plan opened over it, Forget in the shared plan, then Restore my plan: the counter is Unknown and the helper empty.

5. **Focus after a reset from the chip** (`AdvancedSettings.svelte`): the dialog records what had focus when it opened; on close, if that element is gone, it focuses the gear. The settings e2e test now checks the gear has focus after Escape in the chip case.

6. **The helper at its limit** (`CounterHelper.svelte`): a `full` flag (`results.length >= MAX_HISTORY`), used by the add buttons and their focus handling as before; with the counter still open, the note says "The list holds at most 200." instead of "Adding earlier ones may settle it."

7. **Confidence picker** (`PullsNeeded.svelte`): wrapped in `ml-auto`, so when it wraps under the title it stays at the right, and the caption's "top-right" holds. New e2e test at 320 and 1280 px: the picker's right edge is the figure's, and its top is no lower than one gap under the title.

8. **The phone bar test**: it now waits for the first result before sliding (your race). It still failed once in a full run; the failure was `scrollWidth` 807 instead of 390, read once right after the resize, before the charts' ResizeObserver shrank them. It now polls (`expect.poll`). 20 parallel repeats and two full runs pass.

I checked that the new tests for 3, 4, 5 and 7 fail on the old code (each at the expected assertion), and the unit test for 2 gives 1 rather than 0.5 with the old placement.

Lint, `svelte-check`, 276 unit tests and 72 Playwright tests pass.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
