## Findings

### WARNING — “Possible from” can be early even for a non-overlapping plan

**Files:** `src/lib/engine/plan/support-sg.ts:248–263`, `src/lib/components/results/ResultsTable.svelte:43–57`, `PLAN.md:783–786`

Consider two character-path Chronicled cards on **different, disjoint two-character wishes**:

- A: not owned → C0; its wish contains `{A, X}`.
- B: C0 → C1; its wish contains `{B, Y}`.
- Slider 0%, Chronicled pity 89, no leftover Starglitter.

The engine reports **“B C1 — Possible from 1”**. But the first pull is certainly a 5★ and gives either unowned A or unowned X, each refunding zero. One fate therefore cannot fund B’s pull. **Two fates are sufficient** if A and then B are designated successes.

The support walk obtains the earlier bound by allowing A’s miss to give the already-owned B, despite the curve’s target-free, disjoint-wish convention. I reproduced `possibleFrom = 1` while the curve’s probability at one fate is zero.

The optimistic value is a sound *lower bound across compatible pool memberships*, but “Possible from” presents it as an attainable threshold, and §2.7 still calls the threshold exact. Without adding wish identity, the UI can instead identify it as a lower bound under unknown membership; alternatively, the exact support for the curve’s convention and the conservative cross-membership bound need separate labels.

### SUGGESTION — The specification still says fresh-pool refunds can only run low

**File:** `PLAN.md:747–748`

This contradicts the measured overlap examples in §1.7. For example, with A and B both unowned on the same two-character wish and the slider at 100%, a miss for A gives unowned B and refunds **0**. The fresh-pool curve instead treats A’s other character as maxed and credits **25**. The approximation can therefore overstate refunds as well as understate them. The one-way claim should be removed or scoped.

### SUGGESTION — The validation table is described as entirely non-overlapping, but includes a shared trio

**Files:** `src/routes/methodology/+page.svelte:753–761`, `src/lib/sim/reference.validate.ts:194`, `src/lib/sim/reference.ts:138–140,193–207`

The methodology says all scenarios in the table are for objectives that share no characters. Yet its **C6 then R5** scenario uses the simulator’s shared `trio`/weapon-pool storage: featured 4★ copies acquired during the character objective remain in the weapon objective’s pool. That scenario therefore includes the character/weapon trio overlap named in the new limitation text. Its measured result may still be useful, but it should not be attributed to a wholly non-overlapping simulation.

**Verification:** 214 unit tests passed. I did not run the slow validation suite or Playwright. I could not independently retrieve the cited wish notices or Fandom pages in this session.

VERDICT: REVISE