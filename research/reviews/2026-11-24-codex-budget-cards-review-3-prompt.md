I've fixed the code based on your feedback. Re-review the uncommitted changes against HEAD 7f54171 (`git diff HEAD`); ignore `research/reviews/`.

What changed, by finding:

1. **New spans with an old curve** (`src/lib/worker/client.ts`): while the counts are pending, the client keeps the previous `copyPulls` together with the previous `dist` and `gain`, which they were counted for. The client test (`client.test.ts`, "sends the expected copies before the counts…") now tags `copyPulls` by input and checks that B's expected copies show with A's counts and A's spans until B's counts come; it fails on the old merge.

2. **Exact zeros inside the spans** (`Prob.mayBeZero`): agreed, and taken as you suggested. A copy's per-pull chance of 0 inside the spans isn't decided by the support analysis, so `pmfProbAt` marks it `mayBeZero` (`src/lib/engine/dist/prob.ts`), and `formatProb` (`src/lib/engine/format.ts`) shows it as the bound "< 10⁻³⁰⁰ %", detail "Below 10⁻³⁰⁰, or impossible", at every precision: true for an exact 0 and for an underflow (a sum of non-negative products that all rounded to 0 is far below 10⁻³⁰²). A chance above 0 there is one, since the DP adds only non-negative terms, and outside the spans it is exactly 0, as before. 5★ milestones don't need it: every pull of their support is a possible completion (the intervals take every length between their bounds), so their "> 0%" stays. Your plan (guaranteed at pity 88, a weapon at pity 76, the 4★ featured then off-banner) is a unit test in `results.test.ts`: pull 2 is inside the spans, its chance is 0, and it reads "< 10⁻³⁰⁰ %". `format.test.ts` checks the bound at precisions 0, 2 and full, and that `mayBeZero` changes nothing above 0. PLAN.md §2.11 and the §3 table say so.

3. **Large amounts** (`MAX_BUDGET_AMOUNT` in `src/lib/state/schema.ts`): every budget field now takes a whole number from 0 to 1,000,000,000, far past any plan's pulls. Over 8 cards and 4 sources the sums stay below 2⁵³, so they and the Starglitter left over are exact. The messages say the range, as the app's other ranged fields do ("Primogems must be a whole number from 0 to 1,000,000,000."). Unit test in `schema.test.ts`: your two Starglitter amounts are now input errors, one past the cap is too, and every card and source at the cap gives a safe-integer total and the right remainder. PLAN.md §4.2 says so.

Lint, `svelte-check` and 289 unit tests pass.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
