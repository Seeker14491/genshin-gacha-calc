Review the uncommitted changes on `master` against HEAD (b38e7c0): `git diff HEAD`. Ignore `research/reviews/`. They fix the findings of four earlier reviews: your review of b38e7c0 (`research/reviews/2026-10-22-codex-helper-review-gpt-6.1-sol-xhigh.md`) and of three rounds of fixes (`2026-10-22-codex-helper-fix-review-1-…`, `-2-…` and `-3-gpt-6.1-sol-xhigh.md`). The "Review" through "Fourth review" notes at the end of PLAN.md §7 describe the rounds, and §1.2 is the updated specification.

`PLAN.md` is the specification. The engine is meant to be exact, and the person this is for is an expert in Genshin Impact's gacha mechanics who expects rigorous probability handling: no displayed number may be wrong or mislabeled, and 0% or 100% appear only for exact results (§3).

The fourth round's fix is in `src/lib/components/inputs/RadianceSetting.svelte`. The counter-2 number field is no longer bound to the stored setting. An effect writes the stored value (in 0.01% steps) into it whenever the field doesn't have focus, and `commit` writes it on `change` and `blur`, so a value the steps leave unchanged (99.9999 typed over 100%) still shows as stored once the field is left. While the field has focus it keeps the digits being typed, which had been rewritten on each keystroke ("9" became "9.00"). The slider still shows the stored value.

Check:
1. Whether the fix is complete and correct: the effect's dependencies (it must keep tracking the setting while the field has focus), the order of `blur`, `change` and a click on "Reset to default" or a preset button, Enter, invalid or empty input, a plan restored or a share link opened while the field has focus, and the browser's own stepping (arrow keys, the spinner).
2. Whether it introduces new bugs, or breaks a fix from an earlier round.
3. Whether the new test (`planner.e2e.ts`, "the counter-2 field takes typed digits…") verifies what it claims, and whether PLAN.md and the comments say anything the code doesn't back up.
4. Anything in b38e7c0 or the earlier rounds that your previous reviews missed, if you find it.

Report only real issues you have checked against the code. For each, give the file and line, the severity, and a concrete scenario (inputs or state, then the wrong result). Leave out pure style nits. If you find none, say so. Do not modify any files. You may run the unit tests (`npx vitest run`) if the sandbox allows it. The Playwright tests need a build and a browser, so read them rather than run them.
