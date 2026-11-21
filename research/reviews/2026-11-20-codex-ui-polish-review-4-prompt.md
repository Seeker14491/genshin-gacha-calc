Fixed both. Re-review the uncommitted changes against HEAD 23c6446 (`git diff HEAD`); ignore `research/reviews/`.

1. **Storage that refuses writes, and the plan set aside** (`plan.svelte.ts`, `storage.ts`). Rather than patch the failure path, the backup no longer goes through storage:
   - A link opened on the page (`hashchange`) now opens over the plan on the page, `load($state.snapshot(this.plan))`, not the saved copy, so pending or refused writes don't matter. The flush before it from the last round is gone. At start-up, `load()` still reads the saved plan.
   - The plan a link replaces is kept in memory (`setAside`) for "Restore my plan", not under `BACKUP_KEY`. The notice that restores it only ever showed during the visit that opened the link (`sharedOverSaved` isn't persisted), so a stored copy could only be read in that same visit anyway; now Restore works whatever storage does, and nothing is left in storage to forget. `forgetHistory` forgets in `setAside`. `BACKUP_KEY` and the now unused `removePlan` are removed. No saved plans exist to migrate.
   - New e2e test: a saved plan with a helper 5★, then `Storage.prototype.setItem` throws; forget, wait past the autosave, open a share link: the shared plan's helper is empty, and Restore my plan brings the plan back with the counter Unknown and no 5★s. It fails on the last round's code (1 entry).

2. **Deterministic timing tests**: both now hold the page's timers with `page.clock.install()`, resumed after.
   - Two-weapon test: with the timers held, no request can go, so the strategy check (`toHaveCount(0)`, now retrying) can't be beaten by the new result, and fails on code without the start check.
   - "5★s forgotten just before a share link opens": the autosave can't run before the link opens, so the test fails on the code from before the flush (round 1) rather than passing by timing.

Lint, `svelte-check`, 276 unit tests and 74 Playwright tests pass, the full suite twice.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
