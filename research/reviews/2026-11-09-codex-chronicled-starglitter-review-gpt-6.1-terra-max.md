## Findings

1. **CRITICAL — “Impossible” can exclude a realizable Chronicled path**  
   `src/lib/engine/plan/support-sg.ts:189–201, 217–225`

   The best-case walk counts prior losses and misses as ownership, but not previously obtained **target characters**. That makes its assumed refund for a later miss too low.

   Reproduction: use three character-path Chronicled cards for **Navia C0, Clorinde C0, and Sigewinne C0**, in that order, on Dewlit Tranquility; set `t = 0`, Chronicled pity to 89, and the budget to **2 fates**. The engine reports Sigewinne’s `possibleFrom` as **3** and `probAt(..., 2)` as exact zero. But this positive-probability path works:

   1. Pull Navia with the first fate.
   2. On Clorinde’s card, miss to the now-owned Navia; the duplicate refunds 10 Starglitter, buying two fates.
   3. Pull guaranteed Clorinde, then win Sigewinne.

   All three characters were on that wish. ([gi.yatta.moe](https://gi.yatta.moe/es/event/21644/event-wish-dewlit-tranquility)) The deliberately fresh pools are acceptable for the documented *curve approximation*, but they cannot justify an exact “Impossible” claim about this possible path. The support oracle and simulator also reset these pools, so they do not catch it.

2. **WARNING — The weapon Event Wish uses the wrong 4★ character pool**  
   `src/lib/engine/model/params.ts:95–99, 116–118`; `src/lib/engine/plan/cost.ts:263–266`

   The code subtracts the Character Event’s featured three and uses that same remainder for **weapon** Event wishes. The weapon wish can also drop those three characters. For example, during 7.1 phase I, Diona, Faruzan, and Chongyun were the featured Character Event trio; the local Paimon cache `research/paimon_cache/400105.json` records approximately 2,000 drops of **each** on the contemporaneous weapon wish and contains 48 four-star characters in total. ([traveler.gg](https://traveler.gg/version-7-1-event-wishes-notice-phase-i/))

   With the valid input `characters4 = 48`, the weapon calculation instead uses 45. At `t = 0.14`, the slider’s weapon payback rounds to **5.2%** with 45, versus **5.3%** when the same calculation uses the observed 48-character pool. The simulator uses the same reduced pool, so agreement with it cannot detect this discrepancy. The methodology’s statement that the Event banners have the same “other” pool is also misleading.

3. **WARNING — An invalid saved slider value reaches an expensive UI calculation before validation can protect it**  
   `src/lib/components/inputs/ChronicledCard.svelte:39–44`; `src/lib/state/schema.ts:418–419, 538–540`

   The sanitizer intentionally preserves finite out-of-range numbers, but the Chronicled card passes `sg.maxedShare` straight into `fourStarRefundShare`. For a shared or saved plan with Starglitter enabled, a Chronicled card with four 4★ characters, and `maxedShare = -1000`, the read-only probe consumed approximately **300 MiB RSS** calculating the preview. More-negative values create proportionally more `ListRefunds` layers and can lock up or exhaust the tab before the `maxed-share` error is useful. The Event slider preview already clamps its value; this preview should likewise reject or safely clamp invalid input before invoking the model.

4. **WARNING — Loading an apparently identical share link can silently erase custom Event pools without a backup**  
   `src/lib/state/share.ts:19–24, 91–93`; `src/lib/state/plan.svelte.ts:147–160`

   Set custom pools, for example `{ standard5: 9, characters4: 55 }`, then turn Starglitter mode off and save. A share link for the otherwise identical plan omits the entire Starglitter setting. On opening it, decoding resets the pool to `null`, while `samePlan(saved, shared)` returns `true` because it also ignores the disabled setting. `load()` therefore overwrites the saved plan **without creating a backup**. Turning Starglitter back on reveals that both custom values are gone.

   Omitting disabled fields from the **engine input** need not require discarding them from persistence or from the backup comparison.

5. **WARNING — Returning the pool fields to their defaults does not restore default-following behavior**  
   `src/lib/components/inputs/StarglitterControl.svelte:36–42`

   Starting from the default `8 / 49`, change `standard5` to 9 and then back to 8. The fields again show `8 / 49`, but `sg.pool` remains `{ standard5: 8, characters4: 49 }`, the “custom pools” badge remains, and share links encode those values. Consequently, a later app-default update will not reach this plan, contrary to the specified null-at-defaults behavior. The Playwright test checks the explicit reset button, not this edit-back-to-default case.

6. **WARNING — The Chronicled list cache retains every edited pool/slider combination indefinitely**  
   `src/lib/engine/model/starglitter.ts:347–353`

   `listCache` has no eviction, and each entry retains all `ListRefunds` layers grown by prior calculations. In a read-only probe, a valid Chronicled **R5** objective with **99** 4★ characters, recalculated at slider values `0, 0.1, …, 0.8`, grew the process from about **91 MiB to 321 MiB RSS**. After evicting the bounded refund-table cache and forcing GC, approximately **109 MiB of array buffers** remained. Further valid pool and slider edits create additional permanent entries; the UI preview and worker each have their own module cache. This can make an ordinary editing session increasingly memory-hungry, particularly on mobile.

## Verification limits

`npx vitest run` could not start because the sandbox is read-only and Vite could not write its temporary configuration file. I did not run Playwright or the simulator suite. Targeted in-memory checks did reproduce the support, payback, persistence, invalid-input, and cache scenarios above; small Chronicled 4★ refund cases also agreed with the separate pull-by-pull oracle.

VERDICT: REVISE