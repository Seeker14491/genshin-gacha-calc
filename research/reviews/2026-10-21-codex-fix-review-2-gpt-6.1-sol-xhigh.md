All 159 unit tests pass using a no-write native-module runner, and the floor-formatting and hidden-series fixes appear correct. However, a verified unmaxed-weapon scenario violates the restated cumulative tail bound, leaving the first fix incomplete.

Review comment:

- [P2] Enforce the cumulative tail bound for unmaxed weapon pools — src/lib/engine/model/starglitter.ts:435-436
  For `{ banner: 'weapon', t: 0, poolDropsBefore: 0 }` after 1,500 pulls, `P(SG=510)` is `6.124075888208495e-16`, versus an uncut run’s `6.124075889480723e-16`. The error is `1.2722e-25`, exceeding the permitted `5.9612e-26` (10⁻²⁴ of the largest entry). Propagating only discarded mass confirms this is accumulated drop-count loss, not floating-point rounding. Resetting the budget every pull bounds individual cuts but does not enforce the cumulative guarantee in [PLAN.md:625–627](PLAN.md#L625-L627). Budget for cumulative loss and extend the long-run test beyond `t = 1`.
