Review the fixes on branch `review-fixes` (commit 1e4c372, diff against `master`). An earlier review of the whole codebase made nine findings, listed in `research/reviews/2026-10-21-codex-code-review-gpt-6.1-sol-xhigh.md`. This commit is meant to fix all nine. The "Review fixes (2026-10-21)" notes at the end of PLAN.md §7 describe each fix.

`PLAN.md` is the specification. The engine is meant to be exact: no Monte Carlo in the app, and no truncation or approximation beyond what PLAN.md allows (§2.6 lists the documented Starglitter approximations, and §2.8 the exactness rules). The person this is for is an expert in Genshin Impact's gacha mechanics and expects rigorous probability handling.

For each of the nine findings, check:
1. Whether the fix is correct and complete. Re-run the finding's own scenario where you can, and look for variants it misses. Examples: other inputs that reach the same cache key, other places that drop the floor, other unbounded allocations from shared or saved input, other unmatched strategy choices, other worker races.
2. Whether the fix introduces new bugs or regressions elsewhere. Give the 4★ refund stream in `src/lib/engine/model/starglitter.ts` the most care: it was rewritten, with a new state space over trio copies and a split between when 4★s drop and what drops. Check its claim of exactness against the game's 4★ rules and PLAN.md §1.5. Check its tail trimming against §2.8 (the TAIL exception) and its carry-over of expected pool ownership between objectives.
3. Whether the new tests test what they claim. The oracle in `src/lib/engine/testing/fourstar.ts` must not share a bug with the stream it checks.

Two pieces are still pending and are not findings: the scale-10 validation numbers (`STARGLITTER_VALIDATION` in `src/lib/engine/methodology.ts`, and PLAN.md's notes), and the performance figures in PLAN.md §2.9. Both will be updated after this review.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. Do not modify any files. You may run the existing tests (`npx vitest run`) if the sandbox allows it.
