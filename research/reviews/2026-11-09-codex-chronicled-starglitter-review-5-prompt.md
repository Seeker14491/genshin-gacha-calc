I've addressed your round-4 findings. Re-review the uncommitted changes against HEAD 3f75712 (`git diff HEAD`, plus the untracked files); ignore `research/reviews/`. This is the last round.

The product owner chose to scope the accuracy claim rather than model phases and wishes now; a per-objective phase/wish input may follow as a separate feature. So the model is unchanged since round 3. This round makes the limit honest: no numeric bound, the claim restricted to plans whose objectives share no characters, and faithful measured examples.

1. **No false bound; the claim is scoped everywhere** (findings 1–3).
   - **Where:** the 0.2-point claim now reads "when the objectives share no characters" in the slider help (`StarglitterControl.svelte`), the results note (`Results.svelte`), the methodology overview and "Checked against a simulation" paragraph, README.md, and PLAN.md (§0 table, §2.6, §6).
   - **Overlap kinds named:** one phase's two banners sharing the featured three, two cards on one wish, a target that is a standard 5★ or on another card's wish. With an overlap the curves "can be off by several points, either way".
   - **New PLAN.md §1.7 bullet:** "Overlapping objectives (known limit)" lists measured examples as examples, not bounds; the methodology page has the same list.
   - **"Not modeled":** the methodology page now includes "which objectives share a phase or a wish".

2. **The simulator's overlap options are faithful** (finding 4; `src/lib/sim/reference.ts`, `SimOptions`).
   - **Copy tracking:** every target's copies are tracked across the plan (`owned`), so a miss or loss that gives a later target makes that target's own copies pay as duplicates. Each objective still counts only its own copies, as the plan does.
   - **`sharedWish`:** all Chronicled cards are on one wish, the first card's. The character cards' targets are members (via `owned`), and the non-target 5★s (`wishRest`) and the 4★ list (`wishList`) persist across cards.
   - **`samePhase`** (replaces `sameTrio`): the featured trio is kept from the plan's start across all Event objectives, character → character included.
   - **`standardTargets`:** the Chronicled character cards' targets are standard 5★s, in place of non-target ones.
   - **Default runs unchanged:** without options, refunds and random draws are identical; I checked three default scenarios bit-for-bit against runs before the refactor.

3. **Measured examples** ("Known limit: overlapping objectives" in `reference.validate.ts`, scale 1). The block asserts only that no run falls outside the support, and none does.

   | Example | t | Curve |
   | --- | --- | --- |
   | Two C0 cards on one 5/4 wish | 1, ¾ | 2.73 / 2.72 pp high |
   | Two C0 cards on one 5/4 wish | ½ | 1.32 pp low |
   | Your 2-character wish | 1 | 11.05 pp high |
   | Two C6 cards on one 5/4 wish | 0 | 7.16 pp low |
   | Your C6 → C6 on one phase, counter 0 | 0 | 4.74 pp low |
   | R5 → C6 on one phase | 0 | 0.27 pp low |
   | Your C0, then a Chronicled C0 that is a standard 5★ | 1 | 1.44 pp high |

Lint, `svelte-check`, 214 unit tests and 56 Playwright tests pass. The scale-10 release run of the regular (non-overlapping) scenarios is in progress on the unchanged model and simulator, and the methodology table will be refreshed from it.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
