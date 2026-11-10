## Findings

### 1. CRITICAL — A known unowned target can make “Guaranteed” early

**`src/lib/engine/plan/support-sg.ts:286–289`**

The worst-case walk prices every Chronicled miss from a fresh pool at the slider’s C6 share, even when that pool can contain another card’s target whose starting ownership is known.

For example, use Dewlit Tranquility’s 5-character/4-character pools, two character-path cards **Navia C0 → Clorinde C0**, both initially unowned, Chronicled pity 0, and `t = 1`. The engine reports Navia **Guaranteed from 169 fates**. Both characters were on that wish. ([genshin.hoyoverse.com](https://genshin.hoyoverse.com/en/news/detail/163629))

A positive-probability path misses Navia to the unowned Clorinde at pull 90, paying **0**, then gets Navia at pull 180. Seventeen forced 4★ weapons before the second 5★ refund 34 Starglitter, so this path needs **174 starting fates**. At 169, the app nevertheless reports an exact 100%.

The fresh-pool approximation is therefore not always conservative: it can treat a known unowned target as C6. The worst-case walk needs to account for eligible targets, or otherwise bound their refunds conservatively.

### 2. CRITICAL — Event targets are incorrectly excluded from possible 50/50 losses

**`src/lib/engine/plan/support-sg.ts:232–236`**

The best-case walk excludes every other Character Event objective’s target from a lost 50/50. The assumption that an Event-featured character is never standard is false: Keqing had a Character Event Wish and was also a standard character. ([genshin.hoyoverse.com](https://genshin.hoyoverse.com/en/news/detail/8498))

With three unowned-to-C0 Character Event cards **Keqing → Hu Tao → Venti**, character pity 89, counter 0, and `t = 0`, the engine reports Venti **Impossible** at two fates and “Possible from 3.” But this positive-probability sequence works with two:

1. Pull Keqing; she pays 0.
2. Lose Hu Tao’s 50/50 to another Keqing; the duplicate pays 10.
3. Buy two fates, pull guaranteed Hu Tao, then pull Venti.

The earlier Event target must be eligible when it can be in the standard pool. The current exclusion makes the supposedly sound Impossible result false.

### 3. CRITICAL — A fresh pool can give a known unowned target’s C6 refund, producing a nonzero chance for an impossible plan

**`src/lib/engine/plan/support-sg.ts:245–248` and `src/lib/engine/plan/cost.ts:294–302`**

Consider a valid custom two-character Chronicled wish containing **A and B**, with consecutive A C0 and B C0 cards, both initially unowned, `t = 1`, and Chronicled pity 89. With one fate, the first pull must be a 5★: either new A or new B. Neither pays Starglitter, so the second objective cannot be reached.

The engine instead reports B **Possible from 1** and approximately **0.01073%** at one fate. It treats the sole “other” character on A’s wish as C6, even though that character is the explicitly unowned B. This affects the curve as well as the documented optimistic support threshold: a mathematically impossible result is displayed as a positive probability.

### 4. WARNING — The reference simulator does not share featured 4★ ownership with the weapon pool

**`src/lib/sim/reference.ts:97–99, 149–163`**

The weapon pool includes the Character Event banner’s featured three, but `trio` is a separate array. At `t = 0`, if a featured Charlotte drops on a character banner and Charlotte then drops on the weapon banner, the second copy should refund **2**; the simulator treats it as new and refunds **0**. The reverse direction is also disconnected.

This matters to the claimed validation, not just an isolated path. In a paired 100,000-run probe with 48 Event 4★ characters, `t = 0`, and **C6 → R5**, the existing simulator gave **61.763%** at 1,006 fates; linking the featured trio to the corresponding weapon-pool entries gave **62.040%**. That is a **0.277 percentage-point difference between the simulators**—not a measurement of the engine’s own error. The existing simulator cannot establish the advertised error bound for such overlapping-banner plans.

## Verification

`npx vitest run --configLoader runner --no-cache` passed: **25 files, 212 tests**. I did not run Playwright or the full slow validation suite; I used targeted simulator probes for the finding above. No source files were modified.

VERDICT: REVISE