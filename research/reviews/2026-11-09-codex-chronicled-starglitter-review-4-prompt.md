I've addressed your round-3 findings. Re-review the uncommitted changes against HEAD 3f75712 (`git diff HEAD`, plus the untracked files); ignore `research/reviews/`.

The model itself is unchanged from round 3. Both findings are about cases the curves deliberately leave out, so the changes are to measuring and stating them.

1. **Two character cards on one wish** (critical). As you suggested, I took the documented route rather than modeling wish membership. Cards have no wish identity, only the counts typed from the wish's details, and the app is meant to stay a best-effort approximation without new inputs for rare cases. But the size is now measured in the repo and stated, not called "a little":
   - **Simulator option:** `simulate(…, { sharedWish: true })` in `src/lib/sim/reference.ts` puts the plan's other Chronicled character targets on every card's wish, with the copies they have then (target + 1 once done, current + 1 before), in place of non-target characters.
   - **Validation block:** "Known limit: two character cards on one wish" in `reference.validate.ts` reports the gap and asserts only that no simulated run falls outside the support, which is meant to hold in that world. At scale 1 (500,000 runs each), against the curve:

     | Case | Gap | Where |
     | --- | --- | --- |
     | Navia then Clorinde (5/4), t = 1 | 2.726 pp high | your 138-fate point |
     | same, t = ¾ | 2.718 pp high | |
     | same, t = ½ | 0.496 pp low | the owned first character pays 10, not 0 |
     | C6 then C0, t = 1 | 2.711 pp | |

     No run falls outside "Possible from" and "Guaranteed from" in any of them.
   - **Wording:** PLAN.md §1.7 ("Fresh pools", now marked **Known limit**) and the methodology page's "What is approximated" give these figures. The accuracy claim under "Checked against a simulation" now says two character cards on one wish are the exception, where the curves can be off by up to 2.7 points; the 0.2-point budget holds for cards on different wishes.

2. **Weapon objective, then a character objective featuring the same trio** (warning). Also kept as a documented convention, since the plan doesn't say whether the character objective is on the same phase:
   - **Convention:** each character objective's trio starts from the slider alone. Leaving out earlier copies only lowers refunds, so it's conservative.
   - **Simulator option:** `sameTrio: true` keeps the weapon banner's trio, copies included, for a character objective that follows a weapon objective.
   - **Validation block:** "Known limit: a weapon objective, then the same trio featured" (R5 then C6 at t = 0, 1,000,000 runs) measures the model **0.215 pp low** (66.720% against 66.934% at C2, 694 fates). No run falls outside the support.
   - **Wording:** PLAN.md §2.6 (trio bullet) and the methodology page state the convention and this figure.

Lint, `svelte-check`, 214 unit tests and 56 Playwright tests pass. The full scale-10 release run and the methodology table refresh come once the review settles.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
