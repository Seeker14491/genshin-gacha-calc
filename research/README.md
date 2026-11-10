# Research prototypes

Python scripts (standard library only) that produced the constants and policy findings in
[`../PLAN.md`](../PLAN.md). They are reference material, not app code. The TypeScript engine's tests
should reproduce these numbers. `reviews/` holds external reviews of the plan and the prompts used
for them.

| Script | What it shows | Runtime |
|---|---|---|
| `paimon_calibration.py` | Per-banner 50/50 rates from Paimon.moe's API, the site bias measured on pre-5.0 banners, and a **data-quality check**. Since 5.5, Paimon.moe rejects uploads containing Mizuki, which biases post-5.5 rates upward. The guaranteed/loss ratio goes 0.97 → 1.05, and Mizuki never appears as a standard 5★. The script also prints the official-55% Radiance default (r₂ = 0.0897) and its counter prior, plus the measured 4★ mix per banner type. Downloads are cached in `paimon_cache/`. Re-run each game version; the Radiance numbers become usable again once Mizuki shows up. | ~1 min (first run) |
| `pigeonhole_starglitter.py` | 4★ Starglitter for an account starting with nothing (t = 0) over one character-banner run: the old constant-rate model vs the pigeonhole-aware average (Monte Carlo) and worst case (exact DP). At 720 pulls: 53 vs 296 vs 111. | ~1 min |
| `pity_radiance.py` | 5★ interval distributions, consolidated rates (1.6052% / 1.8779%), the weapon rate reaching 100% at pull 77, the counter-model formula, and r₂ for the official 55% | instant |
| `fourstar_starglitter.py` | Consolidated 4★ rates with joint pity (13.057% / 14.857%). Its 50/50 off-banner split is superseded by the measured mix in `paimon_calibration.py`. | ~1 s |
| `fate_point_switch_timing.py` | **Current Fate Point evidence.** Builds the true per-pull optimum (chart changes or cancel-and-re-chart before any pull). Compares it with the switch-timing family ("hold; if no 5★ by pity k, switch"; min-E after the first 5★) and with first-move-only. Results: ≤ 0.52 pp vs ≤ 1.29 pp; best k ≈ budget − 131 for A×1 + B×1 with a Fate Point. The app dropped switch timing on 2026-10-24 and follows min-E from the first pull (within 4.52 pp of this optimum, PLAN.md §2.4). Output in `results/fate_point_switch_timing.txt`. | ~10 min |
| `fate_point_per_pull.py` | Spot check of the review's counterexample: the per-pull optimum at budget 193 is 84.82% vs 83.53% when deciding only at 5★s. | ~1 min |
| `weapon_mdp.py` | Two-weapon Fate Point MDP in 5★-count space: no fixed policy is optimal at every horizon. | ~1 s |
| `weapon_policy.py` | Min-expected-5★ fixed policy (value iteration) and an optimum that **only decides at 5★ events** (`Vp`, superseded as a reference by the per-pull optimum). Shared helpers for the scripts below. | ~1 min |
| `weapon_policy_worstcase.py` | Min-E vs "never abandon a Fate Point": expected 5★, worst case vs minimax, gap to `Vp`. Output in `results/weapon_policy_worstcase.txt`. | several min |
| `weapon_policy_lex.py` | Adds a "minimax first, then min-E" policy and tests starts holding a Fate Point. Output in `results/weapon_policy_lex.txt`. | ~10 min |
| `fate_point_tradeoff.py` | First move only (switch now vs never): where each wins and by how much. Superseded by `fate_point_switch_timing.py`. Output in `results/fate_point_tradeoff.txt`. | ~10 min |
| `chronicled_two_target.py` | Two targets from one Chronicled Wish (PLAN.md §1.7, later): min-E over (copies of A and B, Fate Point, Designated Item) with the even split over the pool's other items. E[5★s] for A×1 + B×1 is 2.25 / 2.625 / 2.8125 at pools of 2 / 3 / 5 (two separate cards: 3), and giving up a Fate Point is min-E-optimal in some states at every pool size. Output in `results/chronicled_two_target.txt`. | instant |
| `chronicled_fourstar.py` | The Chronicled Wish's 4★ mix and pools for Starglitter mode (PLAN.md §1.7). Audits Paimon.moe's upload validator (it checks only 5★ pulls, so the 4★ mix is unbiased), then per wish: 5★ and 4★ character counts, the 4★ character share (49.947% of 4,166,408 4★s, standard error 0.024%), a χ² test that each list is uniform, and the 4★ pity shape (the Character Event's; naive rates read high because each upload's unfinished interval is dropped). Needs node and curl; downloads are cached in `paimon_cache/`. Output in `results/chronicled_fourstar.txt`. | ~1 min (first run) |
| `weapon_first_decision.py` | First decision budget-aware, then min-E, measured against `Vp`. Superseded: its "≤ 2.5e-3" bound used the weaker 5★-event reference. Output in `results/weapon_first_decision.txt`. | ~15 min |

Run from this folder, e.g. `python3 fate_point_switch_timing.py`.

State tuples in the outputs are `(copies of A still needed, copies of B still needed, fate points,
charted weapon, featured-guarantee flag)`. "Gap" is the optimum minus the policy's P(objective
complete within N pulls), taking the largest value over N.
