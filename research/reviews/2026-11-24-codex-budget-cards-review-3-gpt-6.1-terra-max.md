**SUGGESTION — Apply the new limit to the direct-budget stepper.** [BudgetCard.svelte:133](/home/seekr/projects/web+javascript/genshin-gacha-calc/src/lib/components/inputs/BudgetCard.svelte:133) passes a minimum but no maximum to `NumberField`. At 1,000,000,000 pulls, the **+** button remains enabled; clicking it sets 1,000,000,001, produces a validation error, and hides the results. Passing `MAX_BUDGET_AMOUNT` as `max` would disable the button at the limit. This is nonblocking: validation prevents incorrect odds.

All **289 unit tests** passed. I also checked 25 mixed-banner plans for nonzero gains outside the new support spans and found none. I inspected the Playwright tests without running them.

VERDICT: APPROVED