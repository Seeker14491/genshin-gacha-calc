I've fixed the code based on your feedback. Re-review the uncommitted changes against HEAD 3f75712 (`git diff HEAD`, plus the untracked files, including the new `src/lib/engine/lru.ts`); ignore `research/reviews/`.

What changed, by finding:

1. **Best case and owned targets** (`src/lib/engine/plan/support-sg.ts`, `targetCopies`, `ownedTarget`, `bestLoss`). A loss or miss in objective i may now also land on another objective's target character, with the copies it has then: its target level + 1 once that objective is done, its starting level + 1 before. A Chronicled miss may be any other character target (Event or Chronicled character path); an Event lost 50/50 only a Chronicled character-path target (a wish can hold standard 5★s, but an Event-featured character is never standard). The walk prices the drop at `char5[copyTier(pulled + ownedTarget[i])]`, merging the plan's earlier losses and misses onto that character too, which is optimistic but sound. Your scenario is a test in `support-sg.test.ts` ("lets a miss be another objective's target"): the three cards give possibleFrom [1, 2, 2]. The oracle keeps fresh pools; none of its cases has an eligible target below a maxed group, so the exact comparisons are unchanged. PLAN.md §1.7, §2.7 and the methodology page say "Possible from" is exact only when no such target exists.

2. **Weapon banner pool** (`params.ts`: `EventPools.weapon4`, `eventPool4`). The weapon banner's non-featured 4★ characters now come from all `characters4` (49 by default), the character banner's from `characters4 − 3`. Used in `cost.ts`, the slider readout, `fourStarFacts`, the 4★ oracle and validator, and the simulator, whose pool array now has the weapon-only characters after the off-banner ones, each part with the model's maxed share (`round(49t) − round(46t)` of the last three). Ownership stays shared (expected drops so far over the banner's pool size). In the worst case (`minRefund4`), the new-character capacity both banners share is the weapon pool's, `weapon4 − round(weapon4 · t)`, the larger, so it can't run out early; the support oracle gained `extra`, the weapon-only unowned characters. During a new 4★'s debut phase the weapon banner really holds one fewer; documented, not modeled.

3. **Invalid slider value**: `ChronicledCard.svelte`'s preview returns null unless 0 ≤ t ≤ 1, and `FourStarRefunds` throws on t outside [0, 1] (tested).

4. **Share links**: `decodeShare` keeps the reader's Starglitter slider and pools, turned off, when the link has Starglitter mode off, as it already kept the reader's currency amounts in pulls mode. Nothing the reader set is lost then, so `samePlan` needing no backup is right. Tested in `share.test.ts`.

5. **Back to the defaults**: the pool fields' setter in `StarglitterControl.svelte` sets `sg.pool = null` when both values equal the defaults. The Playwright test now types 9 then 8 and checks that the badge goes and the chance returns.

6. **Caches**: `Lru` moved to `src/lib/engine/lru.ts` (from `compose.ts`) with `getOr`; the Chronicled list cache keeps 4 entries, the refund tables 8 (as before), and the five-star pools, unbounded before, 8.

Lint, `svelte-check`, 212 unit tests and 56 Playwright tests pass.

Please re-review. If the code is now solid and ready to ship, end with: VERDICT: APPROVED
If more changes are needed, end with: VERDICT: REVISE
