I've fixed the code based on your feedback. Re-review the uncommitted changes against HEAD 3f75712 (`git diff HEAD`, plus the untracked files); ignore `research/reviews/`.

The common thread of findings 1–3 is which 5★ pools the plan's own targets can be in. I made that one explicit model for the support (`src/lib/engine/plan/support-sg.ts`, header comment; PLAN.md §1.7 and §2.7; the methodology page). Any other character target (Event or Chronicled character path) may be a member of the standard 5★s or of a Chronicled Wish's other characters. The plan doesn't say which: a card has no wish identity, only its pool sizes. The slider's share covers each pool's non-target members, as its label says ("other characters already at C6"). Both bounds hold for every such membership. The curves keep the targets out of the pools, which is now documented as a way they can run a little high.

What changed, by finding:

1. **Worst case with an unowned target in the pool** (`worstMaxed`, `worstLoss`). The worst case puts every other character target in each 5★ pool, unowned, in place of a non-target member, so a pool of `size` has `round(t · (size − (targets − 1)))` maxed members, and new members still come first. The count is the same for every objective with losses or misses (all character targets but its own), so the plan-wide loss count stays consistent. A target in the pool can pay 0 only while unowned. The world's zeros are at most `size − round(t · (size − m))` for m targets in the pool, and m ≤ targets − 1 among the eligible ones; a later target's own copies paying more only raises refunds. Your Navia → Clorinde case is a test ("lets a loss or miss give an unowned target in the worst case"): Navia is now Guaranteed from exactly 174 fates. The oracle (`testing/sgsupport.ts`) now runs its worst case in the same relaxed world (`search(spec, targets − 1)`), with its best case in the target-free one, so the 2-fate tolerance still checks the walk itself.

2. **Event targets in the standard pool** (`ownedTarget`). Every other target is now eligible for losses and misses alike; the claim that an Event-featured character is never standard is gone everywhere. Your Keqing → Hu Tao → Venti case replaces the old assertion in "lets a miss be another objective's target": possibleFrom is [1, 2, 2].

   Following the same model, the best case now also credits a later target. A loss or miss may give that target copies before its own objective, after which the objective's own copies pay as duplicates (+10 on a C0 copy, 25 once past C6). `PathState.low` counts the losses and misses drawn from a pool with no maxed member, and the next objective's target starts with `Inner.c = min(low, 7)` extra copies (`copyRefund(level, c)`). Where the pool has a maxed member, its 25 at once is never worse: per hit, 25 now against at most 10 now plus delayed bonuses that total no more. So only those count, which keeps the oracle-exact cases unchanged. The walk's pruning compares `low` too. The worst walk never credits (`advance(…, false)`).

3. **Two cards on one custom 2-character wish.** Under the model above this one stands, documented rather than changed. The input does not distinguish "A's wish is {A, B}" from "A's wish is {A, X} and B's another 2-character wish", and in the second world X can be a maxed non-target, so B Possible from 1 is right. The curve is the target-free world's; PLAN.md §1.7 ("Fresh pools") and the methodology page now say that two character cards on one wish at a high t run a little high, and that Impossible and Guaranteed allow for it. Your Navia → Clorinde worst case (finding 1) is the part that was wrong, and it is fixed. Giving cards a wish identity would settle the curve too; that is a feature for later.

4. **Featured trio on the weapon banner.**
   - **Simulator** (`src/lib/sim/reference.ts`): `trio` is now a view of the pool's last three slots, `pool.subarray(offBanner4)`. It is refreshed at each character objective and at the plan's start with `round(3t)` maxed, so trio drops on either banner share copies.
   - **Model** (`FourStarRefunds.otherValues`): on the weapon banner the pool splits into the off-banner `pool − 3`, maxed at `round((pool − 3)t)` with the shared λ, and the current trio, maxed at `round(3t)` with `λ + trioDropsBefore / 3`. `SgContext.trioDrops` is the latest character objective's expected featured 4★ drops (pulls × the featured rate); the refund table key includes it, quantized like `poolDrops`.
   - **Oracles and checks:** the 4★ oracle and `fourstar.validate.ts` use the same `round(46t) + round(3t)` maxed split, and a unit test checks the trio's effect (+0.77 Starglitter over 100 weapon-banner pulls after 30 trio drops at t = 0).
   - **Worst case:** a weapon objective may meet a new trio after each character objective, so the new-character capacity is `unmaxedOff + unmaxedTrio · (trios + 1)`. The support oracle's `extra` is now the current trio's unowned members, reset at each character objective.
   - **Validation** against the linked simulator at scale 1 (1–1.5 M runs each), max |Δ| per scenario:

     | Scenario | max \|Δ\| |
     | --- | --- |
     | C6 + R5, t = 0 | 0.091 pp (σ 0.045) |
     | C6 + R5, 40 4★ characters | 0.090 pp |
     | C2 + R1, 20 and 99 | 0.112 pp |
     | C1, R1, C0 | 0.084 pp |
     | C1, Chronicled C0, R1 | 0.097 pp |

     There are no runs outside the support. The full scale-10 release run and the methodology table refresh follow once the model is final.

`MODEL_VERSION` is now `'2026.11.10'`. Lint, `svelte-check`, 214 unit tests and 56 Playwright tests pass.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
