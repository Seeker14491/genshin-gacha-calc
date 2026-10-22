Review commit 54b92dd on branch `review-fixes` (`git show 54b92dd`). It fixes the three findings of your previous review of commit 1e4c372, listed in `research/reviews/2026-10-21-codex-fix-review-1-gpt-6.1-sol-xhigh.md`. Commit 1e4c372 fixed the nine findings in `research/reviews/2026-10-21-codex-code-review-gpt-6.1-sol-xhigh.md`. The "Review fixes (2026-10-21)" notes at the end of PLAN.md §7 describe both rounds.

`PLAN.md` is the specification. The engine is meant to be exact: no Monte Carlo in the app, and no truncation or approximation beyond what PLAN.md allows (§2.6 lists the documented Starglitter approximations, and §2.8 the exactness rules). The person this is for is an expert in Genshin Impact's gacha mechanics and expects rigorous probability handling.

About the first finding (the drop-count cut in `src/lib/engine/model/starglitter.ts`): no tail cut can keep entries just above it exact. A cut entry would have fed later entries, and the stream before the review also lost up to 20% of entries at 2 × 10⁻²⁴ of the largest. So the fix makes the cut's absolute bound hold by construction for the drop counts, and §2.8 now states the rule as that absolute bound. The tests check the bound against the oracle and against an exact walk at t = 1 over 1,500 pulls. Judge the fix against the restated §2.8 rule. If you think that rule is wrong for this engine, say so as a finding, with the scenario where it matters.

Check:
1. Whether each fix is correct and complete, including variants of its scenario. For the floor: other places that combine floors, or format them assuming a power of ten. For the hidden series: other reactive reads after a mutation.
2. Whether 54b92dd introduces new bugs, and whether the §2.8 and TAIL comment claims are backed by the code and tests.
3. Anything in 1e4c372 that your previous review missed, if you find it.

Two pieces are still pending and are not findings: the scale-10 validation numbers (`STARGLITTER_VALIDATION` in `src/lib/engine/methodology.ts`, and PLAN.md's notes), and the performance figures in PLAN.md §2.9.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. Do not modify any files. You may run the existing tests (`npx vitest run`) if the sandbox allows it.
