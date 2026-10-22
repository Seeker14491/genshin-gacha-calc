All 157 unit tests pass using a no-write native-module runner. Targeted reproductions nevertheless confirm two probability-handling defects and a chart-visibility regression.

Full review comments:

- [P2] Preserve the untruncated 4★ drop-count distribution — src/lib/engine/model/starglitter.ts:432-433
  For the character banner at t=1, poolDropsBefore=0 and L=20, this discards the 20-drop term: P(SG=82) becomes 1.4235483629e-21 instead of the oracle’s 1.4235582902e-21. That refund bin is roughly 5,000 times above its permitted 2.8737e-25 cutoff. [PLAN.md:623](PLAN.md#L623) permits trimming refund distributions, not drop-count states whose contributions merge into retained refund bins. Preserve the count probabilities or perform pruning in refund space; the new test’s 1e-12 filter misses this regression.

- [P2] Format summed precision floors conservatively — src/lib/state/results.ts:94-95
  With t=0.75, character pity 40, guarantee on, counter 1, an unowned→C0 objective followed by fresh A×5+B×5 weapons, and 49 fates, the C0 outcome has q=1.4843071e-12 and floor=2e-12. However, `formatProb` assumes a power-of-ten floor and displays “> 99.9999999999%”, asserting q<1e-12 despite the computed value exceeding that bound. Handle the doubled floor in the formatter, or round it conservatively before passing it through, to preserve the precision protection required by [PLAN.md:620–622](PLAN.md#L620-L622).

- [P3] Snapshot retained hidden IDs before clearing their source — src/lib/components/charts/MilestoneCurves.svelte:55-56
