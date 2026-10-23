1. **P2 — Rounding can leave the number field showing a different setting from the engine.** [RadianceSetting.svelte:21](/home/seekr/projects/web+javascript/genshin-gacha-calc/src/lib/components/inputs/RadianceSetting.svelte:21)

   Set the custom chance to **100%**, then paste **99.9999** over the number field. `counter2Setting` rounds this to the already-stored `1`, so the field retains **99.9999%**, while the slider, results chip and engine use **100%**. With pity 89, counter 2, guarantee off and C0 targeted within one pull, the engine reports exact **100%** despite the field showing otherwise. Likewise, starting at 50% and pasting 50.0001 leaves that displayed while counter-2 Radiance is impossible.

   The handler must synchronize the field even when rounding leaves storage unchanged. I checked the compiled component and Svelte’s cached value setter. The new schema test checks storage only, so it does not establish PLAN.md’s claim that every view shows the value used.

Vitest could not start because Vite attempted a temporary-file write on the read-only filesystem. Playwright tests were read only. No files were modified.