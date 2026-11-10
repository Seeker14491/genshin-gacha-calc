## Findings

1. **CRITICAL — The stated 2.7-point maximum is false for supported pool sizes.**  
   **`src/routes/methodology/+page.svelte:758`; `src/lib/sim/reference.validate.ts:275–285`**

   For two initially unowned Chronicled character targets, each going to C0 on the same hypothetical **2-character / 4-character wish**, set the slider to 100%, all pity to zero, and leftover Starglitter to zero. This is within the accepted input range. At **138 fates**, the first card’s curve is **93.76%**; the current `sharedWish` simulator gives **82.70%** over 250,000 runs with seed 7—about **11.06 percentage points** lower, not at most 2.7.

   This comparison concerns the **first** objective, so it is unaffected by the cross-objective simulator omissions in finding 4. The documented 2.7-point figure is a result for the tested 5-character wish, not an upper bound for supported wishes. The slider help also still states an unconditional 0.2-point accuracy claim at `src/lib/components/inputs/StarglitterControl.svelte:109–110`.

2. **CRITICAL — Two Character Event objectives can share a trio, producing another large, undisclosed exception.**  
   **`src/lib/sim/reference.ts:233–234`; `src/routes/methodology/+page.svelte:713–716, 755–758`**

   The new `sameTrio` check preserves the trio only after a **weapon** objective. But concurrent Character Event Wishes can feature the same trio: for example, the 7.2 Mitya and Furina wishes both feature Valeriy, Charlotte, and Rosaria. ([hoyolab.com](https://www.hoyolab.com/article/47284168?reply=1))

   With two initially unowned Character Event targets each taken to C6, slider 0%, default pools, zero pity, and Radiance counter 0, the second C6 curve at **1,140 fates** is **47.29%**. In a 150,000-run seeded simulation changed only to retain the trio between those two character objectives, it is **51.65%**—about **4.36 points** higher. Thus the fresh-trio convention needs to be included in the accuracy exceptions; the documented weapon-then-character example does not cover this common ordering.

3. **WARNING — The 0.2-point claim also misses a target in the standard pool, even across different wishes.**  
   **`src/lib/engine/plan/cost.ts:317–325`; `PLAN.md:476–483`**

   Consider Hu Tao C0 on a Character Event Wish, followed by unowned Keqing C0 on a separate Chronicled Wish, with default Event pools and slider 100%. Keqing is one of the standard 5★ characters, and she has appeared on a Chronicled Wish. ([sdk.hoyoverse.com](https://sdk.hoyoverse.com/hk4e/announcement/index.html?announcement_version=2.48&auth_appid=announcement&bundle_id=hk4e_global&country=US&game=hk4e&game_biz=hk4e_global&lang=en&platform=cx&region=os_usa&sdk_presentation_style=fullscreen&sdk_screen_transparent=true))

   The curve treats all eight standard characters as maxed, although the specified later target Keqing is unowned. At **136 fates**, the first objective’s curve is **95.10%**; a 300,000-run simulation with Keqing unowned and the other seven standard characters maxed gives **93.66%**, about **1.44 points** lower. This contradicts the statement that the 0.2-point budget holds for cards on different wishes. It does not depend on how the later Keqing objective counts a copy obtained early.

4. **WARNING — `sharedWish` does not simulate shared ownership across the wish.**  
   **`src/lib/sim/reference.ts:197–208, 215–228`; `src/lib/sim/reference.validate.ts:271–287`**

   The option places the other targets in each miss pool, but reconstructs their ownership from the card’s initial or target level and **always resets `list4`**. For example, if A’s miss gives unowned B, B’s first designated copy later should refund **10** Starglitter; the simulator prices it as B’s first copy and refunds **0**. Likewise, a 4★ obtained on A’s card is treated as unowned again on B’s card.

   This materially affects the new measurement. For two unowned C6 objectives on the same **5/4** wish at slider 0%, the existing simulator gives **46.45%** for the second C6 at **1,181 fates**. Retaining only the 4★ list between cards raises that estimate to **51.20%** in paired 120,000-run simulations. That partial change still does not correct the 5★ ownership issue. Consequently, the new block measures a synthetic fresh-pool world, not the full same-wish case described by its label; its support check and gap report should not be presented as validation of that full case.

**Checks:** `npx vitest run --configLoader runner --no-cache` passed all 214 tests. I used targeted seeded simulations for the examples above; I did not run the full simulator suite or Playwright.

VERDICT: REVISE