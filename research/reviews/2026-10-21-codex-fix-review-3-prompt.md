Review commit b346977 on branch `review-fixes` (`git show b346977`). It fixes the finding of your previous review of commit 54b92dd, in `research/reviews/2026-10-21-codex-fix-review-2-gpt-6.1-sol-xhigh.md`: the 4★ tail cut had no cumulative bound away from t = 1. The earlier rounds are 1e4c372 (the nine findings in `research/reviews/2026-10-21-codex-code-review-gpt-6.1-sol-xhigh.md`) and 54b92dd (the three in `research/reviews/2026-10-21-codex-fix-review-1-gpt-6.1-sol-xhigh.md`). The "Review fixes (2026-10-21)" notes at the end of PLAN.md §7 describe all three rounds.

`PLAN.md` is the specification. The engine is meant to be exact: no Monte Carlo in the app, and no truncation or approximation beyond what PLAN.md allows (§2.6 lists the documented Starglitter approximations, and §2.8 the exactness rules). The person this is for is an expert in Genshin Impact's gacha mechanics and expects rigorous probability handling.

b346977 makes both cuts in `src/lib/engine/model/starglitter.ts` absolute mass budgets. The drop counts lose at most TAIL = 10⁻³⁰ per pull, and the refund states at most TAIL per 4★. The claim, in the TAIL comment and §2.8, is that every later step keeps or loses mass, so after L pulls no entry of Q_L is low by more than 2L · TAIL and none is high. The commit also records the scale-10 validation (`STARGLITTER_VALIDATION` in `src/lib/engine/methodology.ts`, and PLAN.md's notes) and new timings in §2.9.

Check:
1. Whether the bound argument is sound for this code, including how the cuts in `drops()` reach Q_L through the mixture over counts, and whether `trimMass` keeps within its budget at both ends. Check whether the tests in `src/lib/engine/model/starglitter.test.ts` verify the claim, including that "uncut" (`tail: 0`) really cuts only exact zeros.
2. Whether b346977 introduces new bugs. Also check whether the docs (§2.6, §2.8, §2.9, the review-fix notes, the methodology page) say anything the code doesn't back up.
3. Anything in 1e4c372 or 54b92dd that your previous reviews missed, if you find it.

The validation and timing numbers come from runs you can't repeat in the sandbox. Check them for consistency with the code and each other, not by rerunning.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. Do not modify any files. You may run the existing tests (`npx vitest run`) if the sandbox allows it.
