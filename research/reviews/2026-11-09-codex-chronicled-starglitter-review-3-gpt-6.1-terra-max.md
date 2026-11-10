## Findings

### CRITICAL — Target overlap can make a curve much more than “a little high”

**Locations:** `src/lib/engine/plan/cost.ts:317–325`; `src/lib/sim/reference.ts:174–177`; `src/routes/methodology/+page.svelte:719–722`

The target-free curve is documented, but the size of its error is not bounded by the stated 0.2-percentage-point validation. For a concrete case, use two Chronicled character cards, **Navia C0 then Clorinde C0**, both initially unowned, each with pools 5/4, Chronicled pity 0, and `t = 1`. Suppose they are on the same Dewlit Tranquility wish and its other three 5★ characters are C6. Both characters are indeed on that wish. ([traveler.gg](https://traveler.gg/version-luna-vi-event-wishes-notice-phase-ii/))

At **138 fates**, the engine reports approximately **93.76%** for Navia. On a miss, however, Clorinde is one of the four possible other characters and her first copy pays **0**, not 25 Starglitter. In a targeted 500,000-run simulation that changes only that member’s initial ownership, Navia’s chance was approximately **91.03%**—a difference of **2.73 percentage points**, with a simulation standard error of about 0.04 points. This measures the *first* milestone, so it does not depend on how the subsequent Clorinde objective treats a copy obtained early.

The existing reference simulator initializes the entire miss pool from `t`, just as the curve does, so its agreement with the curve cannot detect this case. The assumption may remain a product decision, but the current “a little high” description and unqualified 0.2-point accuracy claim do not communicate this observed error. Modeling wish membership, or explicitly qualifying the affected estimates and accuracy claim, is needed.

### WARNING — Weapon-to-character pulls still lose shared 4★ ownership

**Locations:** `src/lib/sim/reference.ts:98–100`, `:202–203`; `src/lib/engine/model/starglitter.ts:459–465`

The new `trio` view shares ownership **from a character objective into a later weapon objective**, but `freshTrio()` erases the trio’s weapon-banner copies when entering a character objective. The model likewise starts the featured trio from the slider alone.

For example, at `t = 0`, pull a previously unowned 4★ character from the weapon banner, then move to a Character Event wish featuring that same character. Its featured copy should pay **2 Starglitter**; the simulator resets it and pays **0**. Thus the reference cannot validate shared ownership in this direction.

In paired 1,000,000-run probes of **weapon R5 → character C6**, starting at pity 0 with default pools, retaining the same trio across the transition changed the simulated C6 chance at **996 fates** from **56.7195% to 56.9532%**. Those are two simulator results, not a direct measurement of engine error. The validation scenarios exercise character → weapon, but not this reverse transition.

## Verification

`npx vitest run --configLoader runner --no-cache` passed: **25 files, 214 tests**. I used targeted simulations for the cases above; I did not run Playwright or the full simulator suite. No project files were modified.

VERDICT: REVISE