Fixed both. Re-review the uncommitted changes against HEAD 23c6446 (`git diff HEAD`); ignore `research/reviews/`. This is the last round.

1. **Back from another page** (`start()` in `plan.svelte.ts`): the store outlives the planner, so on a remount (`this.ready` already true) `start()` now loads over the plan it has, `load($state.snapshot(this.plan))`, instead of the saved copy; only the first start reads storage. That keeps the plan whatever storage did, with or without a share link, and keeps it in step with `sharedOverSaved` and `setAside`. The same `load` still handles a link in the hash on either path. New e2e test, your scenario: saved at 100 pulls (polled in storage), writes then throw, edit to 150, open a link at 120, go to the methodology and back by its link: 120; Restore my plan: 150; to the methodology and back by the browser's Back: still 150. It fails on the last round's code.

2. **Paused clocks**: a `holdTimers(page)` helper installs the clock and pauses it (`pauseAt` a second on, so only timers already set may fire), and both timing tests use it before their window, resuming after. With it the strategy check fails on code without the start check, and the forgetting test fails on the round 1 code in each of three repeats.

Lint, `svelte-check`, 276 unit tests and 75 Playwright tests pass, the full suite twice.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
