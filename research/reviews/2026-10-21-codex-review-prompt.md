You are reviewing an implementation plan, not code. Do NOT modify any files.

Project: "Genshin Gacha Calc", a SvelteKit + Tailwind web app that computes the probability of reaching each milestone (each character/weapon copy) in an ordered list of Genshin Impact wish objectives, as a function of pulls, for the Character Event and Weapon Event banners. Read `PLAN.md` in the working directory in full. Supporting prototype scripts and their outputs are in `research/` (see `research/README.md`); Paimon.moe API data is cached in `research/paimon_cache/`.

The product owner's requirements (verbatim intent):
- Starting state for the character banner includes current pity, whether the next 5-star is guaranteed, and the Capturing Radiance state; ordered list of objectives (character: name, current cons, target cons; weapon: optionally both featured weapons).
- Interactive visualizations of the odds of reaching each milestone for a given number of pulls.
- Capturing Radiance modeled with the best known model.
- All pulls assume optimal strategy (single pulls, optimal Fate Point usage); weapon objectives support wanting both featured weapons (which changes optimal Fate Point strategy).
- Track when results are truly guaranteed or impossible; tiny-but-nonzero probabilities must never display as "0%", near-certain-but-not-certain must never display as "100%".
- Optional Starglitter feedback (pulls generate Starglitter, which buys more pulls, recursively), with a slider between "account owns nothing" and "account owns everything at max copies".
- 4-star objectives are planned for a later version, not v1.
- Budget entered directly or computed from Intertwined Fates, Primogems, Genesis Crystals and Starglitter, each toggleable.
- Decisions already made by the owner are recorded in PLAN.md §8; do not relitigate them unless you find an actual error in their basis.

Review goals, in priority order:
1. Correctness of the game-mechanics model (§1): pity curves, 50/50 and guarantee, Capturing Radiance counter model and its calibration from Paimon.moe data (including the bias correction and the claimed step change at 5.5), weapon banner / Epitomized Path rules, carry-over rules, Starglitter values and the pigeonhole treatment, 4-star mechanics and the measured 4-star mix. Verify factual claims where you can (you may use web search and run the research scripts; they are read-only analyses).
2. Correctness and soundness of the probability engine (§2): the timing/outcome decomposition, Horner evaluation, sequential composition with carried state, Starglitter cost-domain approach and its stated approximations, the exact support analysis (Impossible/Guaranteed thresholds, including the Starglitter worst case), numerical precision claims (p and q tracked separately, no subtraction, no FFT), the Fate Point policy analysis and the first-move tradeoff option. Look for logical errors, hidden assumptions, edge cases that break the math, and places where the plan's claims don't follow.
3. Whether the plan actually meets each requirement above; gaps, contradictions between sections, and stale text left over from earlier revisions.
4. Engineering risks: performance estimates, complexity hotspots, testing strategy adequacy, extensibility to 4-star objectives.
5. UX issues only if they materially affect correctness or the requirements.

Output format (Markdown):
- A one-paragraph overall assessment.
- Findings, ordered most severe first. For each: severity (Critical / Major / Minor), the PLAN.md section(s), what is wrong or missing, why it matters (concrete failure scenario or counterexample where possible), and a suggested fix. Mark each finding as "verified" (you checked it: computed, ran a script, or found a source) or "suspected".
- A short list of things you checked and found correct (so the owner knows what was covered).
Be specific and concise; skip generic advice.
