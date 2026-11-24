I've fixed the code based on your feedback. Re-review the uncommitted changes against HEAD 7f54171 (`git diff HEAD`); ignore `research/reviews/`.

What changed, by finding:

1. **"> 0%" on impossible 4★ pulls** (`copyPulls`): you're right, the last-pull rule covered only the plan's end, and a floating-point 0 can't stand in for an exact one: the chance the plan is still running underflows near the end of a long plan. The 4★ task (`fourStarCopies` in `src/lib/engine/plan/fourstar.ts`) now runs the exact support analysis (`initialSpans` / `supportStep`, §2.7) over the objectives: each objective can hold a 4★ from the first pull it can start on (the fewest pulls before it, + 1) to the one before the last it can end on (its 5★). `itemResult` keeps the spans of the objectives where the item's shares aren't 0, merged when they meet, as `FourStarResult.copyPulls`. `copyMilestones` passes them to each copy milestone (`MilestoneResult.copyPulls`), and `pmfProbAt` (`src/lib/state/results.ts`) says exactly 0 outside them. Your pity-88 plan now reads 0% from pull 2; a 4★ counted only on the first of two C0s reads 0% from 180 to 360. The spans are a superset, so inside one a chance can still be exactly 0 and read "> 0%" (an objective's first pull at hard pity, an off-banner item's first 4★ under a 4★ guarantee); PLAN.md §2.11 says so. Unit test in `results.test.ts`: those two plans and a gap (counted on the first and third objectives: pull 2 is 0%, pull 3 isn't), and for each, every `gain` outside the spans is exactly 0. The existing last-pull test checks the spans are the plan's pulls but its last when the item is counted on every objective.

2. **A certain 5★ pull read "< 100%"**: `pmfProbAt` gives exactly 1 on an uncapped milestone's only possible pull (`possibleFrom === guaranteedFrom`). Unit test: guaranteed at pity 89.

3. **An empty currency card is a budget of 0**: not changed. Empty currency fields have always counted as 0 (the field's placeholder is 0, "Clear all amounts" says so, and the "budget from currency" test, which predates these commits, expects 0 pulls after clearing). The commit message and PLAN.md meant empty "Total pulls" fields; §1.6 now says that.

4. **The 4★ tab at no budget** (`AtBudget.svelte`): in pull mode with no budget the copies tab now shows "Turn on a budget / Enter a budget to see the odds." like the 5★ tab, not plan-end values under "At your budget". Starglitter mode still reads them at the plan's end, as before.

5. **Exploring and budget changes** (`budgetKey` in `src/lib/state/plan.svelte.ts`): the key now has, in Starglitter mode, the Starglitter left over that joins the refunds, and only the counted cards' modes, so removing or editing a card that isn't counted leaves the explored count alone.

6. **Budget tabs** (`BudgetCard.svelte`): the ARIA tabs pattern, as on the results tabs: arrow keys, Home and End; only the selected tab is in the tab order; the tabpanel is labelled by the selected tab.

7. **Focus after removing a card** (`BudgetPanel.svelte`): it goes to the remove button that takes the removed card's place, or the one before it; with one card left, which has none, to "+ Budget".

8. **The phone bar with an invalid budget** (`BudgetBar.svelte`, `store.budgetInvalid`): "Fix the budget" when a counted card holds an invalid amount.

9. **Totals past 2⁵³**: not changed. No odds change past the plan's last guarantee (at most about 13,000 pulls with 8 objectives), so the only effect is the total's text off by one above 9 × 10¹⁵.

New Playwright tests in `planner.e2e.ts` for 4–8: the explored count through a removed card that wasn't counted and a new Starglitter remainder; the tab keys and focus after removing; the 4★ tab and the phone bar with every card off, an invalid card, and an empty one. I checked that all three fail on the old code at the expected assertion.

Lint, `svelte-check` and 287 unit tests pass; the budget and explore Playwright tests pass.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
