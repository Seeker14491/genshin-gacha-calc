The repository contains reproducible probability, input-handling, and worker/UI-state defects. Vitest execution was blocked by the read-only sandbox; targeted in-memory probes and an independent ownership walk verified the reported scenarios.

Full review comments:

- [P1] Include current constellation in Starglitter cache keys — src/lib/engine/plan/compute.ts:90-93
  With Starglitter enabled, compute two unowned C0 objectives using character pity 0, guarantee on, counter 1 and t=0, then change the first objective to C0→C1. Both specifications produce `char:1`, so the worker reuses offsets that omit the first objective's 10-Starglitter refund. At 100 fates, the second objective incorrectly remains at 16.6146% instead of the fresh computation's 17.5975%. Include refund-relevant constellation state in the Starglitter cache prefix, including preceding objectives.

- [P2] Track featured ownership jointly with accumulated refunds — src/lib/engine/model/starglitter.ts:400-405
  The C6 probability comes from marginal featured-drop counts, but the same probability is applied to every ownership/refund state, discarding their correlation. For a character banner at t=0 after 150 pulls, this gives P(4★ Starglitter ≤30)=42.6193%; an independent joint-ownership walk gives 45.6792%, keeping the off-banner approximation identical. The means agree, so the existing mean-only validation misses this distribution error. Track the trio's capped copy counts jointly with refunds to satisfy the exact-trio requirement in [PLAN.md:553–554](PLAN.md#L553-L554).

- [P2] Preserve the precision floor in derived probabilities — src/lib/state/results.ts:79-83
  `flip()` and `stopAt()` discard the source probability's `floor`. For an unowned→C6 plan with pity 0, counter 1, no guarantee and t=0, at 172 fates the outcome list displays “No milestone yet: 5.2 × 10⁻¹² %” in full precision, despite that value being below the model's 10⁻¹² probability resolution. Propagate an appropriate floor through complements and differences, and through the PMF tooltip construction, instead of presenting unresolved values as precise probabilities; see [PLAN.md:616–618](PLAN.md#L616-L618).

- [P2] Bound milestone allocation before rendering untrusted plans — src/lib/state/schema.ts:264-265
  A share payload containing a character objective with `current: -1` and `target: 4294967296` survives sanitization, but rendering its chips throws `RangeError: Invalid array length` here. Smaller oversized values can exhaust memory instead. Engine validation does not protect this allocation because cards render even when inputs are invalid, and `PlanStore.load()` saves the poisonous shared plan before rendering. Reject invalid ranges or skip chip generation before allocating.

- [P2] Handle explicit strategies with no matching candidate — src/lib/engine/plan/strategy.ts:364-364
  A two-weapon share-link objective with zero Fate Points and `fatePoint: {switchAt: 30, hold: 'primary', to: 'primary'}` passes validation, but zero-Fate-Point timed candidates only switch to the other chart. Consequently `pick()` returns -1 and `resolveWeaponStrategy()` throws when reading `candidates[selected].hold`, leaving the accepted plan uncomputable. Normalize this redundant switch to holding the chart, or report a validation issue rather than allowing an unmatched selection.

- [P2] Invalidate in-flight responses when newer input is queued — src/lib/worker/client.ts:34-38
  If computation A finishes during the 120 ms debounce after edit B, A still matches `gen` because generations advance only in `send()`. Its response is accepted and `PlanStore` sets `computing=false`; dispatching B later does not restore that flag. The UI therefore presents A's odds as current throughout B's computation, contrary to the latest-response-only contract in [PLAN.md:639–640](PLAN.md#L639-L640). Advance the generation when queuing input, not only when dispatching it.

- [P2] Keep the recommendation reset available for explicit choices — src/lib/components/inputs/WeaponCard.svelte:148-153
  Choose “Now” for A×1+B×1 with a Fate Point toward A, then raise A's target to two copies at a 200-pull budget. The explicit choice survives, but `showControl` becomes false, hiding “Use recommendation” and claiming the selected strategy is best at every budget. In this state it succeeds with 48.98%, versus 61.30% for keeping the Fate Point. Keep the reset/control available for an explicit override even when another option dominates, preserving the reset promised by [PLAN.md:455–457](PLAN.md#L455-L457).

- [P2] Freeze the chart scale while dragging the budget — src/lib/components/charts/MilestoneCurves.svelte:56-57
  `budget` includes the live preview, so dragging changes the x-domain used to interpret that same pointer. For a C0 plan with a committed budget of 200, the domain ends at 250; moving to 96% of the plot previews 240, which expands the domain to 300. Releasing at the unchanged pointer position then commits 288 instead of 240. Freeze the domain for the drag, or derive it from the committed budget separately from the preview.

- [P2] Restore a visible curve when milestones are removed — src/lib/components/charts/MilestoneCurves.svelte:239-240
  For an unowned→C1 character plan, hide the C0 curve and then lower the target to C0. The retained hidden set still contains the sole remaining milestone, so the chart becomes blank; this condition also removes the legend, leaving no way to show that curve again without changing the plan. Reconcile visibility whenever the series changes and ensure at least one current series remains visible, as required by [PLAN.md:1032](PLAN.md#L1032).
