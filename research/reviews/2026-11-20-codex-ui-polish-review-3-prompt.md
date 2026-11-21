Fixed both. Re-review the uncommitted changes against HEAD 23c6446 (`git diff HEAD`); ignore `research/reviews/`.

1. **Strategy text while a new result computes** (`WeaponCard.svelte`). The card works out the start the engine gets for it (`start`: on the first weapon card at 1 Fate Point, `{ fatePoint: true, charted }`; otherwise `{ false, 'primary' }`, as `toPlanInput` and `normalize.ts` give a later banner), and shows a strategy only if its `start` matches. A changed Fate Point or chart hides the old one at once, until the result for the new start arrives. Any other change (the targets, say) leaves the strategy shown but faded (`opacity-70` while `store.computing`), as the results panel does; `computing` covers the 120 ms debounce too, since `client.busy` counts the timer. The two-weapon e2e test now reads the strategy right after setting 0 Fate Points, inside the debounce, and expects none.

2. **A share link opened before the autosave** (`start()` in `plan.svelte.ts`): the hash handler now flushes the pending autosave before `load()`, so the saved copy a link is opened over, backed up and taking its 5★s from, is the plan as it is. That covers 5★s just forgotten and any other edit in the last 250 ms. New e2e test: forget the helper's 5★s, open a share link at once, and both the shared plan's helper and the restored plan have none, with the counter Unknown. The two forget tests share helpers now (`linkAt120`, `helperWithOneFiveStar`).

Both new checks fail on the previous round's code (the strategy count was 1; the shared plan's helper had 1 entry) and pass now. Lint, `svelte-check`, 276 unit tests and 73 Playwright tests pass, the full suite twice.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
