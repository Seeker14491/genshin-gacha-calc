# Genshin Gacha Calc — Implementation Plan

_Status: phases 0–13 implemented · 2026-12-23 · Stack: SvelteKit + Svelte 5 (runes) + Tailwind CSS v4 + TypeScript, static build_

A web app that, from a player's banner state and an **ordered list of wish objectives**, shows the
probability of reaching **every milestone** (each character copy / weapon copy) as a function of the
number of pulls, for the Character Event and Weapon Event banners and the Chronicled Wish (§1.7).
Objectives are 5★ items. Phase 9 (§1.8) adds the expected copies of chosen 4★s that the plan's
pulls give along the way, and the chance of each constellation or refinement. Phase 13 (§1.9) lets a
card pull for 4★s too, or for them alone.

---

## 0. Key decisions at a glance

| Topic | Decision |
|---|---|
| Computation | Exact probability distributions, not Monte Carlo. Pity timing is independent of what each 5★ turns out to be, so the engine splits into a small **outcome chain per 5★** and a **pity renewal process** in pulls, joined with direct convolutions. Runs in a Web Worker. |
| Capturing Radiance | OneBST's **counter model** (counter 0–3, starts at 1 at v5.0, −1 on a 50/50 win, +1 on a loss, reset to 1 on Radiance, Radiance guaranteed at 3), with the official base rate of 0.018%. The uncertain counter-2 rate defaults to the value that gives the **official 55% long-run featured rate**: ≈ 9% Radiance on a would-be loss at counter 2, i.e. **54.49% featured**. Paimon.moe's higher post-5.5 rates come from an upload filter that drops Mizuki losses, so they can't calibrate it (§1.2). That one number, the **50/50 win chance at counter 2**, is an advanced UI setting. The rest of the model is fixed. All parameters live in one versioned config and are recalibrated by a script. |
| Fate Point strategy | Two-weapon objectives follow the fixed **min-E** policy (fewest expected 5★s), deciding before the first pull and after every 5★. It gives up a Fate Point when the other weapon needs enough more copies. On the tested grid it is within **4.52 pp** of the true per-pull optimum, and within 1.81 pp outside A×1 + B×1 with a Fate Point and no guarantee (§2.4). A budget-dependent switch timing was built, then removed: hard to understand, complex, and it only matters with 3 or more featured weapons from one banner, where players top up rather than hold a fixed budget. |
| Exact 0% / 100% | A separate **exact support analysis** in integer arithmetic gives, per milestone, the smallest budget at which it becomes possible and the budget from which it is guaranteed. "0%" and "100%" appear only from that analysis. In Starglitter mode, "100%" uses a conservative worst case: never early, possibly slightly late. Every other value is shown from whichever of *p* (success) or *q* (failure) is smaller. Both are computed with sums of non-negative terms only, so tiny values keep their precision. |
| Starglitter | Optional; the budget is then in fates. 5★ Starglitter is modeled **exactly** per outcome. The current constellation of each target is known. A phase can use the three featured 4★s' actual starting levels. Otherwise the slider sets the share of each group already at C6 at plan start ("owns nothing" ↔ "everything at C6"). 4★ Starglitter is a **random refund** with its distribution given the pull count, from the 4★ pity chain and Paimon.moe's measured 4★ mix. A Chronicled card asks for its wish's 5★ and 4★ character counts, which each card takes afresh. It is **pigeonhole-aware**: copies pulled during the plan become duplicates, so at low t the refund grows over a long run. Refunds fund pulls only after they arrive. The mode is approximate, **validated against a pull-by-pull simulation to 0.2 pp** for objectives that share no characters (§1.7). "Guaranteed" uses the **worst-case Starglitter** the mechanics allow (fewest 4★s, cheapest types under pigeonhole limits), which is usually not zero. |
| 4★ copies (phase 9) | The expected copies of a chosen 4★ character or weapon that the 5★ plan's pulls give, within N pulls and by the plan's end, by objective. Its role on each objective (featured, off-banner, none) is an input. **Exact** in pull mode: one pull-by-pull DP per banner over (5★s so far, 5★ pity, 4★ pity, 4★ guarantee), placed in the plan by the other banners' pull counts (§2.10). Checked against Paimon.moe: one featured item drops at 2.89% (character banner) and 2.37% (weapon banner) per pull, as modeled. Also the **copy counts**, exact as well: the chance of each constellation (C0–C6) or number of weapon copies (×1–×5, or up to ×50) within N pulls, on a "4★ copies" results tab with its own panel, curves, pulls needed and table (§2.11). Counting a 4★ doesn't make the plan pull for it; a target does (next row). |
| 4★ targets (phase 13) | A wish card can also want featured 4★s (or listed ones, on a Chronicled Wish), each up to a constellation or refinement, or want only them. The card is done when everything on it is. Copies from every earlier card count, on any wish. **Exact** in pull mode: a pull-by-pull DP per wish, combined by the copies each gave the targets. 5★ pity, the guarantee and the Radiance counter carry on from wherever the target leaves them. One specific 4★ can be missed forever, so nothing from the target on is ever Guaranteed. Not in Starglitter mode yet (§1.9, §2.13). |
| Charts | Hand-built SVG Svelte components on `d3-scale` and `d3-shape`, with **linear axes only**. Near-0% and near-100% values are told apart in numeric labels and tooltips, never by distorting the chart. |
| Hosting | `@sveltejs/adapter-static`, fully client-side, no backend. |

---

## 1. Game mechanics model

All numbers live in `src/lib/engine/model/params.ts` under a `MODEL_VERSION`. The UI's
"Methodology" page renders from the same object, so the docs cannot drift from the code.

### 1.1 5★ rate per pull (community-standard model)

The rate on the *k*-th pull since the last 5★ is:

| Banner | Base | Soft pity | Step per pull | Rate reaches 100% at | Mean pulls per 5★ | Consolidated |
|---|---|---|---|---|---|---|
| Character Event | 0.6% | from pull 74 | +6% | pull 90 | 62.297 | 1.6052% (official: 1.6%) |
| Weapon Event | 0.7% | from pull 63 | +7% | **pull 77** (official hard pity is 80) | 53.250 | 1.8779% (official: 1.85%) |

Sources: the genshin-wishes / HoYoLAB statistical model (24M wishes) and the Fandom "Wish" page. The
consolidated rates come from the prototype and match the community estimates.

- `r_b(k) = min(1, base + step·max(0, k − softStart + 1))` for `k < hard`, and `r_b(hard) = 1`.
- Interval pmf `f_b(x) = r_b(x) · Π_{k<x} (1 − r_b(k))`.
- Starting pity *p*: the first interval is `f_b(p + x) / S_b(p)` with `S_b(p) = Σ_{y>p} f_b(y)`. If
  `S_b(p) = 0` (weapon pity ≥ 77 in the model), the next pull is a certain 5★.
- Pity inputs: 0–89 for characters, 0–79 for weapons. Weapon values of 76 or more get a note that the
  model gives a certain 5★ on the next pull.

### 1.2 Character Event banner: 50/50, guarantee and Capturing Radiance

The state of the character outcome chain is **g** (next 5★ guaranteed featured) and **c** (Radiance
counter, 0–3). At each 5★:

| State | Outcome (probability) | Next state |
|---|---|---|
| g = 1 | featured (1) | g = 0, c unchanged |
| g = 0, c = 3 | Radiance → featured (1) | c = 1 |
| g = 0, c < 3 | won the 50/50 → featured (½) | c = max(c − 1, 0) |
| | Radiance → featured (½ · r_c) | c = 1 |
| | lost → standard 5★ (½ · (1 − r_c)) | g = 1, c = c + 1 |

The Radiance check runs only on a would-be loss, matching the in-game wording "50.000% chance
(excluding the triggering of Capturing Radiance)".

**Structure (OneBST counter model, Reddit, Dec 2024, ~4M post-5.0 pulls):**

- `r_0 = r_1 = 0.018%`: the official "base probability of triggering Capturing Radiance". It is read as
  conditional on a would-be loss (the Zhihu reading: featured rate 50.009%). This is our addition to
  OneBST's model, whose diagram has an even 50/50 and no Radiance at counters 0 and 1. HoYoverse
  published the 0.018% on 2025-02-10, two months after OneBST's post, without saying which counters
  it applies to. Wish history doesn't record Radiance, so at counters 0 and 1 it looks like a win, and
  OneBST's data can't tell the two readings apart. Setting r₀ = r₁ = 0 instead, with w₂ retuned to
  6/11 for the 55% long run (54.49% → 54.55%), moves r₂ by 0.12 pp (8.97% → 9.09% = 1/11) and no
  other number on the Methodology page by more than 0.06 pp.
- `r_3 = 1`. Officially confirmed: three consecutive "lost, then won the guarantee" cycles force
  Radiance.
- The counter only moves on 50/50s. A guaranteed 5★ leaves it unchanged.
- `r_2` (Radiance chance on a would-be loss at counter 2) is the one unknown. For this chain the
  long-run featured rate is `(1 + w_0) / (2 + a + a·b)`, with `w_0 = ½(1 + r_0)`, `a = ½(1 − r_1)` and
  `b = ½(1 − r_2)`. It runs from 54.5% (r₂ = 0) to 60.0% (r₂ = 1).

**Default r₂: anchored to the official 55%.** Solving the formula for a long-run rate of exactly
55.000% gives **`r_2 = 0.0897`**, a featured rate at counter 2 of **w₂ = 54.49%**. This fits
OneBST's per-counter estimates from before 5.5 (52–62% featured at counter 2). With r₂ = 0 the long
run is 54.551%; with r₂ = 1 it is 60.006%.

**Why Paimon.moe's aggregates can't calibrate it** (`research/paimon_calibration.py`). Paimon.moe's
public per-banner counts give these observed 50/50 win rates:

| Period | Observed 50/50 win rate | 50/50s |
|---|---|---|
| 4.1–4.8 (pre-Radiance, true rate exactly 50%) | 51.66% (site reads **+1.66 pp** high) | — |
| 5.2–5.4 | 55.09% | 1.0 M |
| 5.5–7.1 | 58.71% (each banner 58.1–59.5%) | 3.7 M |

- **The post-5.5 numbers are biased upward by a filter, not by the game.** Mizuki joined the
  standard 5★ pool in 5.5, so she can be the loss on any character event banner (HoYoverse 5.4
  update notes). Paimon.moe's upload validator
  ([`queue/wish.ts`](https://github.com/MadeBaruna/paimon-moe-api/blob/main/src/queue/wish.ts)) does
  not list her as a standard 5★ and **rejects any banner upload containing her**. So uploads with a
  Mizuki loss are silently dropped, along with everything else in them.
- Evidence of the filter: guaranteed featured wins, which should roughly match losses, run at 0.97×
  losses before 5.0, 1.00× in 5.2–5.4, and 1.05× after 5.5. Mizuki never appears as a standard 5★
  in any post-5.5 banner.
- The earlier claim that the rate jumped from an unannounced 5.5 change, and the 57.22% / 75.67%
  calibration built on it, are **withdrawn**. Losses were dropped together with whole uploads, so no
  simple rescaling repairs the data.
- The 5.2–5.4 rate, corrected for the site bias, is 53.4–53.6%. That sits below even the r₂ = 0 long
  run, consistent with player counters still settling from 1 after 5.0. It can't pin r₂ either.
- Aggregate data also can't tell a counter-2 boost from a small counter-1 boost; the model keeps
  the boost at counter 2.
- r₂ only changes the probabilities in between, never the Impossible/Guaranteed thresholds, which
  depend only on which outcomes are possible. The one exception is a user setting of exactly 100%,
  which makes losing at counter 2 impossible.
- `params.ts` records the default, its source and `MODEL_VERSION`. The script stays as a diagnostic
  (it prints the guaranteed-to-loss ratio and checks for Mizuki) for when the validator is fixed. The
  Methodology page shows this evidence.

**User setting: "50/50 win chance at Radiance counter 2."** This one number can be changed in the
UI. Everything else in the Radiance model stays fixed.
- **Shown as** the featured chance at counter 2, w₂ = ½ + ½·r₂, from 50% to 100% in 0.01% steps.
  Default **54.49%** (matches the official 55% long run). A custom value is stored on those steps,
  saved and shared ones too, so every view shows the value the engine uses: 99.9999% would show as
  100.00% while counter 2 could still lose. During an edit the number field keeps the digits being
  typed; on Enter or when left, it shows the stored value.
- **Live derived figure:** "→ long-run featured rate 55.00%", from the formula above. Reference marks:
  54.49% (official 55%, the default) and 50% (no counter-2 boost). It shows that the value is not
  officially published, and links to the evidence above and to OneBST's estimate range.
- **Placement:** the **Advanced settings** dialog, out of the planner's flow: a gear in the header
  opens it, marked with a dot while a setting is custom. Changes apply at once, like every other
  input, so the dialog only has Done. It has a "Reset to default" link.
- **Visibility:** when the value differs from the default, a "Custom Radiance: X% at counter 2" chip
  appears above the results, so screenshots and shared links are unambiguous. The chip opens the
  Advanced settings.
- **Engine:** the value enters as `PlanInput.model.radianceCounter2Win` and is validated to
  [0.5, 1]. Changing it recomputes everything (well under 100 ms) and also recomputes the "Unknown
  counter" prior below.
- **Persistence:** autosaved. It goes into share links **only when non-default**. A user who never
  touched it follows future recalibrations; a custom value is kept as an explicit override.

**Direct validation with per-player data.** Aggregate rates can't separate counter states.
Measuring P(featured | counter) directly takes full post-5.0 character-banner histories:
- Replay each player's counter from 1 at 5.0. Radiance at counter 0/1 is 0.018%, so a featured
  50/50 there can be read as a plain win without real ambiguity.
- Tally 50/50 outcomes by counter and by version.

About 100 counter-2 50/50s narrow w₂ to roughly ±10 pp; about 1,800 pin it to ±2 pp. The same tally
also checks "counter 3 never loses", the counter 0/1 rates, whether anything changed between
versions, and the 4★ stabilization cap.

| Source | Per-player sequences | Access | Notes |
|---|---|---|---|
| **Paimon.moe server** ([paimon-moe-api](https://github.com/MadeBaruna/paimon-moe-api)) | Yes. Every uploaded 5★ (time, name, pity, guarantee flag) is stored under a hashed UID shared across banners. | Not exposed; public endpoints are aggregates only. Someone else already opened an issue on paimon-moe-api asking for this data, still unanswered as of 2026-10. **We are waiting on it.** | Largest sample (~0.2–0.3 M uploaders per banner). Guarantee flags are computed client-side. Needs coverage from 5.0. **Since 5.5, uploads with a Mizuki loss were rejected and never stored**, so affected players' histories have gaps. Usable only after the validator is fixed and data re-uploaded, or by excluding post-5.5 histories. |
| **非小酋 feixiaoqiu.com via OneBST** | Yes; the source of the Dec 2024 4M-pull analysis | Ask OneBST ([GitHub](https://github.com/OneBST), bilibili 一棵平衡树) for an updated per-counter table split at 5.5 | Most efficient: they already have the pipeline |
| Snap.Hutao (胡桃工具箱) cloud backups | Yes (opt-in backups) | Ask the maintainers | Mostly CN-server players |
| [OneBST/GI_gacha_dataset](https://github.com/OneBST/GI_gacha_dataset) | Yes | Public | Ends 2022 (pre-5.0); no use for Radiance |
| Public UIGF exports on GitHub | Yes | Public (code search) | Only ~7 files found; too few |
| This app, later | — | UIGF import in the counter helper, plus opt-in anonymous (version, counter, outcome) submissions | Needs a small backend; slow to accumulate |

Analysis rules for any of these:
- Include only histories covering 5.0 onward without gaps longer than the 6-month in-game window.
- Drop each history's last 5★ / last 100 pulls (OneBST's practice) to avoid stopping-rule bias.
- Report counts, not just rates, so the band can be re-derived.

**Counter input.** Offer 0, 1, 2, 3 or **Unknown**, or the helper's odds (below). Unknown uses the
chain's stationary distribution as a prior, computed from the current counter-2 setting. The
counter rises one step at a time, so balancing the flow across each cut between counters gives it
in closed form: π₀ = π₁, π₂ = π₁·½(1 − r₁), π₃ = π₂·½(1 − r₂). Products only, so counter 3 is
exactly 0 at w₂ = 100% and stays positive however close below. With the default:
- not guaranteed: c = 0/1/2/3 with 36.66% / 36.66% / 18.33% / 8.34%
- guaranteed (just lost): c = 1/2/3 with 40.73% / 40.73% / 18.54%

A **counter helper** dialog lets the player enter their latest character-banner 5★ results, newest
first, as **featured**, **lost 50/50** or **Capturing Radiance**, and derives the counter
(`model/history.ts`). A featured 5★ is guaranteed right after a loss and a won 50/50 otherwise, so
the player doesn't label that: the 5★ before it tells, and the list shows which ("Featured ·
guaranteed"). Before the oldest entry it could be either. The list reads in time order, oldest at
the top and the latest tagged at the bottom. Its first row is an empty one, outlined and sized like
an entry, where the next, earlier 5★ goes: the three results as small buttons, or "none since 5.0".
A pick slides in as a new row just below it; the top entry has a remove button. The helper doesn't
need the whole history since 5.0 (2024-08-28), which the in-game record (6 months) can't show
anyway.
- Before the oldest result entered, the state (c, g) follows the chain's long run at a 5★: the
  Unknown prior at a 50/50, plus the guaranteed 5★ after each of its losses. Each result then
  weighs every state by the chance it gave that result (½, ½·r_c, ½·(1 − r_c) or 1), so the helper
  holds the **posterior odds of each counter now** (Bayes' rule, a forward pass over 8 states).
- Its possible counters are those with odds above 0. A Radiance always leaves 1, two 50/50 wins in
  a row 0 and three losses in a row 3. The oldest featured 5★ counts as a win only once the one
  before it is entered, so three featured 5★s in a row settle 0. A settled counter stays settled,
  and earlier results that fit can't unsettle it, so once one is left the helper takes no more
  results: the empty row goes, a green "Settled: counter X" box appears below the list, and focus
  moves on to "Use counter X".
- With "none since 5.0" the empty row becomes a "Start of 5.0" row (removable), and the list goes
  back to 5.0, where the counter started at 1 and a guarantee from a 50/50 lost before 5.0 carried
  over. When that matters (the first 5★ since 5.0 is featured, or there is none), the helper asks
  "Was your last 5★ before 5.0 a lost 50/50?" and settles once it is answered; until then both
  starts count and the counter can't be used. A lost or Radiance first 5★ shows there was no
  guarantee, so it doesn't ask.
- Alternating wins and losses never settle it. The player can go further back, pick "none since
  5.0" (the replay then starts at counter 1, as above), or **use the odds**: the plan's counter
  becomes `{ recent: [...] }`, the results themselves. The engine turns them into odds with the
  plan's counter-2 setting, so changing the setting updates them, and mixes the starting states
  like Unknown does. It rejects impossible results, and a guarantee that doesn't match the latest
  result. Changing the guarantee in the UI sets the counter to Unknown, with a note.
- A settled counter goes to the plan the same way, as its 5★s, and so does a list back to 5.0,
  with its start: `{ recent, sinceV5, lostBeforeV5 }`. As in the helper, the answer about before
  5.0 counts only where the 5★s leave it open (`asksBeforeV5`), and the engine asks for it there
  if it is missing. The engine replays them at the plan's counter-2 setting. From the long run the setting can settle
  the counter or open it: at w₂ = 100% counter 2 can't lose, so lost, featured, lost settles 2,
  where any setting below leaves 2 or 3 (at w₂ = 99.99%, 99.98% / 0.02%). From 5.0 the counter
  doesn't depend on the setting, but the setting can make a step impossible (lost, featured, lost
  from 5.0 at 100%), which the engine reports like any impossible list.
- The helper opens with the 5★s behind the plan's counter, which share links carry, and otherwise
  with the list this browser saved. The starting state shows 5★s that settle the counter as that
  counter ("Settled by your latest 5★s", or "Replayed from counter 1 at 5.0"). The helper and the
  starting state format the odds like every other probability (§3): an open counter never shows
  0% or 100%.
- Emptied with "Clear" (or by removing every row) over 5★s the plan keeps, the list can still be
  saved: "Forget my 5★s" drops them, both the plan's and this browser's. A counter they gave goes
  back to Unknown, the odds with no 5★s known; a counter set by hand stays, and so does the
  guarantee. Cancel keeps them, as with any other edit in the dialog.
- Example (default r₂): featured twice, then lost gives c = 1 / 2 at 77.78% / 22.22%. The second
  featured 5★ won its 50/50. After the first, counters 0 and 1 hold 70.6% and both drop to 0 with a
  win; counter 2 (20.2%) leaves 1, and counter 3 can't win.
- The add row offers only results that keep every step possible. For an open list that rules out
  just one: a loss right before a loss or a Radiance, since the 5★ after a loss is guaranteed
  featured. That button is disabled, with the reason under it. Tests check every open list of up to
  six results at w₂ = default, 50%, 75% and 100%, and that going back to 5.0 never breaks one.
- A list can still turn impossible afterwards: through a changed counter-2 setting, or by removing
  the 5★ right after the start of 5.0. The helper then warns at the step, such as a loss at counter
  3 (or at counter 2 with w₂ = 100%), and replays the nearest possible result. Using the counter
  needs a sequence without them. The UI blocks "guaranteed" with c = 0.

### 1.3 Weapon Event banner: 75/25 and the Epitomized Path

The state is **fp** (Fate Points, 0 or 1; the cap has been 1 since v5.0), **chart** (A or B), **g**
(next 5★ guaranteed featured) and the copies still needed of A and of B.

| State | Outcome |
|---|---|
| fp = 1 | the charted weapon (1) |
| fp = 0, g = 1 | A (½), B (½) |
| fp = 0, g = 0 | charted (37.5%), the other featured weapon (37.5%), standard (25%) |

Getting the charted weapon resets fp to 0. Any other 5★ sets fp to 1. A standard 5★ sets g = 1, and
any featured 5★ clears it. **Changing the chart resets fp to 0 and leaves g alone.**

### 1.4 What carries over between objectives and banners

| Carried | Character Event | Weapon Event | Chronicled Wish (§1.7) |
|---|---|---|---|
| Pity | yes (both character event wishes share it) | yes | yes (the Lightrace Wish shares it) |
| Guarantee | yes | yes | — (the Fate Point is the guarantee) |
| Radiance counter | yes | — | — |
| Fate Points | — | **no, reset when the banner ends** | **no, reset by getting the item** |

When a 5★ objective completes, its final pull was a 5★, so pity is 0 and g = 0. A character
objective can therefore end with only **c** varying (4 values). A weapon objective always ends in one
fixed state: pity 0, g = 0, fp = 0, because no sensible policy charts a weapon that is already
complete. A Chronicled objective ends on its Designated Item, which resets the Fate Point: pity 0,
fp = 0. With Starglitter off this keeps the carried state tiny (§2.5).

With Starglitter on, some extra state also carries over:
- ownership of standard 5★ characters
- the current trio and expected off-banner 4★ ownership, plus the 4★ state of each banner with entered pity
- 4★ pity, 4★ guarantee and 4★ ownership (for the worst-case walk)
- the funding "headroom" (§2.6)

§2.5 and §2.7 cover how each is carried.

With a 4★ tracked (§1.8, phase 9), each banner's 4★ pity and 4★ guarantee carry across its
objectives. The 4★ DP follows them banner by banner, so they never enter κ (§2.10).

The player's starting state applies to the **first** objective on each banner:
- Character: pity, guarantee, Radiance counter (or Unknown).
- Weapon: pity, guarantee.
- Fate Points and chart are set on the **first weapon objective's card** (Fate Points 0/1, and at
  1 which weapon is charted), because they belong to that specific banner. They are the banner
  running now's; a later banner leaves them at 0. Without a Fate Point the chart changes nothing
  (re-charting is free), so it is hidden and the engine gets A.
- Chronicled: pity. Fate Points toward the item are set on the **first Chronicled card**, for the
  wish running now; every later one starts at 0, whether on the same wish or a new one.
- With Starglitter or a tracked 4★, each banner's 4★ pity and 4★ guarantee (none on the Chronicled
  Wish), optional, Unknown by default (§1.8).

### 1.5 Starglitter (Masterless Starglitter, Fandom table)

| Item | Starglitter |
|---|---|
| 5★ character, new | 0 |
| 5★ character, copy that adds C1–C6 | 10 |
| 5★ character, copy beyond C6 | 25 |
| 4★ character, new / copy that adds C1–C6 / copy beyond C6 | 0 / 2 / 5 |
| 5★ weapon / 4★ weapon | 10 / 2 (always) |

The Starglitter shop sells Intertwined Fate at **5 Starglitter each with no monthly limit**. The
monthly limit of 5 applies to the Stardust shop, which is out of scope.

**Slider *t* ∈ [0, 1]** ("Owns nothing" ↔ "Everything at C6"). The two ends are **account states at
the start of the plan**. Copies pulled during the plan count toward ownership; this is the
**pigeonhole principle**.
- **t = 0, owns nothing.** A non-target character's first copy gives 0. Copies 2–7 give 2 (4★) or
  10 (5★). Copies 8+ give 5 or 25. As of 7.2 a Character Event banner holds **49 4★ characters**
  (3 featured + 46 off-banner) and a lost 50/50 gives one of **8 standard 5★ characters** (Diluc,
  Jean, Keqing, Mona, Qiqi, Tighnari, Dehya, and Mizuki since 5.5). So "every character is new"
  cannot last. In a long run, the featured 4★
  trio reaches C6 quickly and then pays 5 per copy.
- **t = 1, everything maxed.** Every 4★ character gives 5, every standard 5★ gives 25.
- **In between:** in each group (the 8 standard 5★s, the banner's 3 featured 4★s, the 46 other 4★s)
  `round(t · size)` characters start at C6 and the rest start unowned. Copies pulled during the plan
  then count as at t = 0. (Phase 5 replaced the planned linear interpolation of values, §8.)

**Featured levels.** A phase's first character objective can set `featured4` to three levels,
−1 (unowned) or C0–C6, in any order. This replaces the slider for this trio alone. A member at
C6 always pays 5. Each other member enters the existing sorted trio state with `level + 1` copies.
For example, C5 has six copies and pays 2 once, then 5. Linked cards share those starting levels
and any copies gained during the phase.

The two Event pools are inputs with the current figures as defaults (`EVENT_POOL` in `params.ts`;
decided 2026-11-09). New characters raise them, and the app fetches no game data, so Starglitter mode
takes newer counts under Advanced: **standard 5★ characters** (1–20) and **4★ characters** on a
Character Event Wish, its three featured included (40–99), the count in its Details. A new 4★ is
featured on its debut banner and joins the off-banner pool from the next version; the starters Amber,
Kaeya and Lisa are on no Event Wish. The weapon banner gives every 4★ character, the character
banner's featured three included (Paimon.moe: 48 on each 7.1 weapon banner, the trio as often as the
rest), so its pool is all of them (`eventPool4`); during a debut phase it really holds one fewer.
Ownership is shared between the banners (expected drops so far over the banner's pool size). Three of
the weapon banner's are the character banner's current trio. They use the phase's starting levels
or the slider, plus expected featured drops from that phase's character objectives (§1.7).

Known values stay exact:
- **target character copies:** from the current constellation (0 for the first copy, 10 for each
  copy that adds C1–C6)
- **every 5★ weapon:** 10
- **4★ weapons:** 2

**4★ mechanics** (community model, matches Paimon.moe):
- 4★ rate per pull:
  - character banner: 5.1%, 56.1% on the 9th pull since the last 4★, certain on the 10th
  - weapon banner: 6.0%, 66% on the 8th, certain on the **9th**
  - a 5★ takes priority and pushes a due 4★ to the next pull
- Featured 4★ 50/50 with guarantee: 50% on the character banner (featured = characters), 75% on the
  weapon banner (featured = weapons).
- When a 4★ is *not* featured, a "stabilization" rule (平稳机制) weights character vs weapon by how
  long since each type last dropped. Since featured 4★s are characters on character banners and
  weapons on weapon banners, off-banner 4★s skew heavily the other way.

**Measured 4★ mix** (Paimon.moe, last 12 banners of each type, very stable from banner to banner):

| Banner | 4★ per pull | Featured | Off-banner characters | Off-banner weapons |
|---|---|---|---|---|
| Character | 13.06% | 66.5% (characters) | 5.1% | 28.4% |
| Weapon | 14.84% | 79.9% (weapons) | 18.4% | 1.7% |
| Chronicled (§1.7) | 13.06% | none | 49.95% | 50.05% |

**4★ refund distribution** (feeds the probability curves). Because of pigeonhole, at t < 1 this is
**not a constant rate per pull**. The refund grows as the plan's own pulls turn new characters into
duplicates.
- Each objective streams **`Q_L`, the distribution of its 4★ Starglitter over its first L pulls**
  (`FourStarRefunds`, planned as a deterministic expected table `E(L)`). It is built from:
  - the measured mix (66.5% featured, 5.1% off-banner characters, 28.4% off-banner weapons on
    character banners; 79.9% / 18.4% / 1.7% on weapon banners)
  - the 4★ pity chain, from the banner’s entered or carried state, or its stationary state when unknown
  - the objective's featured trio (a fresh trio per character objective, since future banners'
    4★s are unknown, unless it is linked to the previous one's phase, §1.7), tracked **exactly**:
    each state carries the copies pulled of every unmaxed member, so a featured drop pays 0, 2 or 5
    by the copies its character really has. A linked objective's stream starts from the trio the
    plan left (`trioStart`, a distribution over those states); an unlinked one from its entered levels or the slider
  - on the weapon banner, the current trio among its 4★ characters, by expected ownership that adds
    the featured drops of the latest character objective and of those linked before it
  - the off-banner pool by its **expected** ownership (Poisson) after the 4★s so far, which carries
    over between objectives as an expected drop count
- When 4★s drop depends only on 4★ pity, and what drops (featured or not, which character) only on
  the drops before, so the stream runs the two separately: `Q_L = Σ_n P(n 4★s in L pulls) · D_n`,
  where `D_n` is the refund of the first n 4★s. At a fixed or stationary start, pity and the 4★ guarantee
  are independent. On a return to a banner with entered pity the stream uses their separate
  marginals (§2.6). With entered pity the expected Event drops carried to the next card
  come from the same refund rows. A guaranteed 4★ weapon adds no character copies.
- With slider defaults and unknown pity at t = 1 the expected refund per pull is constant at 0.542 SG/pull (character banner), 0.379 (weapon banner).
- `research/pigeonhole_starglitter.py` shows the effect at t = 0 on a character banner (cumulative
  4★ Starglitter):

| Pulls | Old constant-rate model | With pigeonhole: average | With pigeonhole: worst case |
|---|---|---|---|
| 90 | 7 | 16 | 2 |
| 180 | 13 | 40 | 12 |
| 360 | 27 | 114 | 30 |
| 720 | 53 | 296 | 111 |
| 1260 | 94 | 572 | 282 |

**Worst-case 4★ Starglitter** (feeds "Guaranteed", §2.7). It is a small adversarial DP over the
**whole plan**, not per objective and not a per-pull rate:
- **Fewest 4★s:** one at each hard-pity point (every 10th pull on the character banner, every 9th
  on the weapon banner, shifted by 5★ collisions).
- **Carried state:** the unknown starting 4★ pity and 4★ guarantee on each banner are taken at their
  worst once, at plan start. After that, 4★ pity, guarantee and ownership **carry across objectives**.
  For example, a 4★ delayed by a 5★ at pull 90 must land on pull 91, even if pull 91 belongs to the
  next objective.
- **Cheapest types,** chosen adversarially subject to:
  - the 4★ guarantee chain (a lost 4★ 50/50 forces the next 4★ to be featured)
  - pigeonhole limits: each character is new only once; copies 2–7 and 8+ pay more; the Event
    4★ pool's size (49 by default), 3 featured per objective
- At t = 0 on a character banner, the worst pattern alternates "off-banner new character (0)" with
  "guaranteed featured" until new characters run out. Featured copies cost 0, then 2, then 5 as the
  trio fills.
- The stabilization rule (§1.5 4★ mechanics) is **ignored** in the worst case. Ignoring a
  constraint can only make the worst case worse, so the result is a **conservative bound**: "100%"
  is never shown early, but may appear a little later than the true onset of certainty. If
  per-player data confirms its hard cap (forced weapon after ~20 pulls without one), it can be added
  to tighten the threshold.
- Standard 5★ characters follow the same rule: at t = 0 the worst case gives 0 for the first 8
  losses of the plan (one per standard character), then 10 for copies 2–7 of each, then 25.

The UI shows the expected 4★ refund over 90 pulls on each banner, as a share of their cost, under
the slider (3.7% / 4.9% at t = 0, 10.8% / 7.6% at t = 1), and each Chronicled card shows its own
wish's in Starglitter mode. These previews use the slider and unknown pity. Ownership never
changes who drops, so the mean is the all-C6 refund minus a fixed difference for each unowned
member of a group. The preview caches those differences per banner, pool size and pull count,
then applies the same integer rounding as the plan. Only means use this shortcut.

### 1.6 Turning currency into pulls

`pulls = IF + floor((Primogems + Genesis Crystals) / 160) + floor(Starglitter / 5)`.

- Genesis Crystals convert 1:1 to Primogems before dividing.
- Each source has an include toggle, so a player can see results with or without Genesis Crystals.
- The breakdown shows leftovers, e.g. "95 Primogems left (65 short of the next pull)".
- Direct mode is one "Total pulls" number.
- With Starglitter feedback on, the starting Starglitter remainder (`SG mod 5`) is added to the
  refund pool, so 3 leftover Starglitter plus 2 earned make a pull.
- **Budget cards** (2026-11-24): the budget can come from several cards, such as the pulls on hand
  and a coming version's, each direct or from currency. The budget is the total of the cards
  switched on, so a source can be left out to see the odds without it. The currency of the counted
  cards is converted together, not card by card, so no leftover is lost between them: two cards
  with 100 Primogems left each give a pull between them, and the Starglitter remainder above is
  that of all counted cards. With none on, or only empty "Total pulls" fields, there is no budget;
  a currency card's empty fields count as 0, as they always have.

### 1.7 Chronicled Wish and Lightrace Wish (phase 7, 2026-10-24)

Rules (Fandom "Chronicled Wish" and "Lightrace Wish", HoYoverse Luna VIII wish notice):
- Pulls cost Intertwined Fates. Before pulling, the player picks a **Designated Item** among the
  wish's 5★s (the Chronicled Path). A character makes every 5★ on the wish a character; a weapon
  makes every 5★ a weapon.
- Each 5★ is the Designated Item with **50%**. Any other 5★ gives a Fate Point; at the cap of 1 the
  next 5★ is the Designated Item. Getting it, or changing the designation, resets the Fate Point to
  0, and so does the end of the wish. There is no Capturing Radiance and no separate guarantee.
- 5★ rates: 0.6% base, 1.6% consolidated, a 5★ within 90 pulls, for characters and weapons alike.
  These are the Character Event's figures, so `PITY.chronicled` copies its curve (soft pity from 74,
  +6%). Its soft pity has not been measured on its own. A weapon path's R1 is therefore guaranteed at
  180 pulls, not the Weapon Event's 154.
- Pity has its own counter and carries over to the next Chronicled Wish. Since 6.7 the **Lightrace
  Wish** (same rules) shares it. Neither touches the Event banners' pity.
- Which other 5★ a non-designated pull gives is not published. The model takes it as **uniform over
  the other k − 1 items** of the type (decided 2026-10-24). One target's odds don't depend on it; a
  card with several targets and Starglitter mode do.

Model (`model/chronicled.ts`), one target: the state is (copies obtained, fp). Copy j comes at 5★ j + B, with
B ~ Binomial(j, ½), or Binomial(j − 1, ½) when the objective starts with the Fate Point. Every
weight is a dyadic rational, exact in floating point. The objective always ends with pity 0 and
fp = 0, so the carried state gains only the Chronicled pity (§2.5).

Inputs: the pity, 0–89 (`PlanInput.start.chronicled`, optional, default 0; the UI sends it only when
the plan has a Chronicled card), and Fate Points 0/1 on the first Chronicled card, toward one of its
targets.

**Several targets per card (phase 11, 2026-12-09).** One card wants any number of targets of its
path, up to the wish's 5★ count of that type, each with its own levels. Two cards from one wish
would ignore that a miss on the first can be a copy of the second (the odds then run low, never
high); on one card a miss is one of the other k − 1 items, each with 1/(2(k − 1)), and may be
another target. Research: `research/chronicled_multi_target.py` (exact fractions; k = 2 … 20, up to
five targets of up to 7 copies; it generalizes `chronicled_two_target.py`).
- **Policy: fixed min-E**, as for two weapons (§2.4): before the first 5★ and after each, the move
  with the fewest expected 5★s to finish the card. A finished target is no different from an item
  the card doesn't want, and without a Fate Point the designation can change for free, so the value
  depends only on k and the multiset of copies still needed (`ChronicledPolicy`; its comment has
  the equations). With a Fate Point toward X the move is to keep it (X next, for sure) or give it up,
  designating anew.
- **Findings** (the script, and the engine's tests against an independent value iteration over full
  states): min-E always designates a target needing the most copies. It never gives up a Fate Point
  only to designate the same item again while some 5★ would help no target, which would make the
  5★ count unbounded, so every copy still takes at most two 5★s. With two targets left a Fate Point
  is given up when the other needs at least a threshold y₀(x), x being the copies the Fate Point's
  target needs; with three or more left the choice depends on all their copies.
- **Ties** go to the target needing the most copies, then the first listed, and keeping wins a tie
  with giving up. No exact tie between different moves was found.
- **Giving up can win.** When the wish holds only wanted items (k equal to the targets left) every
  5★ is wanted and min-E may re-designate, as on the weapon banner: k = 2, A×1 + B×1 with a Fate
  Point toward A, keeping takes 2.5 5★s and giving it up 2.25. On larger wishes it gives up only
  when the other target needs many more copies (k = 5: toward a target needing 1 more copy, when
  the other needs 4 or more, saving 0.12 to 0.41 5★s on average, A×1 + B×4 to A×1 + B×7). The gap
  to the per-pull optimum is not measured.

  | Wish k (5★s of the type) | A×1 + B×1 | A×1 + B×1 + C×1 | A×7 + B×7 | Two left: give up toward x when the other needs y |
  |---|---|---|---|---|
  | separate cards | 3 | 4.5 | 21 | — |
  | 2 | 2.2500 | — | 14.3333 | y ≥ x |
  | 3 | 2.6250 | 3.5625 | 17.0400 | x = 1: y ≥ 2; x = 2: y ≥ 4; x = 3: y ≥ 7 |
  | 5 (Dewlit Tranquility) | 2.8125 | 3.9844 | 18.8148 | x = 1: y ≥ 4 |
  | 6 (Ode to the Dawn Breeze) | 2.8500 | 4.0800 | 19.2149 | x = 1: y ≥ 4 |
  | 12 | 2.9318 | 4.3017 | 20.1493 | never |

- **Chain** (`runChronicledChain`): the state is the copies each target still needs (mixed radix),
  fp and the target it is toward; min-E's move is cached per state. Its size is capped by
  `MAX_CHRONICLED_STATES` = 7,776 on ∏(copies + 1): five weapons from none to R5 (6⁵), four
  characters from not owned to C6 (8⁴ = 4,096). Above it the card is an input error
  (`chronicled-size`). The slowest card allowed, four characters to C6, takes about 2.0 s in
  Starglitter mode (§2.9); pull mode stays under 0.1 s.
- **Milestones**: each target's copies in the card's order, then "complete". Progress curves
  (`PlanResult.progress`, `of: 'character' | 'weapon'`): with two targets the order they finish in,
  as for two weapons, giving "only A finished" and "only B finished"; with three or more, "c + 1 of
  them finished" for c = 0 … N − 2, the outcome bar's "j of N characters finished". A Fate Point
  kept toward the target needing fewer copies can make the other's finishing first impossible: such
  a curve is never reached (§2.7).
- **Inputs**: `ChronicledObjective.targets` ({ name, current, target }, in the card's order),
  `banner.toward` (with fp = 1), and `pool.weapons5` beside `pool.characters5` (2–20, default 5).
  The 5★ count of the path's type is read with two or more targets (and on a character path in
  Starglitter mode). Checks: no target (`chronicled-targets`), more targets than the wish's 5★s of
  the type (`pool-targets`), a Fate Point toward no target (`fate-point-toward`), the cap above.
- **Starglitter mode**: another target's copy pays by its level (nothing new, 10 for C1–C6, 25
  beyond C6), and so does a finished target coming again; misses are the wish's other characters
  (§2.6).

**Starglitter mode (phase 8, 2026-11-09).** A Chronicled card asks, in Starglitter mode only (and
since phase 11 with several targets in either mode), how many characters its wish holds: **5★ characters** (the Designated Item among them; character path
only, 2–20) and **4★ characters** (1–99). They default to the 7.2 wish's 5 and 4,
as on Dewlit Tranquility (`CHRONICLED_POOL`), go into share links, and need no code change for a new wish. Examples: Ode to
the Dawn Breeze 6 and 13 (12 on its first run), Heavenlit Prophecy (Lightrace) 5 and 50.
- **Misses.** A weapon-path miss pays 10, exactly. A character-path miss gives one of the other
  `characters5 − 1` 5★ characters uniformly; their copy counts are tracked exactly, as for the
  standard 5★s (`FiveStarPool` of that size), with `round(t · size)` maxed.
- **4★s** (Paimon.moe, research/chronicled_fourstar.py): no featured 4★s and no 4★ guarantee;
  4★ pity as on the Character Event (5.1%, 56.1% on the 9th, certain on the 10th); each 4★ a
  character of the wish's list or a 4★ weapon. The five published wishes give 49.947% characters
  over 4,166,408 4★s (standard error 0.024%), uniform within each list (χ² p from 0.05 to 0.96);
  the model takes the official 50% (2.55% + 2.55% base). Paimon.moe's upload validator checks only 5★ pulls, so the 4★ mix is
  unfiltered.
- **Exact 4★ refunds.** With no guarantee, the 4★s' types are independent, so the refund of n 4★s
  is `D_n = Σ_K P(K | n) · (R_K + 2·(n − K))` with K ~ Binomial(n, ½) list characters and R_K
  the refund of K drops spread uniformly over the list (`ListRefunds`), built a character at a
  time: of k drops on j + 1 characters, the new one gets Binomial(k, 1/(j + 1)). The maxed ones
  join as one block paying 5 a copy. A first version gave each drop its exact value distribution
  but left out the dependence between drops; on a list of 4 that overstates the spread of first
  copies about threefold after ten 4★s, and the simulator measured it as a 0.22 pp bias (z = 7.7)
  at t = 0.
- **Fresh pools.** Each Chronicled objective takes its wish afresh: its other 5★ characters and its
  4★ list start at the slider's share maxed, apart from the standard 5★s, the Event banners' 4★s
  and any other Chronicled card. Copies pulled elsewhere never count toward them.
- **One phase (phase 12, 2026-12-10).** A phase's two Character Event Wishes feature the same
  three 4★ characters (7.2: Valeriy, Charlotte and Rosaria on both). The planner groups its cards
  into phases, runs of cards each joined to the one above (§4.2); a character card is then linked
  to the previous character card on its phase. The engine takes the link as `samePhase` on a
  character objective, to the previous character objective, weapon and Chronicled objectives in
  between not breaking it. On the first character objective it is ignored, with a warning
  (`same-phase-first`), which the planner never sends. Linked objectives share
  one trio, copies included, in the 4★ stream (§1.5), the support walk (§2.7), the simulator (§6)
  and a tracked 4★'s role (§1.8). Off by default, so saved plans and links read as before. Only
  the two character banners share the trio: the weapon banner features 4★ weapons, and its 4★
  characters come from the general pool, which holds every 4★ character from the version after
  their debut (§1.8), the trio included.
  - **Weapon first.** If the phase starts with weapon pulls, the first character objective's
    `trioFromWeapon` names the first weapon objective on that phase. Its off-banner refunds
    use the trio's starting levels. The first character objective receives the estimated copies
    from the weapon pulls by the same Poisson update used between character objectives.
  - **Back to back:** a run of linked character objectives with nothing between them is composed as
    one objective (`linkedRuns`, `mergeRun` in `plan/cost.ts`): one 5★ chain over all their copies
    in order, each priced by the level it brings to its own character, on one unbroken 4★ stream.
    The chain is one already (one banner's pity, guarantee and counter, featured 5★s going to the
    first objective until it completes), so this is as exact as one objective, and the milestones
    are split back by objective.
  - **With another objective between:** where the first ends, the trio's state carries on as a
    **marginal** distribution over the stream's states (`SgContext.trio`), mixed over where its
    pull count ends and independent of the deficit. A weapon objective between them adds the trio
    members its off-banner 4★ characters give: Poisson(r·L) of them over its L pulls, with
    r = `offCharacter` × 3 / 49 per pull, each to a member at random. Deficit and trio both grow
    with the first objective's pulls, which the marginal leaves out: 0.30 pp low in both plans
    measured, outside the budget (table below). Given an independent run's trio, the simulator matches the marginal
    within 0.1 pp, so the whole gap is that correlation. Carrying the trio jointly would take up to
    120 refund streams per linked objective.
- **Overlapping objectives (known limit).** Apart from linked phases, the curves assume the plan's
  objectives share no characters: each unlinked character objective features its own three 4★s,
  each Chronicled card is on its own wish, and no target is a standard 5★ or on another card's
  wish. (The weapon banner giving the current trio is modeled, §1.5, and validated: C6 + R5.)
  Objectives don't name their wish, so those overlaps are not modeled, and the 0.2 pp budget (§6)
  holds only without them. Targets of one type from one wish belong on one card (phase 11), which
  models them together; a character card and a weapon card on one wish then overlap only through
  its 4★ list. Real plans overlap often: a character and their signature weapon can be two cards
  on one wish, and wishes hold standard 5★s (Jean, Diluc and Mona on the Mondstadt wish).
  With an overlap the curves can be off by several points either way. Measured with the overlap simulated
  (`SimOptions` in `sim/reference.ts`, where every target's copies carry across the plan; "Known
  limit: overlapping objectives" in `reference.validate.ts`, scale 1):

  | Overlap | t | Curve |
  | --- | --- | --- |
  | Two Chronicled C0 cards on one wish (5 and 4) | 1, ¾ | 2.7 pp high |
  | the same | ½ | 1.3 pp low |
  | the same, on a wish of 2 characters | 1 | 11.0 pp high |
  | Two Chronicled C6 cards on one wish (5 and 4) | 0 | 7.2 pp low |
  | A card of C0 + C0, then a third character's C0 on its own card, on one wish (5 and 4) | ½ | 2.7 pp high |
  | C1, R1, then C0 linked to the C1's phase (scale 10) | ¼ | 0.30 pp low |
  | C2, Chronicled C0, then C0 linked to the C2's phase (scale 10) | 0 | 0.30 pp low |
  | R5 then C6 on one phase, counting the weapon banner's off-banner copies | 0 | 0.16 pp high |
  | C0, then a Chronicled C0 that is a standard 5★ (Keqing) | 1 | 1.4 pp high |

  Before phase 12, C6 then C6 on one phase read 4.7 pp low; linked, back to back, it is within the
  budget. Impossible and Guaranteed hold with overlaps (§2.7), and no simulated run falls outside
  them. Settling the rest would take new inputs: the wish of each card (a standard 5★ target would
  still need its name).
- **Support (§2.7).** The support allows for what the curves leave out: any other character
  target may be a member of the standard 5★s (Keqing was featured on an Event Wish) or of a wish's
  other characters, and the slider's share covers the non-target members. The best case lets lost
  50/50s and misses land on one character, which may be another objective's target, owned at its
  starting level before that objective and at its target after, and credits a later target's own
  copies with the copies those may have given it. The worst case puts every other character target
  in each pool, unowned, in place of a non-target member: Navia then Clorinde on Dewlit Tranquility
  at t = 1 may miss to Clorinde for 0, so Navia is Guaranteed from 174 fates, not 169. Both stay
  sound; the best case is exact when only one of losses and misses happens and no target can be one.

### 1.8 4★ copies along the way (phase 9, 2026-11-10)

The player names a 4★ character or weapon. The app then shows how many copies of it the plan's own
pulls are expected to give, both within N pulls (read at the budget and the gold line) and by the
plan's end, with a breakdown by objective. It is a by-product of the 5★ plan: nothing here pulls for
the 4★ itself, which is a 4★ target (§1.9).

**Roles.** On each objective's banner the item has one role, set on its card:

| Banner | Featured | Off-banner | One item per pull (model, 7.2 pools) |
|---|---|---|---|
| Character Event | one of the 3 featured characters | another 4★ character (46 off-banner), or a standard 4★ weapon (18) | featured 2.889% · character 0.0143% · weapon 0.204% |
| Weapon Event | one of the 5 featured weapons | any 4★ character (49), or a standard 4★ weapon not featured (13–16) | featured 2.365% · character 0.0552% · weapon ≈ 0.018% |
| Chronicled / Lightrace | — (no featured 4★s) | in the wish's 4★ list: half the 4★s are its characters, half 4★ weapons | 13.0% × ½ / list size |

- The 4★ chain is §1.5's, with 5★ priority: P(5★) = r₅(p₅ + 1), else P(4★) = r₄(p₄ + 1), then the
  4★ 50/50 (75/25 on the weapon banner) with its guarantee. The rates above are long-run rates per
  pull with 5★ collisions included (`research/fourstar_copies.mjs`).
- **Featured:** uniform over the 3 featured characters or the 5 featured weapons.
- **Off-banner:** a character with the measured share (`FOUR_STAR.offCharacter`), else a weapon,
  then uniform over that type's pool:
  - characters: `EVENT_POOL` (§1.5), i.e. 46 off-banner on the character banner and all 49 on the
    weapon banner
  - weapons: the 18 standard 4★ weapons on the character banner. On the weapon banner, the standard
    weapons not featured there: 13–16 on 6.1–7.1 banners. The model takes 14, the median; the
    range moves one item's rate by ±0.002% per pull.
- **Which 4★s drop off-banner:**
  - every 4★ character, from the version after its debut
  - standard 4★ weapons, always
  - limited 4★ weapons (weapon-banner exclusives) only when featured

  So whether a weapon drops off-banner is a property of the weapon, not of each objective: off-banner
  on one Event Wish and None on another can't happen. The planner keeps it once per weapon (§4.2).
  A character can have both, but only in that order: None up to some phase, Off-banner from the next
  one on, and never None again. Measured on Paimon.moe's character banners, 2.0 to 7.1 (2026-12-22),
  as a rate relative to a typical off-banner character's:
  - the 20 characters who debuted in a first phase since 2.1, on that version's second phase: 0.02 or
    less for 18, 0.13 for Kachina and 0.26 for Ororon (probably pulls credited to the wrong phase)
  - every character on the later versions' banners that didn't feature it: 0.75 or more in all 2,070
    cases, so none left the pool

  A version has two phases, so once featured it can be None for one more phase at most.

  The planner keeps to that order whatever is set, moved or loaded (§4.2). The engine doesn't check it.
- **Chronicled:** the item drops only on a card whose wish lists it, at ½ / list size of each 4★
  (`CHRONICLED_POOL`, plus a 4★ weapon count for a tracked weapon). All eight wishes so far (4.5 to
  7.2, the Lightrace Wish included) list all 18 standard 4★ weapons, with 0 to 5 of the region's
  limited ones: 18 to 23 in all, 23 on 7.2's. So a standard weapon is in every wish's list, and only
  a limited one or a character asks (2026-12-22; the notices' lists, and Paimon.moe's drops for 4.5
  and 5.3). The rules let a later wish's items change, so check its notice.
- A phase's two Character Event Wishes share the featured three, so the item is featured on both
  cards. On the phase of an earlier character card (phase 12, §1.7), a character card takes the
  previous one's role whatever is set on it, and counts once toward its 3 featured
  (`characterPhaseLinks` in the planner, `phaseLinks` in the engine).

**Checked against Paimon.moe** (`research/fourstar_items.py`; data as of 2026-10-19, 18 character
and 17 weapon banners from 6.1 to 7.1):
- **Featured rates:** one featured 4★ character drops at 2.859–2.911% per pull (model 2.889%), one
  featured weapon at 2.360–2.383% (model 2.365%).
- **Uniformity:** featured items are equally likely on every character banner (χ² p ≥ 0.07) and on
  all weapon banners but one (p < 0.01).
- **Off-banner pools:**
  - Character banner: 18 weapons, uniform, 0.206% each; 42 → 45 characters (6.1 → 7.1), about
    0.0145% each.
  - Weapon banner: 44 → 48 characters (every 4★ character, the character banner's three
    included), 0.057–0.062% each.
  - Items featured on an adjacent banner carry pulls credited to the wrong phase. Without them, the
    pools are uniform.
- **Debut rule:** Jahoda (6.2), Illuga (6.3), Prune (6.6) and Alyosha (7.0) dropped off-banner at
  0.00–0.01× a typical character during their debut version, on its weapon banners and its other
  character phase. From the next version they dropped at 0.92–1.16×.
- **Audit (phase 9a, 2026-11-10).** The rate of one featured item agrees with the model, but its two
  factors don't. Pooled over the same banners, with standard errors from their spread:
  - **Counting.** Paimon.moe's client (`src/functions/wish.js`) puts every pull and every 4★ of a
    banner in `total.all` and `total.rare`. The unfinished intervals it drops bias only its per-pity
    4★ rates (phase 8 notes), not 4★ per pull.
  - **4★ per pull** is 13.054% ± 0.007 (character) and 14.831% ± 0.006 (weapon). The engine's
    collision rule, (1 − r₅)·r₄, gives 13.002% and 14.778%, low by 0.052 points on both.
    min(r₄, 1 − r₅) gives 13.057% and 14.857%, which fits the character banner but is 0.026 high on
    the weapon banner. Neither rule explains both.
  - **The 4★ 50/50 is fair.** Guaranteed drops are 49.93% of featured ones (model 50%) and 24.72% on
    the weapon banner (model 25%). The featured share, 66.44% (model 2/3) and 79.90% (model 4/5), is
    low because 0.38% and 0.35% of 4★s are off-banner drops with no guaranteed drop after them on
    the same banner's record: pulls credited to the wrong phase, and guarantees carried past an
    upload's end.
  - **One featured item per pull**, the figure this feature shows, is 2.891% and 2.370% in the data.
    The engine's rule gives 2.889% and 2.365%; min(r₄, 1 − r₅) gives 2.902% and 2.377%.
  - **Decision:** the engine's rule stays. It is closer on the figure shown, on both banners. A
    switch would change Starglitter mode's refunds too, and the data doesn't single out a rule (the
    lesson of §1.2). `research/fourstar_items.py` reruns the audit.

**What it shows:**
- **E[copies within N pulls]**, for N from 0 to the plan's last guarantee. It counts only pulls
  made: the plan stops when its last objective completes, so the curve flattens at the plan-end
  value.
- **Raw copies.** A copy past C6 or R5 still counts; capping needs the distribution (Later).
- **Starglitter mode** shows the plan-end values only. They don't depend on how pulls are funded. At
  a fates budget the value would need the pulls made, which the cost domain doesn't track.
- **4★ start state:** each banner's 4★ pity (0–10, or 0–9 on the weapon banner) and 4★ guarantee
  are optional inputs. The top value is the count after a 5★ takes the pull a 4★ was due on, and
  stands for any count past it: from it, as from one below, a 4★ is certain on the next pull that
  isn't a 5★.
  - Known, they apply to both Starglitter and tracked copies. They move a C0 run by up to
    0.30 copies early on and by 0.17 at its end.
  - Unknown, the prior is the joint chain's long-run 4★ state given the entered 5★ pity: just after
    a 5★, a pushed 4★ is likely. Starglitter mode uses the 4★-only stationary state instead, and so
    does the simulator when no 4★ is tracked.

Reference values (`research/fourstar_copies.mjs`, exact; pity 0, counter 1, 4★ state unknown; one
featured item):

| Objective | E[copies] by its end |
|---|---|
| Character, not owned → C0 | 2.700 (2.865 with 4★ pity 9 and the 4★ guarantee) |
| Character → C2 (3 copies) | 7.854 |
| Character → C6 (7 copies) | 18.340 |
| Weapon R1 | 2.046 |
| Weapon R5 | 10.230 |

From 5★ pity 0 with the 4★ state unknown, these are exactly the long-run rate × E[pulls]
(renewal–reward: every 5★ interval starts from the state just after a 5★, and the objective ends on
a 5★ drawn independently of the 4★s). Within N they differ from it by up to 0.027 copies.

### 1.9 4★ targets (phase 13, designed 2026-12-22, built 2026-12-23)

A wish card can also want a 4★, up to a level (C0–C6, R1–R5), and the plan then pulls for it. The
target belongs to the card, not to a card of its own, since both wants share the same pulls. The 5★
can be switched off, for a card that wants only the 4★. The 4★ is a tracked one (§1.8) with a target
added, so it keeps its name, its type, its role on each card and its place on the 4★ tab. A card
takes several, up to what its wish features (three characters, five weapons), or any number in a
Chronicled Wish's list, within the tracked 4★s' limit of eight.

**What it means:**
- **A card is done when everything on it is.** On one wish there is nothing to decide between pulls,
  so "the 5★ first" and "the 4★ first" are the same pulls, and the card needs no order.
- **Every copy from the plan counts**, on any wish and by the item's role there (§1.8), on top of the
  level entered as its current one.
- **A 4★ milestone on the card is reached once the cards before it are done** and the copies are
  there. A copy that came on an earlier card counts from the moment this card starts. So every
  milestone of a card implies the cards before it, as today, which "assume it reached" needs
  (§2.12). The 4★ tab counts each copy when it comes.
- A target already met when its card starts takes no pulls. On a card without a 5★, the card then
  takes none.

**Where a 4★ can be a target:**
- **On an Event Wish, only where it is featured.** Off-banner, one 4★ character takes about 7,000
  pulls a copy on the character banner and 1,800 on the weapon banner, so such a target is almost
  surely a mistake. The DP takes any share; only the input check stops it.
- **On a Chronicled Wish, where it is in the list.** The wish features no 4★s, but its lists are
  short: one of 4 characters takes 61 pulls a copy, one of 23 weapons 354. With a target in the plan
  the list must be as long as the tracked 4★s in it (`pool-four-stars`): one pull's 4★ is split among
  them, and shares past a whole would add up to more than every path.

**Its place in a phase.** Character cards on one phase feature the same 4★s, so the target belongs on
the phase's last one: the later 5★'s pulls then bring copies too. On an earlier card, the pulls made
for the 4★ after that card's 5★ can only waste a later card's featured 5★. Example, C0 and C0 on one
phase with a featured 4★ to C6:

| Target on | Average pulls, whole plan | Done within 300 |
|---|---|---|
| the first card | 300.5 | 52.4% |
| the last card | 258.3 | 75.5% |

**5★s once the card's 5★s are done.** Pulling for the 4★ goes on past them, and those 5★s still move
the pity, the guarantee and the Radiance counter, which later cards start from:
- **Character Event:** the outcome chain runs on. A featured copy past the target counts for nothing.
- **Weapon Event:** the course is cancelled. Nothing more is wanted, and without a course the next
  5★ is guaranteed featured more often for the cards after it: 20% in the long run, against 15.4%
  with one. A card with only a 4★ target sets no course either.
- **Chronicled:** only the pity. A later card starts without a Fate Point (§1.4).
- Two weapons, or a Chronicled card's several targets, keep following min-E (§2.4, §1.7).

**Never guaranteed.** The 4★ guarantee promises one of the featured 4★s, not this one. So a target's
copies, its card's completion and every milestone after it have no "Guaranteed from". The card's own
5★ copies keep theirs, unless an earlier card has a target.

Reference values (`research/fourstar_target.mjs`, exact but for a cut tail below 10⁻¹³; 5★ pity 0,
4★ pity 0, no guarantees; the 4★ alone):

| Target | Mean | 50% | 90% | 99% | 99.9% |
|---|---|---|---|---|---|
| Featured character, first copy | 34.5 | 26 | 73 | 141 | 209 |
| Featured character, C6 (7 copies) | 242.2 | 232 | 347 | 466 | 570 |
| Featured weapon, first copy | 42.2 | 30 | 93 | 182 | 272 |
| Featured weapon, R5 | 211.3 | 199 | 328 | 468 | 592 |
| Chronicled, one of 4 characters, first copy | 61.4 | 44 | 137 | 271 | 405 |
| Chronicled, one of 4 characters, C6 | 430.6 | 411 | 636 | 871 | 1,073 |

A character C0 on the same card (counter 1) barely adds to the C6: 242.9 on average.

**What must not be left out** (each measured, against a simulation where given):
- **The 5★ state it ends in.** After C0 + C6 on one card, the next card's C0 is done after 300.5 pulls
  on average (simulated: 300.4). Starting that card from pity 0 without a guarantee, as every
  objective does today (§1.4), gives 331.7.
- **Copies from other wishes.** A character C6, then the weapon wish until R5 of a featured standard
  4★ weapon, which also drops off-banner on the character banner:

  | | Average pulls | Within 800 | Within 1,000 |
  |---|---|---|---|
  | Counting the earlier copies | 791.5 | 54.13% | 94.41% |
  | Ignoring them | 846.1 | 37.26% | 87.73% |
  | Simulated (100,000 runs) | 790.5 ± 0.4 | 54.33% ± 0.16 | 94.51% ± 0.07 |

  An earlier card's average gift to one 4★: a character C0 0.19 and a C6 1.29 copies of a standard
  weapon, a weapon R5 0.24 of a character, a Chronicled C0 1.46 of a listed character (one of 4)
  and 0.25 of a listed weapon (one of 23).

**Not covered:**
- **Starglitter mode.** Its 4★ refunds are drawn given the pull count (§1.5), as if the 4★s had no
  say in when the pulls stop. A target stops on one, so the mode needs its own design. Until then a
  plan can't have both, and the planner says so.
- **Targets too large to work out in some seconds**, such as three C6 on one card and another card
  after it: an input error (§2.13).
- **More than one R5** of a 4★ weapon: the target is a level.
- **Two targets for one 4★**, such as C2 now and C6 on a rerun.

---

## 2. Probability engine (`src/lib/engine/`, pure TypeScript, no Svelte imports)

### 2.1 Core idea: split timing from outcomes

On a given banner, the pulls between 5★s are independent and identically distributed (the first one
is shifted by the starting pity). They do not depend on which 5★ drops. What each 5★ is depends only
on the small outcome state (g, c, fp, chart, copies). So for a milestone *m*:

```
P(m reached by N pulls) = Σ_n P(N_m = n) · P(T_n ≤ N)
```

`N_m` is the number of 5★s needed, from a tiny Markov chain stepped once per 5★. `T_n` is the pull
count of the n-th 5★, the n-fold convolution of `f_b`. This is far cheaper than a pull-by-pull DP over
(pity × state × copies): one char state is 90 × 2 × 4 × 8 values, and pull-by-pull runs over
thousands of pulls.

### 2.2 Outcome chains (once per 5★)

- **Character objective** `copiesNeeded = target − current` (C-levels mapped to copies: not owned = 0,
  C0 = 1 … C6 = 7). State (g, c, k). Absorbs when k = copiesNeeded. Records `P_m(n | s)`, the
  probability that milestone *m* (the k-th copy) is first reached at 5★ number n. Also records the
  joint `P_end(n, c' | s)` for chaining.
- **Weapon objective** with primary A (targets R1–R5 from the current refinement) and optional
  secondary B. State (a, b, fp, chart, g) under the min-E policy (§2.4). Milestones are "A
  +k-th copy" and "B +k-th copy", plus "objective complete" when B is present. Within a two-weapon
  objective, milestones can finish in any order. So the chain also records the order the two
  weapons finish in, as four curves (A first, then B; B first, then A). They give P(either weapon
  finished) and P(only A, or only B, finished) as sums and differences that stay precise in both
  tails, with exact zeros from the support analysis (`PlanResult.progress`).
- **Chronicled objective** (§1.7): one or more targets of one path, characters (C-levels as above)
  or weapons (R-levels). State: the copies each target still needs, fp and the target it is toward,
  under min-E (§1.7). Its intervals come from the Chronicled pity, and its single end state has
  fp = 0. With several targets it records progress curves as two weapons do: the order two targets
  finish in, or with three or more how many are finished.
- With Starglitter on, the character chain **branches on ownership** of standard 5★ characters.
  - State: a **copy-count histogram**, i.e. how many of the 8 standard characters are at 0, 1, …, 7,
    or 8+ copies.
  - A loss lands on a character uniformly at random, so it is new with probability (#at 0)/8 and
    pays v₀ = 0. It is a C1–C6 duplicate with probability (#at 1–7)/8, paying v₀ = 10, and beyond C6
    otherwise, paying v₀ = 25.
  - Each branch pays `(1 − t)·v₀ + 25t` **exactly**. No expected value is credited.
  - The histogram is carried between objectives (§2.5). Plans have few losses (under ~20), so it
    takes few values.
- The 5★ Starglitter so far is then a function of the state (target copies, histogram, weapons
  pulled), so it needs no separate dimension.

### 2.3 Per-objective pull distributions (Horner evaluation)

For start state *s* (pity *p* plus outcome state), the pull pmf of milestone *m* is
`L_m|s = f^(p) ∗ Σ_n P_m(n|s) · f^{∗(n−1)}`. It is computed with Horner's rule, so no convolution
powers are stored:

```
acc ← P_m(n_max|s) · A
for n = n_max−1 … 1:  acc ← f ∗ acc + P_m(n|s) · A        (A = incoming offset ∗ f^(p))
```

Each step convolves with a 77- or 90-tap kernel. **No truncation**: arrays are sized to the exact
maximum support, so tails are never dropped.

_Implemented_ (`plan/compose.ts`) in the equivalent forward form: `B_1 = A ∗ first`,
`B_n = B_{n−1} ∗ f`, and every milestone and end state accumulates `Σ_n P(n)·B_n` from the same
sequence. It is the same sums of non-negative products with no stored powers, but one pass serves all
milestones of an objective instead of one Horner pass each.

### 2.4 Fate Point strategy: fixed min-E

A single-weapon objective is trivial: always chart the target. With **both weapons wanted**, every
objective follows one fixed policy, **min-E**: the one with the fewest expected 5★s to finish the
objective, solved by value iteration over (a, b, fp, chart, g) (≤ 288 states, a few ms). It decides
**before the objective's first pull** and again **after every 5★**, and never changes course between
5★s. Its rules (`explainMinE`, shown on the weapon card and the Methodology page; thresholds read
from the solved policy, here up to 5 copies each):

- Without a Fate Point, chart the weapon you need more copies of (when tied, keep the current chart).
- Once one weapon is complete, chart the other.
- With a Fate Point toward a weapon that needs 1 more copy: give it up.
- … needs 2 more copies: give it up if the other weapon needs at least 3 more (2 when the next 5★ is
  guaranteed featured).
- … needs 3 more copies: give it up if the other needs at least 5 more (2 when guaranteed).
- … needs 4 or 5 more copies: give it up only when the next 5★ is guaranteed featured and the other
  needs at least 3 more copies.
- Otherwise keep a Fate Point toward a weapon you still need.
- When you give up a Fate Point, chart the weapon you need more copies of (when tied, the same one
  again). On a tie the two charts are mirror images, with the same odds for the objective as a whole,
  so the tie-break only moves the odds of each weapon. It switched to the other weapon until
  2026-12-03.

**Giving up a Fate Point can be correct.** Example: A ×1 and B ×1, Fate Point toward A, no
guarantee (the player already pulled B once on this banner and wants one more of each):
- Keeping it makes the next 5★ a sure A, but nothing more. Giving it up and charting A again adds
  upside: B (37.5%) is also wanted, and pulling it creates a fresh Fate Point toward A. P(done within
  two 5★s) rises from 37.5% to 51.6%.
- On average giving up needs 2.5625 5★s, keeping 2.625: **136.454 vs 139.782 pulls** (× μ = 53.2504).
  min-E gives it up.
- The cost is the tail: a 7.8% chance of needing a fourth 5★, where keeping finishes within three.
  Guaranteed from 308 pulls instead of 231.
- With one target weapon the other featured weapon is worthless, so giving up a Fate Point can only
  hurt.

**Re-charting the same weapon can be correct too.** Cancelling the course and charting the same
weapon again also gives up the Fate Point. With the guarantee, that turns a sure copy of A into a
50/50 between A and B, both wanted, and B leaves a fresh Fate Point toward A. Example: A ×3 and
B ×2, Fate Point toward A, guaranteed: re-charting A needs 5.893 more 5★s on average, keeping
5.949, charting B 6.039. min-E chooses among all three moves (keep, chart the other weapon,
re-chart the same one). An earlier version left out the third, which cost up to 0.078 5★s on
average (A×3 + B×4 with a Fate Point toward B, guaranteed) and 0.40 pp of the gap below
(A×2 + B×3 without a Fate Point).

**The optimum for a fixed budget depends on the budget.** The game allows changing the course, or
cancelling and re-charting it, **before any pull**. So the true optimum for a budget is a DP over
(state × pity × remaining pulls) with a decision before every pull
(`research/fate_point_switch_timing.py`). A tight budget only "sees" the quick-finish chance, an
ample one only "sees" the tail. In the example the optimum keeps the Fate Point while about 131 or
more pulls remain, then gives it up:

| Budget | Per-pull optimum | Keep throughout | min-E (give up now) |
|---|---|---|---|
| 137 | 60.7121% | 51.9157% | 60.5870% |
| 160 | 72.9306% | 67.6470% | 72.0943% |
| 193 | 84.8189% | 83.2422% | 83.5265% |
| 206 | 99.5452% | 99.5452% | 95.0288% |

**Gap from min-E to the per-pull optimum** (tested grid: a ≤ 2, b ≤ 3; starts without a Fate Point
at g = 0 and g = 1, with a Fate Point toward A at g = 0 and g = 1, with one toward B at g = 0; pity
0; every budget up to 2 × 77 × (a + b); `plan/weapon.test.ts`):

| Start | Largest gap |
|---|---|
| A×1 + B×1, Fate Point, g = 0 | **4.516 pp** at 206 pulls |
| A×2 + B×1, Fate Point toward A, g = 1 | 1.803 pp at 272 |
| A×2 + B×3, Fate Point toward A, g = 0 | 0.730 pp at 470 |
| A×1 + B×2 with a Fate Point toward A, A×2 + B×1 with one toward B (g = 0) | 0.649 pp |
| A×1 + B×2 or A×2 + B×1, no Fate Point, g = 0 | 0.356 pp |
| A×1 + B×1 without a Fate Point, or with one and g = 1 | 0 |
| every other start | ≤ 0.28 pp (0 for five of them) |

min-E never exceeds the optimum (smallest difference −2.6 × 10⁻¹⁵, rounding). Outside A×1 + B×1
with a Fate Point and no guarantee the gap is ≤ 1.81 pp. It is non-zero only when the player wants
**at least three featured weapons from one banner**, counting any already pulled on it (a Fate
Point without the guarantee means one was). With two or fewer, min-E is the per-pull optimum on the
grid, so the best move does not depend on the budget.

**Decision (2026-10-24): fixed min-E, no budget-dependent strategy.** v1 first shipped switch
timing: the player picked "give up the Fate Point (or switch charts): never, now, or if no 5★ by
pity k", with the best k for the budget recommended, then min-E after the first 5★ (within 0.52 pp
of the optimum on the grid). It was removed:
- It was hard to understand: the right move changed with the budget, and a pity threshold had to be
  explained on the card.
- It added complexity throughout: a split first interval and its own kernel and thresholds per
  candidate, a recommendation pass at the budget, and sticky choice state.
- It only matters with three or more featured weapons from one banner. Players chasing that many
  top up rather than hold a fixed budget, so the fewest pulls on average is the right target.

The budget is therefore not an engine input: curves, flags and the strategy shown never depend on
it. A per-pull optimal policy (v1.x) is not planned, since it would bring the budget dependence back.

### 2.5 Sequential composition across objectives

Objectives run in plan order from one shared budget. Pulling on an objective stops the moment it
completes, and the next objective starts on the very next pull. That is the single-pull assumption:
no 10-pull overshoot. Keep an **offset distribution**
`O_i(t, κ)`: the probability that objective *i* starts after *t* pulls with carried state κ.
- **Carried state** is the character state (pity, g, c), the weapon state (pity, g) and the
  Chronicled pity. After the first objective on a banner only *c* varies, so with Starglitter off
  |κ| ≤ 4. Each kernel reads its own banner's part and passes the rest through.
- **With Starglitter on,** the offsets are over Starglitter, each split by its funding headroom
  (§2.6), and the standard 5★s that earlier losses own travel beside them as a marginal
  distribution. Neither adds carried states.
- The benchmark plans in §2.9 include long Starglitter plans, to keep this growth honest.

```
milestone m of objective i:   R_m = Σ_κ O_i(·, κ) ∗ L_m|κ        → prefix sums = P,  suffix sums = Q
next offset:                  O_{i+1}(·, κ') = Σ_κ O_i(·, κ) ∗ L_end,κ'|κ
```

The Horner pass in §2.3 takes `O_i ∗ f^(p)` directly as its `A`, so each milestone costs about
`n_max × len × 90` multiply-adds. A typical plan is a few million operations, well under 100 ms.

**Cache** kernels per (objective spec, start state), so editing objective 3 does not recompute
objectives 1–2.

**Interface boundary for 4★ targets:** the composer only needs, per objective, a function
`(carried state) → { milestone pmfs, joint end-state pmf }` over pulls. Phase 13's design (§2.13)
keeps the two points below, which were in the contract from day one, but composes wish by wish: a
target can leave two wishes at a non-zero pity at once, and one κ for all of them would hold every
pair.
- **Non-zero 5★ pity in κ.** A 4★ target doesn't end on a 5★.
- **Infinite support.** A *specific* featured 4★ can be dodged forever, because the 4★ guarantee
  only promises *one of* the three. So its completion has no finite maximum and is never
  guaranteed. Kernels therefore return pmfs up to an evaluation horizon plus an exactly tracked
  **residual tail mass** (folded into q), and a `guaranteedFrom` that may be ∞.

v1's 5★ kernels have finite support and zero residual, so they are the trivial case of this
contract. "No truncation" (§2.3) then means: no *silent* truncation.

### 2.6 Starglitter mode (cost domain)

Work in whole Starglitter: every refund is an integer, so thresholds are exact.
- **Budget:** `W = 5·F + leftover`, where F is the fates from enabled sources and the leftover is
  the starting Starglitter remainder (§1.6). Curves are in fates: a requirement R needs
  `F = max(0, ⌈(R − leftover) / 5⌉)`.
- **5★ refunds** are known exactly per chain branch (§2.2). **A 5★'s own Starglitter never pays for
  that 5★.** It arrives after the pull, so it can only fund later pulls: later milestones and later
  objectives.

**Funding requirement, not final net cost.** Starglitter can only be spent after it arrives. So a
milestone is affordable iff the budget covers what is needed at *every* pull, not just the net cost
at the end.
- **Checkpoints:** between 5★s the requirement only rises (each pull costs 5 and refunds at most 5),
  so only the 5★ pulls need checking.
- **Requirement at each 5★:** `D_i = 5·j_i − (4★ refunds before j_i) − (5★ refunds before it)` is
  the Starglitter needed to make the i-th 5★ pull. Milestone n needs `R_n = max_{i ≤ n} D_i`.
- **Pinned test (the review's example):** character pity 73, guaranteed, C0 → C1, t = 0, 1 fate,
  no leftover Starglitter. The copy's 10 Starglitter arrives only after the pull, so exactly one
  pull is affordable and P = **6.6%**. Counting the finishing reward would wrongly give 33.6%.

**Composition** (`plan/cost.ts`), per objective and carried state κ (§2.5):
- The offset carried between objectives is the **deficit** so far, `O = 5·pulls − refunds
  received`, split by its **headroom** H: `O + H` is the requirement so far, or `O + 5` where that
  is larger (below). Per κ it is a joint distribution of (O, H), kept as a distribution of O per H
  (`OffsetEntry.headroom`).
- Within an objective, each kernel branch steps the pull distribution `B_n` of its n-th 5★ exactly
  as in pull mode. `B_n` is mapped to the local deficit through the 4★ table: a 5★ at local pull J
  had `L = J − 1 − (n − 1)·c` pulls that could drop a 4★. A 5★ pull carries no 4★ but pushes a due
  one to the next pull, so it loses only part of a pull: `c ≈ 0.291` (character banner), `0.307`
  (weapon banner), from the stationary 4★ chain (`fiveStarPullLoss`). Fractional L interpolates
  two rows of Q.
- For an entered 4★ start the first 5★ uses the actual pre-drop pity distribution for its loss
  in the formula above. The first short interval after it starts from the state just after that
  5★ and includes only the following non-5★ pulls. This preserves a due 4★ bumped by the 5★.
  Later gaps use the usual correction. To carry pity between objectives, advance the 4★ state
  over each 5★ interval on that banner, then mix over the count of 5★s at completion.
- 5★ refunds before the n-th 5★ follow from n. Target copies are known per milestone. A character
  objective's losses number `n − 1 − (copies so far)`, and their refunds come from
  `FiveStarPool`: the copy counts of the unmaxed standard 5★s, tracked exactly given the plan's
  earlier losses. Those are carried between objectives as a **marginal** distribution.
- A Chronicled objective (§1.7) works the same way on its own pity. Its misses number
  `n − 1 − (copies so far)` and come from its wish's own `FiveStarPool`, fresh for the objective; a
  weapon path pays 10 for every 5★. Its 4★ table is the wish's, exact. Nothing about the wish
  carries to the next objective but the Chronicled pity.
  - With several targets on a character path, `chronicledRefunds` walks the chain with each
    target's level (kept up to beyond C6) and records, before each curve's 5★, the targets' known
    refunds so far S, the misses so far and the 5★ before (for the headroom). Another target's copy
    pays by its level, and so does a finished target coming again (25 beyond C6). The miss
    refunds come from the pool by the miss count, as with one target.
  - Misses are priced up to `maxMisses`, the most any record has: every copy takes at most two
    5★s, so at most one miss per copy. Bounding it by the records instead of the 5★ count took four
    characters to C6 on a wish of 20 from 5.5 s to 2.4 s.
- Linked character objectives back to back (§1.7) are one objective here (`mergeRun`): its copies'
  refunds come from each copy's own level (`levels`), and its curves split back by objective
  (`curveCount`). The stage cache keys them joined with `+`; a linked objective's key ends in `~`.
  Every other objective ends by leaving the trio's state for a linked one after it: on the
  character banner the stream's trio states given its 4★ count (`trioAfter`), on the weapon banner
  §1.7's Poisson update, both mixed over where its pull count ends. It is worked out only when an
  objective follows and the trio has at least one member below C6. A weapon starting a trio
  includes its group and starting levels in its stage cache key.
- **One step of headroom within an objective.** The last checkpoint dominates unless the last 5★
  interval is short. For intervals of at most 15 pulls the requirement is
  `D_{n−1} + max(0, Δ − h)`, where h is the previous 5★'s refund and Δ the net cost of the interval
  (5 per pull minus its 4★ refunds, so Δ ≥ 0). The previous 5★ was either a loss (weighted by the
  outcome chain) or a known target copy. Headroom from two refunds back is ignored. This gives each
  milestone a **local requirement** r, counted from the deficit the objective starts at.
- **Headroom across objectives.** A milestone with local requirement r needs `O + max(H, r)`:
  never less than the requirement the objective started from. The objective's end leaves
  `H' = e + max(0, H − r)` and `O' = O + max(H, r) − H'`, where r is the completing milestone's and
  e what its last 5★ leaves: that 5★'s refund (10 for a weapon or a constellation, 0 for a new
  character), plus `h − Δ` where a short last interval cost less than the refund h before it (then
  r is `D_{n−1}`). The end states are built from the completing milestone's own parts, so their
  `O + H` sums to its curve wherever H' is at least 5: always after a weapon or a constellation,
  whose refund is 10. The last objective's are left out until an objective follows it.
- **H is at least 5:** an objective's first pull needs 5 more than the deficit, whatever came
  before, so a carried `O + H` is the requirement so far or `O + 5`, whichever is larger. A
  guaranteed C0 from pity 89 costs 5 and refunds nothing: it carries O = 5 and H = 5, so 10,
  against a requirement of 5. Every later requirement is then at least `O + 5`, though the model's
  r can fall below 5 (the 4★ table's tails, or a short last interval after a large refund), and an
  end state where it does keeps the difference as headroom: with a miss and then two target
  weapons in three pulls, 15 spent and 30 refunded, it carries a deficit of −15 and headroom 20.
- Milestones convolve the offsets' total with the part of r at or above the largest H carried in,
  in one product; below it, each H class moves by `max(H, r)` for each value of r. Terms of this
  bookkeeping under 10⁻²² are dropped, and so are the carried deficits' entries under 10⁻²² at
  either end. Headroom classes under 10⁻¹⁶ merge down into the nearest heavier lower class,
  keeping their `O + H` (a higher deficit, less headroom), so later requirements can only rise.
  r's faint tails would otherwise start a class for each value. Over the tests' plans and §2.9's
  benchmarks this moves at most 4 × 10⁻¹⁴ of probability in a plan, far below the 10⁻¹² floor
  (§2.8).
- Offsets and local requirements are convolved; products above 4 × 10⁶ terms use the FFT (§2.8).

**Documented approximations** (Starglitter mode only):
- The off-banner 4★ pool pays by its expected ownership after the 4★s so far, carried between
  objectives as an expected drop count; on the weapon banner the current trio's three pay by
  theirs, which adds the phase's featured drops so far. The featured trio is exact on its own
  banner (every member's copies), across linked objectives back to back too, and so is a
  Chronicled Wish's 4★ list.
- A character objective linked to a phase across another objective starts from the trio's
  marginal distribution, not jointly with the deficit (§1.7).
- Each Chronicled objective's wish starts afresh, apart from every other pool (§1.7). For objectives
  that share no characters that only lowers refunds (copies pulled elsewhere never count); with
  overlapping ones they can run either way (§1.7).
- The 4★ state carried to another objective is a marginal over timing, independent of cost,
  ownership and 5★ outcomes. Within an objective the model approximates 5★ collisions by the
  fractional pull loss above, except for the first short interval with entered pity.
- Within an objective, headroom looks one 5★ back; what older refunds leave is ignored, which can
  only lower a requirement. The headroom an objective ends with, as the model has it, carries into
  the next.
- Earlier losses enter each objective as a marginal distribution, not jointly with its offsets.
- FFT convolutions do not resolve probabilities below 10⁻¹² (§2.8).

The Monte Carlo reference simulator (§6) models funding exactly: real 4★ drops with real owners,
real refunds, and fates spent only once available. It measures the total error against the
**budget of 0.2 pp** beyond 2σ of simulation noise (Phase 5 notes), for objectives that share no
characters or are linked to one phase back to back; other overlaps are a measured known limit
(§1.7).

### 2.7 Exact support analysis (Impossible / Guaranteed)

Computed separately with exact integer arithmetic, over the **whole plan** (because the Radiance
counter carries over):

- **Impossible below** `Nmin(m)`: the minimum over positive-probability outcome paths, with every
  interval at 1 pull.
- **Guaranteed from** `Nmax(m)`: the maximum over positive-probability paths, with every interval at
  its maximum.
  - **First interval:** the largest x with `f^(p)(x) > 0`, taken from the same normalized kernel the
    probabilities use. This is 90 − p on the character banner and 77 − p on the weapon banner,
    except that weapon pity ≥ 76 gives exactly 1, so input pity 77–79 can't produce a zero or
    negative length.
  - **Later intervals:** 90 or 77.

Pulls rise monotonically with each interval, so these extremes are exact. The min/max DP runs over
the outcome chain plus objective index. "Unknown" counters take the min and max over all c with
positive prior.

Weapon objectives use the modeled strategy, min-E (§2.4). It decides only at the objective's start
and at 5★s, so every interval, the first included, is an ordinary one and the flags match the
curves. Chronicled cards with several targets do the same with their own min-E (§1.7).

A progress curve can be **never reached**: a Fate Point kept toward the target needing fewer copies
rules out the other finishing first. Its curve is all zeros, with `possibleFrom` = ∞ and
`guaranteedFrom` = −∞ (`never` in `plan/compute.ts`, which throws if the curve has any mass); the
support walk skips it, and the progress step built on it (`between`) is empty, 0% at every budget.
A milestone, which some path always reaches, never is (`addCurves` throws if one were).

In Starglitter mode a whole-plan walk (`plan/support-sg.ts`) runs over the same outcome chains in
Starglitter and gives two requirements per milestone:
- **Impossible below** `rMin`: every pull a 5★ with the best outcomes and refunds. A pull that is
  not a 5★ costs 5 and refunds at most 5, so it never lowers the requirement. The threshold is sound
  for every membership of the targets in the pools (§1.7), and so the earliest any of them allows:
  under the curves' convention, which keeps targets out, a milestone can still be at 0% there.
  Example: A (unowned → C0), then B (C0 → C1), each card on a 2-character wish, t = 0, from pity
  89. B's C1 is Possible from 1, since a miss on A's card may give the owned B (10 Starglitter),
  but if B is not on A's wish it needs 2.
- **Guaranteed from** `rMax`, a **conservative bound** (never early, possibly a little late):
  - every 5★ interval at its maximum, and every outcome path with its exact 5★ Starglitter, taking
    the cheapest (unowned, unmaxed standard 5★s first: at t = 0 the first 8 losses can all be new;
    every other character target counts as one, in place of a non-target member, and the slider's
    share covers the rest)
  - on each banner at least `⌊(starting 4★ pity + pulls − 5★ pulls) / hard pity⌋` 4★s, counting
    unknown pity as zero and capping a pushed 4★ at hard pity minus one. At most every other drop
    can be off-banner, starting with a featured one if guaranteed. A trio with entered levels has
    only its remaining first copies and C1–C6 copies available before duplicates pay 5
  - relaxations that can only raise the bound: each checkpoint picks its own cheapest 4★s, featured
    trios are pooled across objectives, and the 4★ stabilization rule is ignored
  - Chronicled 5★ misses draw the cheapest characters first from the wish's fresh pool, which
    may include other objectives' targets.
  - A 4★ marked unowned may already be available before its featured phase. The bound allows
    these first copies for zero Starglitter from the start on either Event Wish as off-banner
    drops and on any Chronicled Wish that lists them. On Chronicled Wishes, the number of
    zero-refund drops is at most the smaller of the total list sizes reached so far and the
    slider's unowned count on those lists plus all explicitly unowned 4★s. Each remaining 4★
    pays at least 2. Counting a first copy separately in each pool can only raise the bound.
- The best case lets lost 50/50s and Chronicled misses fall on one character (a wish may hold
  standard 5★s), and lets that character also be another objective's target with the copies it has
  then (a standard 5★ can be featured, and a Chronicled Wish holds past Event characters). Losses
  and misses from a pool with no maxed member may also have given a later target copies, which its
  own copies then pay on top of (where a pool has one, its 25 at once is never worse). So
  "Impossible below" stays sound with them; it is exact when a plan has only one of the two and no
  target they could be.
- The off-banner 4★ characters both Event banners can still give new are the character banner's
  off-banner ones and every trio a weapon objective may see (one per character objective not
  linked to the previous one's phase, and the one at the start), so the worst case never runs out
  of new ones early. A linked objective adds no trio.
  Featured character drops still use only the trios reached so far. The odds estimate uses the
  entered levels within the phase, including an opening weapon linked by `trioFromWeapon` (§1.7).
- In both cases item values come from the entered levels and the slider, taken as given. Only luck (which items drop,
  when, and how many 4★s) is pushed to its extremes.

The curve can therefore read "> 99.99%" at budgets where average Starglitter would almost surely
suffice. The guaranteed badge's tooltip says it holds "even with the least Starglitter".

### 2.8 Numerical precision

- Every operation is a sum of non-negative products. There are no subtractions, no FFT (FFT error is
  absolute, about 1e-16 of the peak, which would wipe out 1e-18 tails) and no truncation. Each pmf
  entry keeps relative error ~n·ε.
- **Starglitter-mode exceptions** (`dist/cost.ts`), since that mode is approximate anyway:
  - Convolutions above 4 × 10⁶ products use the FFT. Every Starglitter-mode curve then carries a
    floor of 10⁻¹²: values closer than that to 0 or 1 show as "< 1 × 10⁻¹⁰ %" or "> 99.999 999 999 9%"
    in full precision, with a tooltip. Exact 0% and 100% still come from §2.7. A difference of two
    curves (an outcome step) carries the sum of their floors, rounded up to a power of ten for
    the nines.
  - The 4★ refund stream cuts its tails: each pull cuts at most 10⁻³⁰ of probability from the
    drop counts, and each 4★ at most 10⁻³⁰ from the refund states. Every later step keeps or
    loses mass, so after L pulls no refund probability is low by more than 2L × 10⁻³⁰
    (3 × 10⁻²⁷ at 1,500 pulls) and none is high. Tests check this against exact walks and
    against the stream uncut.
- For each milestone, the worker returns `cdf[N]` (prefix sums) **and** `sf[N]` (suffix sums). P is
  read from `cdf` and 1 − P from `sf`. Each is accurate when small: P(C6 within 7 pulls) ≈ 2e-18,
  and the chance that one 5★ takes the full 90 pulls is 7.2e-8.
- `Prob = { p, q, exact: 'zero' | 'one' | null }`, where exact comes from §2.7 and overrides
  floating point.
- Underflow: plans long enough to drop below 1e-308 still have the support flag, so the UI shows
  "< 10⁻³⁰⁰" instead of 0. Optionally, rescale pmfs per objective with a stored log₂ exponent later.
- Derived statistics:
  - quantiles: the smallest N with `cdf ≥ x` for x ≤ ½, otherwise the smallest N with
    `sf ≤ 1 − x`
  - mean: Σ N·pmf
  - "ends exactly at milestone k" = `P_k − P_{k+1}`, computed as `q_{k+1} − q_k` when both are near
    1, clamped at 0, with exact zeros from the support flags

### 2.9 Worker and performance

- `engine.worker.ts` takes a `PlanInput` and returns a `PlanResult`. The result is structured-cloned,
  not transferred: the worker's plan cache shares arrays across results, and transferring would
  detach them. Input validation also runs on the main thread, so errors show without a round trip.
- The client wrapper debounces input by ~120 ms, tags each request with a generation number, and
  keeps only the latest response.
- **Plans with 4★ targets** (phase 13, §2.13) take up to some seconds, so their plan message is
  sliced as well: `EngineRunner` answers the latest request alone, in slices of about 30 ms, and a
  newer one replaces it. Any other plan is done in the first slice, as before. A 4★ task in flight
  stops as soon as a plan it doesn't belong to is about to run.
- **Tracked 4★s** (phase 9, §2.10, §2.11) add two messages per request: the expected copies, then
  the copy counts. The plan message says whether they follow. The worker runs the 4★ task in
  slices of about 30 ms with a macrotask between them (`worker/run.ts`, `FourStarRunner`), posting
  the expected copies as soon as they are in, and stops when a newer request comes in, unless that
  request's 4★ input is the same (`fourStarKey`: the input without the objectives' names). That
  one takes the task over, in flight or done, and gets what it has posted at once, so typing a name
  never restarts the counts; a tracked 4★'s name isn't in the input at all. Until each message
  arrives the update keeps the previous values, marked pending (`fourStarsPending`,
  `countsPending`, and from the edit on while the plan is queued or computing), and the views
  match them by id and type: a type change keeps the id, but one type's result is no result for
  the other. The previous counts stay whatever cap they were counted to, and are shown with that
  cap until the new ones come, so changing a weapon's count never blanks them. If the 4★ part fails, `fourStarsError` says so on the 4★ tab, and this request's
  expected copies stay if they came first, without counts. The main-thread fallback runs the same
  slices. A disposed client sends and delivers nothing, and its fallback slices stop.
- Curves cover the whole budget range and the budget is not an engine input (§2.4), so **changing
  the budget never recomputes**: the store sends a computation only when the engine input's JSON
  changes. The one exception is a currency budget in Starglitter mode, whose Starglitter left over
  after whole fates joins the refunds (§2.6). The budget's validation runs on the main thread only.
- Targets: typical plan (≤ 4 objectives, ≤ 20 milestones) < 50 ms; extreme plan (C6 + R5 + C6 + R5,
  two-weapon R5/R5, Starglitter on) < 500 ms.
- **Chronicled cards with several targets** (phase 11, §1.7) are capped at 7,776 chain states. In
  pull mode every card allowed takes under 0.1 s. In Starglitter mode the slowest, four characters
  from not owned to C6, takes about 2.0 s (2.4 s on a wish of 20), C6 + C6 + C6 + C4 + C0 1.1 s and
  five weapons to R5 0.7 s, over the 500 ms target. The time is in pricing each record's misses
  from the wish's pool, which the miss bound (§2.6) keeps to one miss per copy.
- **Linked phases** (phase 12, §1.7), Starglitter mode, Unknown counter, mean of two runs, cold then
  warm: C6 then a linked C6, composed as one objective of 14 copies on a 4★ table twice as long,
  takes 332 / 252 ms at t = 0 and 288 / 287 ms at t = ½, against 245 / 177 and 220 / 244 unlinked
  (about 1.3×). Linked across an R5 the trio's update costs nothing measurable: 307 / 233 and
  287 / 268 ms, against 302 / 228 and 287 / 270.
- **Starglitter mode** keeps κ as in pull mode: the standard-5★ histogram is carried as a marginal
  distribution of losses, and headroom splits each offset rather than adding states (§2.6). The
  cost is in the 4★ tables, one per objective and t, built up to the longest pull count the
  objective can need (~1,100 pulls for C6, ~1,500 for R5/R5), in the FFT convolutions, in the
  headroom classes and in the support walks. Measured in Node, Unknown counter (review fixes,
  2026-10-21; the pre-review engine in parentheses, measured the same day, which ran 1–8% slower
  than in phase 6): cold is a fresh process; warm is after one earlier computation of the same
  plan at another slider position, as when the slider moves.
  - C6 + R5/R5 + C6 + R5/R5 (two-weapon cards): 508–602 ms cold across the slider (436–568),
    **over the 500 ms target at every t**; 426–514 ms warm (360–482). C6 + R5 + C6 + R5 with
    one-weapon cards: 256–314 ms cold (229–323)
  - C6 + R5: 129–150 ms (114–159); R5/R5 alone: 113–140 ms (78–93)
  - **Headroom across objectives** (2026-12-05, §2.6) costs up to 1.75× on plans of several
    objectives. Same machine and harness, before → after (mean of two runs), t = 0 cold, then
    t = ½ and 1 warm: C1, R1, C0 68 → 71, 34 → 38 and 25 → 29 ms; C6 + R5 155 → 138, 89 → 98 and
    68 → 82; C6 + R5 + C6 + R5 296 → 378, 193 → 334 and 156 → 270; the two-weapon
    C6 + R5/R5 + C6 + R5/R5 478 → 527, 351 → 469 and 316 → 391. The added time is the headroom
    bookkeeping: end states by headroom class, and milestone values below the largest headroom
    carried in. Leaving out the last objective's end states and merging light classes (§2.6)
    keeps it there; as first built, without them, it was 1.15–1.85× and the C6 + R5/R5 plan over
    the 500 ms target warm too.
  - The plan cache keeps up to 64 Starglitter stages within 64 MiB of probability arrays, the
    least recently used going first (`PlanCache`). A stage takes 0.6–1.3 MiB in C1, R1, C0 and
    up to 7.4 MiB in the C6 + R5/R5 plan, nearly all of it deficits by headroom; the last
    objective's holds only its curves. Over 16 slider positions the cache held 30 MiB for
    C1, R1, C0, and the C6 + R5/R5 plan reached the budget with 17 stages. Without headroom
    they held 4.4 and 92 MiB.
  - The slider commits on release, and the previous result stays visible (dimmed) meanwhile.
    Dragging reads cached means (§1.5). Within a Chronicled objective, all records at a given
    5★ count and miss count share the same long-interval convolution. The composer releases
    the temporary record and short-interval results when moving to the next 5★ count.
  - The 4★ stream splits when 4★s drop from what they pay (§2.6): the drop types run once per 4★
    count, over 120 trio states at t = 0, and each pull mixes them by the chance of each count.
    On character banners that beats walking every 4★ state with approximate C6 odds, as before
    the review (63 vs 83 ms for 1,100 pulls at t = 0). Weapon banners have no trio, and there the
    per-pull mixture makes the stream twice as slow as the walk it replaced (48 vs 25 ms for
    1,500 pulls at t = 0), which is where the slowdown above comes from. A walk needs the off-banner
    ownership by pulls instead of by 4★s: a second approximation, not taken. Cold runs also spend
    part of their time in code V8 has not fully optimized yet.

### 2.10 4★ copies (phase 9, 2026-11-10)

An expectation is a sum over pulls of P(that pull gives the item), so the joint copy counts the 5★
milestones need are not needed here. Two facts make the sum exact and cheap:
- **Banners are independent.** Each banner has its own 5★ pity, 4★ pity and 4★ guarantee, and its
  outcomes depend only on its own objectives (the Radiance counter couples character objectives
  only).
- **On one banner, timing ignores outcomes.** Which 5★ drops never changes (p₅, p₄, g₄), and an
  objective ends at a 5★ count drawn independently of timing (§2.1).

For banner b, number the plan's pulls on it ℓ = 1, 2, … across all its objectives, and let m be the
number of b's 5★s before pull ℓ.

- **One DP per banner** over (m, p₅, p₄ ∈ 0 … hard, g₄) from the banner's start state, pull by pull.
  p₄ ≥ hard behaves like hard: the next pull that isn't a 5★ is a 4★. It gives:
  - F_b(ℓ, m) = P(m 5★s before ℓ and pull ℓ is a featured 4★)
  - O_b(ℓ, m), the same for an off-banner 4★ (on the Chronicled Wish, any 4★)

  It depends on neither the item nor the budget, and on the objectives only through the bound on
  m. Cache it by banner and start state, and extend it on demand.
- **Active weights:** a_{b,k}(m) = P(C_{k−1} ≤ m < C_k), where C_k counts b's 5★s through objective
  k. They come from the outcome chains in 5★-count space: chained through the counter on the
  character banner (the kernels' end states), independent convolutions elsewhere.
- **Per objective:** x_{b,k}(ℓ) = Σ_m a_{b,k}(m)·[w_feat·F_b(ℓ, m) + w_off·O_b(ℓ, m)], where w is
  the item's share of a featured or off-banner 4★ on objective k (1/3, 1/5, share/pool, ½/list or
  0). Every tracked item is one more scalar combination of the same arrays.
- **Placement in the plan:** during objective k, b's pull ℓ is the plan's pull ℓ + V_k. V_k is the
  number of pulls on other banners' objectives that come before k. It is independent of everything
  on b. Its pmf is a convolution of the other banners' prefix durations: the composer run on each
  banner's own objectives, reusing the cached 5★ kernels. Then

  ```
  E[copies within N] = Σ_k Σ_ℓ x_{b,k}(ℓ) · P(V_k ≤ N − ℓ)
  ```

  This is a convolution and a prefix sum per objective. The per-objective terms are the breakdown;
  their sums over ℓ are the plan-end values.
- Like pull mode's curves, it uses only sums of non-negative terms over finite support, with no
  truncation (§2.8). Pull mode stays exact.

**Cost** (`research/fourstar_copies.mjs`, the DP alone, Node; machine-dependent):

| Objective | Cost |
|---|---|
| C2 (m < 6, 540 pulls) | 10 ms |
| C6 (m < 14) | 55 ms |
| C6 + C6 (m < 28) | 230 ms |
| R5/R5 (m < 20) | 78 ms |
| 2 × R5/R5 (m < 40) | 318 ms |

Typical plans fit the 50 ms target; extreme ones don't. So:
- The 4★ part runs only with a 4★ tracked.
- It goes out as a **second worker message**, so 5★ results never wait on it.
- Its DP is cached across edits. Budget changes never recompute it.
- If that is not enough, optimize the inner loop (an m window, zero rows skipped) rather than
  approximate.

**Interface.** Shapes change without migration (the app isn't deployed):

```ts
type FourStarRole = 'featured' | 'off-banner' | 'none'; // Chronicled objectives: 'in-list' | 'none'
interface FourStarTrack {
  id: string; name: string; type: 'character' | 'weapon';
  roles: Record<string, FourStarRole>; // by objective id; a missing entry takes the default (§4.2)
  copies?: number; // a weapon's copies to count up to, 5–50; absent: 5 (R5) (2026-12-22, §2.11)
}
PlanInput.fourStars?: FourStarTrack[];
PlanInput.start.character.fourStar?: { pity: number; guaranteed: boolean }; // absent: Unknown
PlanInput.start.weapon.fourStar?: { pity: number; guaranteed: boolean };
PlanInput.start.chronicled.fourStar?: { pity: number };
PlanInput.pools?: { standard5?: number; characters4?: number; weapons4?: number }; // was starglitter.pool
ChronicledObjective.pool.weapons4?: number; // the wish's 4★ weapons, for a tracked weapon

interface FourStarResult {
  id: string;
  expected: Float64Array; // E[copies within N pulls], N = 0 … the plan's last guarantee
  total: number;          // by plan end
  byObjective: { objectiveId: string; role: FourStarRole; total: number }[];
}
PlanResult.fourStars: FourStarResult[]; // in the second worker message
```

**Rejected alternatives (measured):**
- **Long-run rate × expected pulls within N.**
  - It is exact only at the plan's end from 5★ pity 0 with the 4★ state unknown. Within N it is off
    by up to 0.027 copies (C2 at N = 73, from 0.025 at N = 8 on a C0).
  - From Starglitter mode's 4★-only stationary state it would be 0.021 copies too high per
    character objective at the end (0.017 per weapon objective): it credits the final pull, a 5★,
    with a 4★ chance, and the 4★ it pushes lands after the end. The joint prior brings that pushed
    4★ in at the start, which balances it exactly.
  - It is 2× too high on a short objective: 0.054 vs 0.026 for a guaranteed C0 from pity 80.
  - It can't use a known 4★ state. For a C0 with 4★ pity 9 and the guarantee it is 0.30 copies low
    at N = 1 and 0.17 low at the end.
- **Renewal inside the existing composer.** The first 5★ interval is exact, and every later one
  starts from the long-run 4★ state right after a 5★. It would cost almost nothing (one more
  accumulator in the `B_n` loop). It is within 3.5 × 10⁻⁴ copies with the 4★ state unknown, but up
  to 5.8 × 10⁻³ with an extreme known state. It would be the first approximation in pull mode.

### 2.11 4★ copy counts (phase 9, 2026-11-10)

Per tracked 4★, P(exactly c copies within N pulls) for c = 0 … cap and N = 0 … the plan's last
guarantee, flat after it. The cap (`COPY_CAP`) is 7 for a character (C6) and 5 for a weapon (R5),
and the top count means that many or more. A weapon can ask for more, up to 50 copies
(`FourStarTrack.copies`, `WEAPON_COPIES_RANGE`, 2026-12-22), for several R5s of it. The milestone
"at least k copies" is constellation C(k − 1) or refinement Rk; past R5 it is the copies themselves,
shown at each fifth (another R5) and at the cap (`shownCopies`). Linearity gave the expected copies
(§2.10); a distribution needs the joint process, in `plan/copycount.ts`:

- **Per banner, a pull-by-pull DP** over (row, 5★ pity, 4★ pity, 4★ guarantee, copies). Copies
  are capped and absorbing. The row says where the banner's objective chain stands:
  - **Count rows**, when the item has the same shares on all the banner's objectives (always so
    with one): the row is m, the banner's 5★s so far. The pulls and copies are then independent of
    the chain, which enters through a_j(m) = P(C_{j−1} ≤ m < C_j) and P(C_j = m + 1), from
    `activeWeights`.
  - **Chain rows**, when the shares differ (the default roles do, for two objectives of the item's
    type): one node per objective and start carry, the first objective's carries merged, with x
    5★s into it. A 5★ moves on by the hazard from the objective's kernel, so the chain enters only
    through it: outcomes never depend on timing or 4★s.
  - The DP records A_j(ℓ, c) = P(banner pull ℓ is in objective j, c copies after it),
    G_j(ℓ, c) = P(pull ℓ is in j and gives a copy, c < cap copies before it) and
    E_j(ℓ, c) = P(j ends at pull ℓ with c copies), per row once per pull. A row's 5★s move on at
    once, by 4★ state and copies, so a jump costs O(4★ states × copies), not a pass over its pity.
- **Across banners**: banners are independent, so plan pull N in objective i (banner b, its j-th)
  is b's pull N − V, with (V, Z′) the other banners' pulls and copies through their objectives
  before i, a 2D convolution of their E. P(N in i, Z_N = c) = Σ (V, Z′) ∗ A_j with the copies added
  and capped, and past the plan's end Z_N = Z_T, from the convolution of every banner's last E.
  The same sum with G_j gives `gain`, P(plan pull N gives a copy with c before it), keeping
  c + c′ < cap: the chance the (c + 1)-th copy comes on pull N. Direct convolutions: FFT loses the
  tails' relative precision.
- **Exact**: every step adds non-negative products, with no truncation, pruning or cancellation.
  The brute force (`testing/bruteforce.ts`, now carrying one item's copies, with Neumaier sums) and
  the engine agree to 1e-12 relative on six plans, and both totals are 1 − 2.9 × 10⁻¹⁴, the
  model's own deficit. The simulator agrees too (§6, test 10).
- **Cost and slicing**: the task is a generator (`fourStarTask`) that yields the expected copies
  before the counts, and undefined between slices. Its loops count their work into one budget
  (`plan/slice.ts`): DP state slots scanned (zeros too: a DP's tail is mostly zeros) and
  convolution products, after each pull of the expected copies' DP, each row of the counts' DP and
  each entry of a convolution, the placement's included. The task yields once the budget reaches
  10⁶, whichever loop the work came from, so a step counts at most that plus one chunk (about
  1.1·10⁶ measured). The unit tests check this by counted work, not time; `slicing.validate.ts`
  prints the time between yields (longest 14–20 ms cold). Banner DPs are cached (`Lru` of 16) by
  banner, start state, model, objectives and the item's shares. The 5★ results and the expected
  copies never wait, and renaming an objective restarts nothing (§2.9). The footer gives the counts'
  own compute time beside the plan's, and a tracked 4★'s panel says "Updating…" until they come.
  - **The loops** (2026-12-22). Changing a weapon's count took seconds, so both were rewritten; they
    still only add non-negative terms, and match the earlier ones to 10⁻¹³ relative. The DP updates
    its state in place, from the top 5★ pity down, and sums the chance of a 4★ over the 4★ pities
    before applying it (about 1.6 ns a slot, from 4.6). The convolution takes b's counts that reach
    the cap in one pass, already summed, runs down columns of pulls and takes four of a's pulls at a
    time (3.6× faster).
  - **Reuse.** A DP counted to one cap answers every lower one (`capCopies`), and a weapon's is
    counted by the five: 11 counts to 15, so 12–15, and anything lower, cost only the convolutions.
    The items are counted from the highest cap down, so that weapons with the same shares take one
    DP whatever their order: listed as 5, 10, 15 they took three (Codex review, 2026-12-22).
  - **Timings** in Node, cold, two tracked 4★s (a character and a weapon, default roles): C0 5 ms;
    C2 + R1 55 ms; C6 + R5 0.5 s; R5/R5 0.6 s; C2 + R1 + C2 + R1 0.5 s; C6 + C6 2.5 s. The last two
    use chain rows, about 3× the cost of count rows, since the second objective needs a node per
    Radiance counter state it can start in. Warm (an edit that keeps start states and shares): at
    most 45 ms, the convolutions (two per objective, for `dist` and `gain`). Eight objectives on two
    banners (C6 + R5 four times) take 1.8 s warm, 4.3 s cold.
  - **By the cap.** The DP is linear in it, and so is the convolution with a banner that never gives
    the item; between two banners that both do, it is quadratic. One 4★ weapon counted to 5 / 15 /
    25 / 50 copies, cold: R5/R5 0.3 / 0.7 / 1.1 / 2.1 s; C6 + R5/R5 0.5 / 1.2 / 2.0 / 4.8 s (warm
    0.04 / 0.2 / 0.5 / 1.7 s); two of those 2.2 / 5.4 / 9.8 / 24 s (warm 0.2 / 1.2 / 3.1 / 11 s).
  - **The limit of 50** (25 at first). R5/R5 brings 25 copies or more of one featured 4★ weapon in
    1.9% of plans, 30 in 0.13% and 50 in 10⁻¹⁰; two such cards that both feature it bring 40 in
    6.4%, 45 in 1.2% and 50 in 0.15%.
- **Display** (`state/results.ts`): each milestone is a capped `Curve` (`capped: true`), whose
  `guaranteedFrom` is where it levels off, the plan's last guarantee, and whose `probAt` past it is
  the plan-end chance, never Guaranteed. cdf sums the counts from k up and sf those below k; the
  pmf, the chance the k-th copy comes on pull N, is `gain` at k − 1. Differencing cdfs lost tail
  chances below their rounding: P(the first copy on pull 179) of a C0 from pity 0 with counter 1
  and 4★ pity 0 is 2.4 × 10⁻¹⁹, and came out 0. A quantile the plan never reaches is null, and
  there is no mean. The outcome bar reads the exact counts directly.
  Milestones the plan's pulls can't reach are left out.
- **Exact zeros of the per-pull chance** (`copyPulls`, 2026-11-24): a pmf of 0 in floating point
  isn't proof, since the chance the plan is still running underflows near the end of a long plan
  (every 5★ at hard pity and every 50/50 lost: about 10⁻¹⁴ per copy). So the per-pull view says
  0% only from the support analysis (§2.7): a copy comes only on a pull of an objective the item is
  counted on, from the first pull that objective can start on (after the fewest pulls before it) to
  the one before the last it can end on, which is its 5★. The engine gives these spans with the
  item (`FourStarResult.copyPulls`); outside them, and so past the last such objective, it is 0%.
  The spans are a superset: inside one a chance can still be exactly 0 (a pull that is a 5★ in
  every objective it can fall in, or an off-banner item's first 4★ under a 4★ guarantee). A 0 there
  is an exact 0 or a chance too small for a double, so it reads as the bound "< 10⁻³⁰⁰ %", true
  either way (`Prob.mayBeZero`), not "> 0%"; a chance above 0 is one, as the DP adds only
  non-negative terms. A unit test checks, on the plans it builds, that no pull outside the spans
  gives a copy.

**Rejected (measured or worked through):**
- **The PGF in z at points, with interpolation**: catastrophic loss of precision.
- **Renewal over 5★ events** with per-interval matrices: more work than stepping pull by pull.
- **Merging the start carries of later objectives**: inexact, since a carry correlates with the
  copies through the 5★s before it.
- **Rows of (phase entry, 5★ count)** for differing shares: about 3× the rows of chain rows.
- **Summing the flat-pity region** (p₅ below soft pity) as one aggregate: about 2.5× faster, but
  keeping it needs a subtraction, which cancels.

### 2.12 A milestone assumed reached (phase 10, 2026-12-05)

The player can assume one milestone **k** reached and read the later ones given it. k is a milestone
on the plan's **chain** (`chain` in `state/results.ts`): a copy of a character, single-target
Chronicled or single-weapon objective, or the completion of an objective with several targets (a
two-weapon objective, a Chronicled card with several: their copies can come in any order, so one
of them implies nothing about the others). "Later" means every milestone k does not
imply: the later copies of k's objective and every milestone of the objectives after it. Each of
them implies k. It is named across results by `MilestoneRef` (objective id and level, or the
objective alone for a completion), so renaming a card keeps it, and it goes once a result for the
current input no longer has it with a later milestone.

**Within the same count** (`dist/given.ts`, views only). For a later milestone j and budget N,
`{T_j ≤ N} ⊆ {T_k ≤ N}`, so

```
P(j within N | k within N) = P_j(N) / P_k(N)
1 − that                   = P(k within N, j not) / P_k(N)
```

with `P(k within N, j not)` differenced from the smaller side: `P_k − P_j` when `P_k ≤ 1 − P_j`,
else `(1 − P_j) − (1 − P_k)`, as for the outcome steps (§2.8). The same `given` reads the outcome
bar's steps after k, each an event inside k; k's own step is `1 − P(next step | k)`, so it is
exactly 100% where nothing after k is possible. Exactness follows j's support: exactly 0 below its
"Possible from", exactly 1 from its "Guaranteed from", and undefined ("—") below k's "Possible
from". Strictly between, both sides should be positive, so nothing else reads 0% or 100%: from
k's "Possible from" to its "Guaranteed from" k can come on any pull count (every interval length
in range has positive probability, and the 5★ counts that reach k run without gaps), and j needs
at least one pull more; past k's guarantee, j's slowest path has reached k. This is an argument,
not a proof for every plan; the brute-force test confirms it on its plans, and a value it got
wrong would read "> 99.99%" in place of 100%, never the other way.

In Starglitter mode each side's floor is divided by P_k: `(floor_j + 2·floor_k) / P_k`, and the
value is "—" (not resolved) past 10⁻³. A step above the one before it, as no event can be, also
reads "—". Across objectives the model can't put one there: each objective's requirement starts
from the one before (§2.6). Within an objective it can't be ruled out, since each milestone's
requirement looks one 5★ back on its own, though no plan in the tests has one
(`plan/starglitter.test.ts`). So a chance given k is "—" at each budget where a step on the way
from k to j exceeds the one before by more than their floors and 10⁻¹² rounding (`exceeds`); the
curve breaks off there (`resolved`, per budget). The way runs down the chain, with a two-weapon objective's
"either weapon finished" before its completion; a copy of one of its weapons leaves the chain
before the objective and runs through that weapon's earlier copies (A R1 need not finish A), the
copy that finishes the weapon being checked against "either weapon finished" too (`nesting` in
`state/results.ts`). The outcome bar reads only where every later milestone does and every step
from k on holds, so it never shows a value its rows leave out. Pull mode's curves are exact and
skip the checks. A refund that makes j certain given k reads as such: with R1, then C0 from
character pity 89 with a guarantee (maxed share ½), R1's 10 Starglitter always pays for the C0
pull, and the model has P(C0) = P(R1) to 10⁻¹³. P(C0 | R1) reads "> 99.99%" from 1 to 148 fates
and exactly 100% from 149, C0's guarantee. (Before headroom crossed objectives, the model put
P(C0) above P(R1) from 1 to 142 fates, twice it within 1 fate.)

It is **not a distribution** in N: a larger budget also admits the ways of reaching k late, with
fewer pulls left. With C0 → C1 from pity 0, Unknown counter, P(C1 | C0) falls at 74 pulls by up to
1.2 pp, where soft pity starts. So these curves are cumulative only, drawn where they are
defined, and pulls needed (quantiles, mean) is replaced by a note.

**In pulls after it** (`plan/after.ts`, `computeAfter`). The pulls each later milestone needs,
counted from the pull that reached k, however many that took: `T_j − T_k`. Pulling is a Markov
chain in the carried state (§2.5), and in pull mode that state at k is known exactly but for the
Radiance counter. Each objective ends on a featured 5★, so a banner already pulled on is at pity 0
without a guarantee; one not yet pulled on is as the plan starts; the counter's odds at k follow
from the outcome chains alone (`Σ_n byN` of each end state), with no timing. The rest of the plan
is then a plan of its own (`restOfPlan`), from those odds, and composes as any plan. Its curves
keep the whole plan's milestone ids and objective indices, so colors and highlights match.
- A milestone inside an objective **splits** it: the copies up to k, then the rest as an objective
  that starts where they leave off. The outcome chains are Markov in their own state, which a copy
  of the target resets: no guarantee, no Fate Point (the Chronicled Wish's or the Epitomized
  Path's), the course on the one weapon wanted. A test checks that a split plan has the same
  curves as the whole, to 10⁻¹².
- Every view works on it: curves, pulls needed, the table, and the outcome bar, whose first step
  is k itself in place of "nothing".
- **Not in Starglitter mode.** The Starglitter in hand at k depends on the fates spent before it,
  so "fates after k" has no single answer without more modeling; only "within the same count" is
  offered there.

The engine computes the rest only in this mode, in the plan's worker message (`after` in the
request), so a click sends a computation at once, without the debounce. Typical plans add a few ms.

**Testing** (`plan/after.test.ts`): the pull-by-pull oracle (§6.2) walks until every path has
reached k, keeping each path's full state at that pull, then walks afresh from those states; the
curves after k agree to 10⁻¹² relative on P and 1 − P, with exact thresholds, and so do the
two-weapon parts. The oracle also sums `P(k within N, j not)` state by state, against which the
chances given k agree to 10⁻¹² on both sides, exact where it is. E[T_j − T_k] = E[T_j] − E[T_k].

**Rejected:** a joint distribution of (T_k, T_j) for conditioning on k's exact pull count: the
two modes answer the questions asked ("if I get k with these pulls" and "once I have k") without
it.

### 2.13 4★ targets (phase 13, designed 2026-12-22, built 2026-12-23)

**What breaks.** The composer splits timing from outcomes because every objective ends on a 5★
(§2.1, §2.5). A target ends its card on a 4★, at any 5★ pity, in any outcome state, and at a time
that depends on the 4★s. Within one wish that takes a pull-by-pull DP; between wishes the
independence §2.10 uses still holds, given how many copies each wish gave the target.

A plan without a target keeps the composer of §2.5, bit for bit. So do the cards before the first
target, and a target's card's own 5★ copies, which the 4★ can't delay.

**One DP per wish** (`plan/targets.ts`, `runWish`), over the wish's own pulls and through all its
cards. A path is in a row, at a 5★ pity, a 4★ pity and guarantee, and a count of copies per 4★
followed. A row is (card, stage, label):
- **The stage** is how far the card's 5★s are: a node of its outcome chain (`FiveChain`), then, while
  its targets still need copies, the outcome state later cards start from: 7 on the character banner
  (guarantee and counter), 2 on the weapon banner (guarantee), 1 on the Chronicled Wish. Without a
  later card on the wish they merge into one.
- 5★s move between those last rows in cycles, so their arrivals wait in a buffer until the pull ends.
- **The label** is what other wishes need to know, below.

**Copies from other wishes.** Say target v is on wish w. Every other wish b gives it e copies before
its card; b's DP counts them, and once the card has come they are part of the label of b's rows. On
w, ζ = Σ e comes on top of its own copies, capped at the target.
- **Every ζ at once.** The DP on w doesn't know ζ, and the card is the same process whatever it is,
  up to the pull that completes it. That pull hands the path over to the next card once for each ζ it
  completes, labelled with it (a "lane"), and the path itself goes on for the smaller ζ. Several
  targets on a card take a lane per combination.
- **Combining** (`Combined`): given the labels the wishes are independent, so a milestone's pulls are
  the sum, over the labels that agree (ζ = Σ e for each target), of its wish's own pulls convolved
  with every other wish's pulls before the card. The convolutions run in slices.

This replaced the design's sweep of a target's end to the next 5★ followed by the composer: with the
later cards in the same DP, a card's end state needs no other representation, whatever follows it.

**"In pulls after it"** (§2.12) runs the same DPs with the clock stopped until the milestone's card is
done (`TargetPlan.origin`): paths wait where they enter a later card, and all start from there
together, in the mix of pities, 4★ states and copies they arrive with. `targetsAfter` only cuts the
card at the milestone. Checked on C0 + C6, then a C0: from the target to that C0 takes 57.66 pulls on
average (simulated, 300,000 runs: 57.61 ± 0.07), and at most 60 with a chance of 57.94%
(58.05% ± 0.09). Past a target that can take over 10,000 pulls, it counts the paths that reach it
within them.

**"Within the same pulls"** (§2.12) needed no change: every milestone of a card implies the card
before it, a copy implies the ones before it, and completion implies them all. A card with a 5★ and a
target, or with several targets, is on the chain by its completion alone; a card with only one target
is on it copy by copy.

**Curves without a guarantee.**
- **Cutoff.** A target's DP stops when the mass still pulling falls below 10⁻¹⁸ (`CUT`), past what full
  precision shows near 100% (15 decimals of a percent), or at 10,000 pulls on the wish (`MAX_PULLS`).
  Alone from pity 0, a featured C6 gets there at 1,795 pulls, a featured R5 at 2,129 and a C6 of one
  of 4 listed characters at 3,480. Rarer listed items stop at 10,000: R5 of one of 23 weapons with
  1.4 × 10⁻⁸ still pulling, a C6 of one of the Lightrace Wish's 50 characters with 2.6%.
- **The mass left is tracked, never dropped** (§2.8: no silent truncation). It goes to 1 − P, which is
  exact up to the cutoff. Past it, P is the value there, and 1 − P is known only to be below it.
- A curve's arrays end at `curveEnd`, its last `sf` entry being the mass left. `guaranteedFrom` may be
  ∞, so nothing sizes an array or a range by it.
- `probAt` past the end gives the value there, marked as a bound (`Prob.bound`, "above" or, for a
  step of the outcome bar, "below"), and `formatProb` writes it with ">" or "<", rounded away from
  the chance so that it stays true. Starglitter mode's `floor` is something else: a value too close
  to 0 or 1 to resolve.
- On the 4★ tab a plan's end has no last pull either. Its curves carry `open`, P(still pulling) at the
  last count.
  - The copies a target needs (`FourStarResult.needed`) are ones the plan can't end without
    (`Curve.certain`), so they read 100% "By plan end" (`probByEnd`). This can't be told from the
    curve: on the wish of 50 characters, with a C6 target, the first copy of another one is missed by
    0.8% of plans, less than the 2.6% still pulling at 10,000.
  - Where `open` can move a digit shown (`movesDigits`), every other copy's chance by plan end is a
    bound, and so are the average copies, in total and by card (`byObjective[].tail`): "> 6.95".
    A 4★ that can't drop on the plan's pulls, or a count its stop rules out, keeps its exact 0.
  - A confidence level that such a copy is short of at the last count reads "> 10,000" while what is
    still pulling could bring it there, and "—" only past that (`neverReaches`).

**Exact support** (§2.7). "Possible from" is the first pull with a positive entry: the DP drops no
path, so a due 5★ or 4★ that rules a copy out on the next pull is accounted for. "Guaranteed from" is
∞ from the first target on. The 5★ curves that no target can delay keep theirs, worked out from the
latest every 5★ can come (`exactEnds`), where the DP's last chances could underflow.

**The outcome bar.** A card with 5★s and targets has the steps "only the 5★s finished" and "only the
4★s" (`ProgressResult.by` = "part"); without 5★s, two targets are told apart as two weapons are, and
three or more are counted. "At least one finished" is guaranteed when the 5★s are.

**The 4★ tab** (§2.10, §2.11), whose pulls now include the target's (`targetCopies`):
- **Expected copies:** the same DPs also record the featured and the off-banner 4★s on each pull, by
  card (`Extras.flows`).
- **Counts:** a second run per tracked 4★ with its copies in the state, up to its cap
  (`Extras.watch`). A target counted this way has one count, not two.
- Past a size limit an item gets its expected copies alone, with a note (`uncounted`); past a larger
  one the tab says the copies would take too long (`COPIES_TOO_LONG`).

**The size limit** is on the work, not on a number of states: `targetWork` follows the DP's shape
(slots of state times pulls, plus the convolutions) from the cards alone, cheap enough for every
keystroke. One unit takes 0.4–2 ns on a desktop. A plan may take 8 × 10⁹ (`MAX_WORK`), an input error
past it; one 4★'s counts 5 × 10⁹ and the averages 12 × 10⁹. The design's limit of 64 copy states said
little about the time: two C6 targets on one card, 64 states, take 0.8 s alone and 5.9 s with a C0
after them.

| Plan | Time |
|---|---|
| C0 and a 4★ C6 | 0.12 s |
| two C6 targets on one card | 0.8 s |
| the same, then a C0 | 5.9 s |
| three C6 targets on one card | 6.3 s |
| three C6 targets on one card, then another card | refused |

**Worker** (§2.9). `computePlan` and `computeAfter` are sliced tasks for these plans (`planTask`,
`afterTask`), and a newer edit stops them. Results on screen stay, dimmed. Each wish's finished DP is
cached, so an edit to one wish's cards doesn't redo the others'.

**Interface:**

```ts
interface FourStarTrack {
  // … as in §2.10
  /** The card's id, and levels as on a card of the 4★'s type. */
  goal?: { on: string; current: number; target: number };
}
interface CharacterObjective { /* … */ fiveStar?: false } // only the 4★s are wanted; levels unread
interface WeaponObjective { /* … */ fiveStar?: false }
interface ChronicledObjective { /* … */ fiveStar?: false }
interface MilestoneRef { objectiveId: string; level?: number; fourStar?: string } // a 4★'s copy
interface MilestoneResult {
  /* … */
  fourStar?: string;    // the tracked 4★ this copy is of
  fourStars?: string[]; // on a card's completion: its targets
}
interface Curve { /* … */ open?: number; certain?: boolean } // guaranteedFrom may be Infinity
interface Prob { /* … */ bound?: 'above' | 'below' } // past a curve's end
interface FourStarResult { /* … */ tail?: number; needed?: number; uncounted?: true } // byObjective: tail?
```

The engine never gets the 4★s' names (§2.9), so its labels for them are stand-ins, and the views put
the names on (`named`, `state/results.ts`).

**Rejected:**
- **A 4★ card of its own in the list.** It would need a link to its wish, and an order against the 5★
  card that changes nothing.
- **Ignoring copies from other wishes**, or adding their average: 17 points off at 800 pulls in
  §1.9's example, or no distribution.
- **Resetting the 5★ state after a target:** 31 pulls off for the next C0 (§1.9).
- **Continuing the tail past the cutoff by one ratio.** For a C6 it is 1.7 times too high 800 pulls
  on: the tail isn't one exponential yet. A bound is honest.
- **One κ over all wishes:** up to 630 states on the character banner times 160 on the weapon banner.
- **A DP run per number of copies from elsewhere:** the lanes answer them all in one.

---

## 3. Probability display rules (`format.ts`)

| Case | Display | Tooltip / detail |
|---|---|---|
| exact = zero | **0%** + "Impossible" badge | "Possible from N pulls" |
| exact = one | **100%** + "Guaranteed" badge | "Guaranteed from N pulls" |
| p would round to 0 at the chosen precision | **< 0.01%** | "≈ 3.2 × 10⁻¹⁸ % (about 1 in 31 quintillion)" |
| q would round to 0 | **> 99.99%** | "Fails about 1 in 2.4 billion" (from q) |
| p ≥ ½ otherwise | 100 − q, rounded | computed from q, never from p |
| underflow (p = 0 but possible) | **> 0%** | "below 10⁻³⁰⁰" |
| p = 0 that may be exact (`mayBeZero`: a 4★ copy's per-pull chance, §2.11) | **< 10⁻³⁰⁰ %** | "below 10⁻³⁰⁰, or impossible" |
| past a target's cutoff (phase 13, §2.13) | the value at the cutoff, rounded down: **> 99.99%**, or **> 97.39%** for a rare item | "Never guaranteed. Not worked out past N pulls" |

- Display precision is a setting: 0, 1 or 2 decimals, or "full" with significant figures. In full
  mode near 1 it shows "99.999 999 82%" built from q.
- Unit tests check that "0%" and "100%" appear **only** for exact results, including at rounding
  boundaries (p = 0.99995, p = 0.004999…).

---

## 4. UI / UX

### 4.1 Layout

- Below 128rem, the inputs share one tabbed container. **Objectives** opens first and includes
  the tracked 4★s. **Starting state** and **Budget** each have their own tab.
- Desktop: two columns.
  - Left (inputs): **Objectives**, **Starting state**, **Budget**.
  - Right (results): budget summary, then charts.
- Wide screens (≥ 100rem): the page widens past 80rem and the results split in two (a container
  query at 68rem): the budget panel and the table on the left, the curves above pulls needed on
  the right. The curves grow to fill that column when the left one is taller, until the plot is as
  tall as it is wide.
- On ultrawide screens (≥ 128rem), the objectives sit beside starting state and budget. The planner
  stays centered and stops growing at 160rem to keep the results readable.
- Phone width: stacked, with a sticky budget bar (pulls, slider, Starglitter on/off) so results stay
  one tap away. 16 px side gutters, no horizontal scroll (charts resize to their container).
- Dark and light themes from Tailwind v4 `@theme` tokens. A restrained palette with a gold accent.
  **No official game art or logos.**
- The theme follows the system unless the player picks Light or Dark in the header switch; the
  choice is kept in this browser (`data-theme` on `<html>`, applied before the first paint). In
  dark, a selected segment or tab is a lighter pill at 3:1 against its track, since shadows don't
  show there.

### 4.2 Inputs

- **Starting state.** It shows only the inputs the plan reads: those of its objectives' banners. "Show
  all inputs" shows the rest too; the choice is kept in this browser. An input nothing reads holds
  no error.
  - Character Event: pity (number + stepper), guaranteed (toggle), Radiance counter (0–3 / Unknown,
    or the odds from the "Calculate my counter" helper, shown as e.g. "1 or 2").
  - Weapon Event: pity, guaranteed.
  - Chronicled Wish: pity, shared with the Lightrace Wish.
  - With Starglitter or a tracked 4★, "4★ pity" and "4★ guaranteed" per banner (no guarantee
    on the Chronicled Wish), Unknown by default (§1.8).
- **Objectives**: an ordered list of cards. Reorder by drag handle, with ↑/↓ buttons for keyboard and
  touch.
  - Phase 12, phases (§1.7): with Starglitter mode on or a 4★ tracked, the list shows them, with no
    hint (the Methodology page explains it). A card alone is a phase of its own, unframed. Cards on
    one phase sit in one frame, 8 px apart, under a header: a drag handle, "Phase N" and ↑/↓. N
    counts every phase, lone cards included, so cards 2 and 3 on one phase after a lone card 1 are
    phase 2. Phases have no names: a lone card's phase has nowhere to show one. A round button
    across the gap between two cards of a phase splits it there ("Split phase between A and B").
    Between phases the gap is 40 px and holds "Same phase", which joins the card below to the
    phase above. Each card stores only whether it joins the card above (`phaseJoined`), so a phase
    is always a run of cards. A new card is on a phase of its own. Hidden, the phases are kept and
    not sent.
  - Moving a phase: its handle drags its cards together, and its ↑/↓ take it past the phase before
    or after, a lone card counting as one (`movePhase`); the focus stays on its buttons.
    Joining or splitting phases during a drag cancels the drag and keeps the new grouping.
  - Moving a card: it stays on its phase while it lands next to another of its cards, joins the
    phase it lands inside, and is on a phase of its own anywhere else (`moveObjective`). So ↑/↓
    reorder a phase's cards and take one out past its first or last. Removing a card keeps the cards
    on either side joined only if it was joined to both (`removeObjective`).
  - *Character card*: name (free text), current (Not owned, C0…C6), target (C0…C6, must be above
    current). In Starglitter mode the phase's first character card shows "Featured 4★
    constellations". Editing one fixes all three levels, initially filled from the slider.
    "Use the C6 slider" clears the override. When the first character moves or leaves, its
    phase retains its starting levels.
  - *Weapon card*: primary weapon (name as free text, current None/R1–R5, target R1–R5). "+ Also want the other
    featured weapon" adds secondary fields. On the first weapon card: Fate Points 0/1, then at 1
    which weapon is charted. They are the running banner's, and a later card starts at 0, which the
    Methodology page explains.
  - Each card lists its milestones as chips in the objective's color. A two-weapon card states the
    modeled strategy (§2.4): "Strategy: {first move}, then chart for the fewest 5★s on average.",
    e.g. "Give up the Fate Point toward A and chart A again", with a "How it charts" disclosure
    listing the min-E rules for its copies.
  - Each weapon card is one banner run, so Fate Points reset between weapon cards. If two consecutive
    weapon cards share weapons, show a hint: "Both from the same banner? Add the second weapon to
    this card."
  - *Chronicled card*: Designated Items Characters | Weapons, then one row per target with a name
    and levels as on that card type. Switching the path picks other items, so it resets every
    target's levels and the Fate Points. "+ Another character (weapon) from this wish" adds a target
    and focuses its name, up to the wish's 5★ count of the type; with several, each row is lettered
    (Character A, B, …) and has a ✕ ("Remove X from this wish"), which focuses the row before.
  - The first Chronicled card has Fate Points 0/1, the running wish's: "toward this item" with one
    target, or with several a "Toward" select of the targets. Removing the target it is toward loses
    it (as designating anew does in the game); removing an earlier one keeps it on its target.
    Later cards start at 0 and show none.
  - With several targets the card asks for the wish's 5★ characters (weapons) under "On this wish",
    states "Strategy: Designate X (Keep the Fate Point toward X; Give up the Fate Point toward X and
    designate Y), then designate for the fewest 5★s on average.", and lists min-E's rules under "How it designates" (`explainChronicled`). Its
    milestone chips are grouped by target, with "Both" or "All" for the completion. Adding or
    removing a target forgets a milestone assumed on the card (§2.12).
- **"Also count a 4★"** (phase 9, §1.8): small cards below the objectives.
  - Each card has a name (free text) and Character | Weapon.
  - A weapon has "Count up to this many copies" (5–50, default 5; 2026-12-22), for several R5s of
    it. A share link carries it only past 5, and plans saved without it read as 5.
  - A weapon is Limited (the default) or Standard (`UiFourStar.limited`, 2026-12-22), which settles
    every Event row that doesn't feature it: Off-banner for a standard one, None for a limited one.
    So no order of edits, moves or added cards mixes the two (§1.8). On a Chronicled card a standard
    one is locked to In this wish, None disabled, and a limited one chooses. A plan or link saved
    before this reads a weapon with any Event row at None as limited, and one with None on a
    Chronicled row that drops off-banner nowhere ("Only when featured" set both).
  - It has a row per objective, offering only the roles its type can have there: on a character card
    Featured | Off-banner | None for a character, on a weapon card Off-banner | None for a character
    and Featured | Off-banner or None (by its pool) for a weapon. Chronicled rows offer
    In this wish | None, and need the wish's 4★ weapon count for a weapon.
  - No toggle that can't change while the 4★ keeps its type (2026-12-22): a weapon's role on a
    character card is only its pool's, so that row reads "Off-banner" for a standard one and is left
    out for a limited one. With no row left, the card says which wishes give a limited weapon.
  - Defaults: Featured on the first objective of the item's type, Off-banner on the other Event
    objectives, None on Chronicled ones for a character or a limited weapon.
  - A character's None never follows an Off-banner (§1.8; 2026-12-22). `fourStarRoles` works out all
    its roles together each time they are read, so no order of edits, moves, joins or loads gets past
    it, and what was set is kept for when it can be read again:
    - After the first Off-banner card, every Event card that doesn't feature it reads Off-banner, and
      None is disabled there, its tooltip saying why.
    - From the second phase after the first that features it, it is Off-banner too, and None is
      disabled. Phases count as the objectives number them, a Chronicled card's own included, so a
      weapon card left on its own phase after its character card uses up the one phase; "Same phase"
      gives it back. Before it is first featured it can be None on any number of phases.
    - A phase is one version, so its cards share None or Off-banner: after a None, Off-banner is
      disabled on the rest of that phase.
    - A None that was set wins over an Off-banner that is only the default: the cards before it read
      None. An Off-banner that was set wins over a None after it.
    - Setting a role never changes a card before it. Chronicled rows stay out of this.
  - On a character, "New this version" sets every other row to None, for its debut version; those from
    the second phase after it is featured still read Off-banner. Before that limit it was called
    "Only when featured". The hint reads "A new 4★ drops off-banner only from the next version."
  - Validation: Featured only on a card of the item's type, and never on a Chronicled card. At most
    3 tracked items featured on one character card, or 5 on a weapon card.
  - Phase 12: a character card on the phase of an earlier one shows that card's role, read-only:
    "Featured, as on card 1: the same phase".
- **4★ targets** (phase 13, §1.9; `FourStarTargets`, on all three card kinds):
  - "+ Also want a featured 4★" on a character or weapon card, "+ Also want a 4★ from its list" on a
    Chronicled one, then "+ Another …" up to what the wish features. With tracked 4★s that could take
    a target there, or a choice of type (Chronicled), it opens a picker: those 4★s, "New 4★
    character", "New 4★ weapon", Cancel. Otherwise it adds a new one at once. Buttons rather than a
    select, whose arrow keys would pick on the way.
  - Each target has the 4★'s name, its current and target levels, and a ✕ that keeps the 4★ tracked.
    The focus goes to a new target's name, a tracked one's target level, and back to the button
    after a ✕ or Cancel.
  - With a target, the card's 5★ can be switched off ("Only the 4★"). Without one it can't, so a card
    always wants something: dropping the last target, however it happens, turns the 5★ back on. Its
    5★ fields are kept while off, and the card goes by its 4★s' names.
  - The target decides the 4★'s role on its card (`fourStarRoles`): featured, or in the wish's list,
    read at the phase's first character card. The role is derived, not only stored, so that moves,
    joins and loads can't break it. On every other card a 4★ with a target defaults to Off-banner
    rather than Featured on the first card of its type: a new target on card 2 would otherwise
    silently count copies from card 1's banner. A 4★ tracked before keeps the roles it showed.
  - The 4★'s own card below the list names the target ("Pulling for C6 on card 2") and shows its role
    there as text. Changing the 4★'s type, or removing either card, clears the target.
    Removing the wish card leaves the 4★'s roles on the others as they read (`removeCard`), though
    another card may now be the first of its type.
  - A target on a phase's earlier card gets a hint with a button when a later card of the phase is on
    the same wish: "Move it to card 3". A card that wanted only the target goes with it. Two
    Chronicled cards can be two wishes, so there only when the 4★ is in the later one's list too.
  - In Starglitter mode the button is disabled with the reason, and with a target so are "Count
    Starglitter from these pulls" and the phone bar's switch. A saved plan or link with both shows an
    error on the card, and Starglitter can then still be turned off.
- **Budget.** Tabs "Total pulls" | "From currency".
  - Currency: Intertwined Fates, Primogems, Genesis Crystals, Starglitter, each with an include
    toggle and a live breakdown.
  - "+ Budget" adds a card (up to 8, §1.6). One card looks as it always did. With two or more,
    each has a name ("Budget 2" until named), a switch that counts it in the total, its own tabs
    and a remove button. A card switched off has a dashed border and holds no input error, since
    nothing reads it. Below the cards a total lists what each counted card gives, any pull the
    pooled leftovers add, and the leftovers together. The last card left is counted again: alone it
    has no switch. Every field takes a whole number up to 1,000,000,000, so the cards' sum stays
    exact (past 2⁵³ it would round, and the Starglitter left over with it).
  - "Count Starglitter from these pulls": a toggle plus the *t* slider (labeled ends, live refund %
    per banner, an "i" explaining the model).
- A display-precision setting (0/1/2 decimals or full).
- **Advanced settings (header gear) → "50/50 win chance at Radiance counter 2"** (§1.2): default
  54.49%, with a live long-run rate, reference marks and a reset link. The rest of the Radiance model
  is fixed; the Methodology page explains it.
- **Starglitter mode → Advanced → the Event pools** (§1.5): standard 5★ characters and 4★
  characters, with 7.2's defaults, a "custom pools" badge and a reset link. Left at the defaults,
  saved plans and share links carry no value and follow the app's. Phase 9 also shows them with a
  4★ tracked, and adds the standard 4★ weapons (18). The input then moves from `starglitter.pool`
  to a top-level `pools`.

### 4.3 Visualizations

1. **Milestone curves** (main chart):
   - one cumulative curve per milestone, x = pulls (or budget in fates in Starglitter mode),
     y = P(reached)
   - hover or touch crosshair with a tooltip listing every milestone at that N, using the display
     rules
   - a **draggable gold line**: the pull count every view reads at. It starts at the budget and
     goes back to it whenever the budget changes (its value, how it is entered or its unit).
     Dragging it, here or in pulls needed and in either budget mode, reads the results at other
     counts without changing the budget, which stays as a dashed line. Going back: clicking the
     dashed line in either chart, or the panel's gold "Back to budget" button, which takes the
     place of its "your budget" badge so nothing on the page moves. A direct budget can take the
     count ("Use N from the charts", beside the budget field). With several cards, a counted direct
     card takes what the others don't give, if they give no more than the count.
   - stacked above pulls needed on one x frame (the same margins and range), so the gold and
     budget lines continue from one chart into the other
   - **linear axes only**; no logit or other distorted scale. Tooltips and labels use the §3
     display rules, so a point at "> 99.99%" never reads as 100%.
   - a marker where each curve becomes *Guaranteed* (and *Impossible* for its start)
   - **Cumulative | Per-pull** toggle (the pmf view shows the soft-pity spikes)
   - the x range runs to the last guarantee, or to the budget or the gold line if they are further
2. **At your budget** panel:
   - big-number probability per milestone, with Guaranteed / Impossible badges. Wide panels switch
     to two columns at eight milestones, or six when the viewport is at most 64rem tall.
   - **"Furthest milestone reached"**: a stacked bar of the distribution over the furthest
     milestone reached. A two-weapon objective has a step for only A finished, one for only B, and
     one for both. When it needs more than one copy of a weapon, the step before them says "neither
     weapon finished", as it can hold some of the copies. Its list also reads down its columns.
   - Phase 9: the tracked 4★s are on their own tab (below).
3. **Pulls needed** chart: per milestone, a horizontal range from "possible" to "guaranteed", with a
   25–75% box, 5–95% whiskers, a median dot, a mean tick and a confidence picker (50/80/90/95/99%)
   that lists the pulls needed. Each milestone's name and pulls sit on a line above its row, so
   the plot keeps the curves' margins.
4. **Results table**: the accessible version of all of the above, in the plan's milestone order,
   with copy-as-text.
5. Phase 9: with a 4★ tracked, **tabs** ("Objectives" | "4★ copies", the ARIA tabs pattern; the first
   read "5★ objectives" until phase 13) switch
   the panel's body, the charts and the table. The panel's header, the pull count read at (the gold
   line) and the x range stay, so switching moves nothing else. The 4★ tab (§2.11):
   - **Panel**: per tracked 4★, its expected copies within the count read at and by plan end, the
     chance of each copy milestone (C0–C6 or ×1–×5) as big numbers like the objectives', and where
     its copies end up (an outcome bar of exact counts, "No copies" to C6), with the plan-end copies
     by objective in a disclosure. A weapon counted past 5 adds "×10", "×15" and so on, up to its
     count, and the bar's steps then span the copies between: "×5–9", "×10–14", "×15+". Weapons read
     as counts throughout, not R1–R5 (2026-12-22), so the last step says "or more": "×5+".
   - **Curves** and **pulls needed** of the copy milestones, on the same x frame. A curve levels off
     at a dot at the plan's last guarantee. Pulls needed has no mean tick, and a 5–95% or 25–75%
     range the plan never completes runs, dashed, to its end; the confidence column shows "—".
   - **Table**: Milestone | At N pulls | By plan end | Possible from | Median | X% by, then the
     expected copies, copied with it.
   - A 4★'s hue is a categorical slot taken in reverse order, so up to four objectives and four 4★s
     never share one, ramped across its copies like an objective's milestones.
   - In Starglitter mode the budget is in fates, which the copies don't follow: the panel and the
     table read them at the plan's end, and there are no charts.

6. Phase 10: **a milestone assumed reached** (§2.12). Each panel row of a chain milestone with a later
   one has an "Assume" toggle (`aria-pressed`). With one pressed, a bar under the panel's header
   names it, picks **Within the same pulls** | **Pulls after it** (the second disabled in
   Starglitter mode, with the reason) and clears it; a line below says what the numbers mean.
   - The milestones it implies read "Reached"; the later ones read given it. The 4★ tab is
     unaffected.
   - Within the same pulls: the curves are cumulative only and start at its "Possible from"; pulls
     needed gives way to a note; the table drops median, mean and "X% by". Where it is impossible
     within the count, the values read "—" and the outcome bar gives way to a note.
   - Pulls after it: the header reads "At N pulls after k", the x axes "pulls after k", and every
     view shows the curves after it. Until they arrive, the values within the same pulls show,
     dimmed.

7. Phase 13: **4★ targets** (§1.9, §2.13) sit with the card's other milestones.
   - A target's copies take the 4★'s hue, as on the 4★ tab; the card's 5★ copies and its completion
     take the card's.
   - The outcome bar has a step for only the 5★ part finished and one for only the 4★s: "Neither X nor
     Y", "Only X finished". A two-weapon or several-item 5★ part counts as one there. A part of
     several items reads "the 5★s" or "the 4★s", as their full names were cut off.
   - Pulls needed runs, dashed, to 99.9% with no Guaranteed dot, and "Guaranteed from" reads "Never",
     with the reason in its tooltip. The x range reaches 99.9% of every such curve, since there is
     no last guarantee.
   - The per-pull view shows the 4★s' own pity, about every 10 pulls; its caption says so.
   - 4★ tab: a character's copies count from its target's current level, and a milestone the plan
     can't end without reads 100% "By plan end". Past 10,000 pulls the rest are bounds (§2.13).

Pointing at a milestone anywhere (panel rows, the outcome bar and its list, the legend, pulls-needed
rows, table rows, the objective cards' chips) marks it in every view: lists highlight it, charts fade
the others.

Colors: one hue family per objective, lightness stepping by milestone. Pass a color-blind palette
check. Identity is never color alone: a legend for two or more series, direct labels when there are
at most four, and the results table for everything.

### 4.4 Persistence and sharing

- Autosave inputs to `localStorage` (wrapped in try/catch, versioned schema, safe migration).
- "Copy share link" encodes the plan in the URL hash (compact JSON → base64url). The app never needs
  a server.
- The counter-2 setting is saved like other inputs, but goes into share links only when it differs
  from the default (§1.2).
- A counter from the helper goes into share links as its 5★ results, with the 5.0 start. The
  helper opens with them; its own list, saved for a counter picked by hand, stays local.
- Phase 9: saved plans and share links carry the tracked 4★s, their roles by objective and the 4★
  start states. The pools still carry no value while at the defaults (§4.2).
- Share links carry a banner's starting state only with an objective on that banner. Opening one
  keeps the reader's own state for the others.
- Share links carry every budget card, switched on or off, with its name while there are two or
  more. A card's unused mode (the currency of a direct card, the count of a currency card) stays
  the reader's, card by card.
- Phase 10: a milestone assumed reached (§2.12) is for the visit only: neither saved nor shared, and
  opening a share link clears it.
- Phase 12: saved plans and share links carry the phases: each card joined to the one above says
  so (`phaseJoined`). Links carry it only while joined. Earlier version 1 plans used
  `samePhase: true` on a character to link it to the previous character. Loading one joins
  the whole span, including intervening weapon and Chronicled cards. Cards without either
  kind of link start their own phases.
- Phase 13: a tracked 4★ carries its target, and a card whether its 5★ is off, in links only when set.
  Plans saved without them read as no target and a wanted 5★.
- Starglitter links carry entered 4★ starts and each phase's active featured levels. An older
  link without them uses unknown pity and the slider, regardless of the reader's saved starts.
  Inactive featured levels stay local by card id, including on linked followers. A switched-off
  4★ start retains its saved values when the link also leaves that pity unknown.

---

## 5. Project structure

```
genshin-gacha-calc/
├─ PLAN.md
├─ research/                    # Python prototypes + paimon_calibration.py (re-run each game version)
├─ src/
│  ├─ lib/
│  │  ├─ engine/                # pure TS: runs in worker, Node tests, and (optionally) main thread
│  │  │  ├─ model/params.ts     # MODEL_VERSION, pity curves, CR params + calibration, SG table, 4★ rates
│  │  │  ├─ model/pity.ts       # rate curves → f_b, S_b, first-interval pmfs
│  │  │  ├─ model/character.ts  # character outcome chain
│  │  │  ├─ model/weapon.ts     # weapon chain + value-iteration policy solver + policy explainer
│  │  │  ├─ model/chronicled.ts # Chronicled Wish chain and min-E over a card's targets
│  │  │  ├─ model/starglitter.ts # Starglitter values, standard 5★ losses, 4★ refund distributions
│  │  │  ├─ dist/pmf.ts         # Float64Array ops: convolve (direct), horner, prefix/suffix sums, quantiles
│  │  │  ├─ dist/prob.ts        # Prob type and helpers
│  │  │  ├─ dist/cost.ts        # Starglitter-mode distributions, FFT convolution
│  │  │  ├─ plan/types.ts       # PlanInput, Objective (discriminated union), Milestone, PlanResult
│  │  │  ├─ plan/normalize.ts   # validation → canonical input (+ user-facing issues)
│  │  │  ├─ plan/kernels.ts     # ObjectiveKernel interface + 5★ implementations (+ cache)
│  │  │  ├─ plan/compose.ts     # offsets, carried state, milestone curves
│  │  │  ├─ plan/support.ts     # exact Nmin/Nmax (pulls and Starglitter-cost variants)
│  │  │  ├─ plan/cost.ts        # Starglitter-mode composition (deficit distributions)
│  │  │  ├─ plan/support-sg.ts  # Starglitter-mode support walks
│  │  │  ├─ plan/compute.ts     # computePlan(input) → PlanResult
│  │  │  ├─ plan/fourstar.ts    # phase 9: expected 4★ copies (per-banner DP, active weights, placement), the 4★ task
│  │  │  ├─ plan/copycount.ts   # phase 9: 4★ copy counts (count or chain rows, 2D convolutions; §2.11)
│  │  │  ├─ plan/targets.ts     # phase 13: plans with 4★ targets (a pull-by-pull DP per wish, combined by copies; §2.13)
│  │  │  ├─ plan/targetsize.ts  # phase 13: how much work a plan's targets take, and the limits
│  │  │  ├─ plan/fourstar-shares.ts # an item's share of a wish's featured and off-banner 4★s
│  │  │  ├─ plan/after.ts, plan/slice.ts # a milestone assumed reached (§2.12); work in slices (§2.9)
│  │  │  ├─ model/history.ts    # "Calculate my counter": replay the latest 5★ results
│  │  │  ├─ testing/            # test oracles: pull-by-pull brute force, BigInt rational chain, path enumeration, per-pull Fate Point optimum, Starglitter support search
│  │  │  ├─ methodology.ts      # the methodology page's figures, computed from params.ts
│  │  │  ├─ index.ts            # public engine API
│  │  │  ├─ currency.ts
│  │  │  └─ format.ts
│  │  ├─ sim/reference.ts       # pull-by-pull Monte Carlo of the real mechanics (tests only); *.validate.ts for npm run validate
│  │  ├─ worker/engine.worker.ts, worker/client.ts, worker/protocol.ts, worker/run.ts (the plan message, and the 4★ task in slices)
│  │  ├─ state/schema.ts        # UiPlan (editable state), defaults, sanitizing, → PlanInput
│  │  ├─ state/share.ts, state/storage.ts, state/strategy.ts (a weapon card's first move in words)
│  │  ├─ state/plan.svelte.ts   # $state store: validation, autosave, share links, engine results
│  │  ├─ state/results.ts       # chart views of a PlanResult: series, outcome chain, quantiles, x range, table rows, 4★ copy milestones
│  │  └─ components/
│  │     ├─ PlanNotices (shared plan, unreadable link, blocked storage), SiteFooter, ScrollTable
│  │     ├─ inputs/  StartState, ObjectiveList, CharacterCard, WeaponCard, ChronicledCard, BudgetPanel, BudgetCard, BudgetBar, CounterHelper, RadianceSetting, StarglitterControl, EventPools (phase 9: FourStarList, FourStarCard, FourStarStart; phase 13: FourStarTargets)
│  │     ├─ charts/  MilestoneCurves, PullsNeeded, OutcomeBar, PityChart, palette.ts
│  │     └─ results/ Results (the Objectives / 4★ tabs), AtBudget, FourStarPanel, ResultsTable, ProbText
│  └─ routes/ layout.css (@import "tailwindcss"; theme tokens), +layout.svelte, +layout.ts (prerender), +page.svelte, +error.svelte, methodology/+page.svelte
└─ (Playwright specs live next to routes as *.e2e.ts; Vitest specs next to sources as *.test.ts)
```

Setup:
- `npx sv create` (minimal, TypeScript), then `npx sv add tailwindcss vitest playwright eslint
  prettier` and `adapter-static`. Pin the versions the CLI resolves.
- Worker: `new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })`.
- Charts: `d3-scale`, `d3-shape`, `d3-array` only.

---

## 6. Testing and validation

1. **Model sanity** (Vitest):
   - each `f_b` sums to 1
   - consolidated 5★ rates 1.6052% / 1.8779%
   - weapon rate reaches 100% at pull 77
   - the Radiance chain's long-run rate is 55.000% with the default (w₂ = 54.49%), 54.551% with
     `r_2 = 0` (r₀ = r₁ = 0.018% retained) and 60.006% with `r_2 = 1`
   - counter-2 setting:
     - the displayed long-run rate matches the formula across [50%, 100%]
     - the "Unknown" prior updates with it
     - C0 from pity 0, not guaranteed, counter 2 is guaranteed at 180 by default and at **90 when
       the setting is 100%**, since losing at counter 2 becomes impossible
     - values outside [50%, 100%] are rejected
     - share links omit the setting when it is the default
2. **Independent brute-force DP**: a pull-by-pull Markov chain with no decomposition, for small
   plans. It must match the engine to 1e-12 relative on both P and 1 − P, which checks the
   convolution, Horner and composition code. It runs all three banners, so Chronicled plans mixed
   with Event objectives check that each pity carries on its own (`plan/chronicled.test.ts`), and
   Chronicled cards with two and three targets, milestones and progress curves alike.
3. **High-precision reference**: for tiny plans, exact rational arithmetic (BigInt fractions) checks
   10⁻¹⁸-scale tails and near-1 values.
4. **Support analysis** against hand-derived values:
   - C0 from pity 0, not guaranteed, c = 1: guaranteed at 180
   - same at c = 3: 90
   - R1 with no Fate Point: 154 (77 + 77)
   - Chronicled: C0 or R1 from pity 0 at 180, 90 with the Fate Point; C6 from not owned at 1,260;
     a Chronicled C0 after a character C0 from character pity 80 at 100 + 180
   - Chronicled chain weights against the binomial closed form, exactly
   - Chronicled min-E with several targets (`model/chronicled.test.ts`): `ChronicledPolicy` against
     an independent value iteration over full states (copies of each target, Fate Point and its
     target); E[A×1 + B×1] = 2.25, 2.625 and 2.8125 on wishes of 2, 3 and 5; min-E never gives up
     a Fate Point to designate the same item again while some item is unwanted; the Starglitter
     records' weights equal the chain's; a kept Fate Point that rules out an order
   - weapon pity 76–79: the first interval is exactly 1 pull, with no zero or negative lengths
   - worst-case Radiance cycles for C6
   - plus brute-force path enumeration
   - Starglitter mode, Guaranteed: the worst-case bound against hand-derived supports (C0 at t = 1
     is [1, 164] fates), and no simulated run outside the support in any `npm run validate`
     scenario. A pull-by-pull search (`testing/sgsupport.ts`) over every 5★ and 4★ timing and type
     with positive probability, for short plans of characters, R1 weapons and Chronicled items,
     tracks 4★ pity and guarantee across objectives and all three banners, the 4★/5★ collision and
     the owned copies in every pool. Against it, "possible from" is exact and "guaranteed from" is
     never early and at most 2 fates late (`plan/support-sg.test.ts`).
   - Starglitter mode, funding: the §2.6 example (pity 73, guaranteed, C0 → C1, t = 0, 1 fate)
     gives exactly 6.6%. The headroom model is checked by the simulator rather than by a
     brute-force funding DP. Over 13 plans whose objectives end on refunds the next one spends,
     no step reads above the one before it at any budget (`plan/starglitter.test.ts`).
   - `Q_L` tables against a direct simulation of the 4★ process with real ownership
     (`sim/fourstar.validate.ts`): means within 1%
   - the trio and the Chronicled 4★ list against pull-by-pull walks that track every member's
     copies (`testing/fourstar.ts`): to 1e-9 relative, within the tail cuts. Phase 12: from an owned
     trio too, a mix of states some past C6, where the trio's state after the pulls must match the
     walk's to 1e-12, and a fresh start must give the default stream exactly
   - standard-5★ ownership: Starglitter per loss is exactly 0, 10 or 25 per branch, with
     `round(8t)` characters maxed, including copies beyond C6
5. **Weapon policy**:
   - value-iteration min-E equals brute-force minimum expected 5★s, over every move the game
     allows: keep, chart the other weapon, or re-chart the same one
   - a TypeScript port of the **per-pull** optimum DP (test-only; decisions before every pull,
     including cancel-and-re-chart) measures min-E's gap on the §2.4 grid: never above the optimum,
     at most 4.52 pp, and at most 1.81 pp outside A×1 + B×1 with a Fate Point and no guarantee
   - A×1 + B×1 with a Fate Point toward A takes 2.5625 μ pulls on average (keeping it: 2.625 μ)
   - the first move uses the guarantee the objective starts with: A×2 + B×2 with a Fate Point
     toward A keeps it after a character objective that leaves no guarantee, and gives it up when
     the next 5★ is guaranteed featured
6. **Monte Carlo reference simulator** (`sim/reference.ts`): pull-by-pull, joint 4★/5★ pity,
   per-item Starglitter with real ownership, and a running fate balance with conversion (Starglitter
   spent only once it has arrived). A separate `npm run validate` script, 1–2 × 10⁶ runs per
   scenario (`VALIDATE_SCALE` multiplies them; ≥ 10 for a release). It checks the engine within 5σ
   when Starglitter is off, and measures the Starglitter-mode approximation error (budget: under
   0.2 pp beyond 2σ of simulation noise), Chronicled plans included (cards with several targets
   simulated with the engine's `chronicledMove`, as two weapons use `minEDecision`) and character
   objectives linked to one phase back to back (each unlinked one draws a fresh trio, a linked one
   keeps the one before), and reports the overlapping objectives of §1.7 without a budget. Every scenario simulates from
   one seed (`VALIDATE_SEED`, default 7), so a pattern shared by scenarios that pull alike may be
   shared noise; another seed tells.
7. **Formatting**: "0%" and "100%" only for exact results; boundary-rounding cases.
8. **E2E** (Playwright): build a plan, see the curves; currency toggles change the budget; drag the
   budget line; share link round-trip; phone viewport has no horizontal scroll; a share link cut
   short, blocked storage and unknown pages.
9. **Accessibility** (Playwright + axe-core, WCAG 2.2 A and AA): the planner in its main states
   (default, a two-weapon Starglitter plan with every panel open, input errors, the counter
   helper), the methodology and not-found pages, in light and dark schemes and at phone width; the
   skip link moves focus to the results.
10. **4★ copies** (phase 9, §1.8, §2.10, §2.11):
    - **Brute force:** `testing/bruteforce.ts` gains each banner's 4★ pity and guarantee and an
      expected-copies sum, for tiny plans on all three banners. It must match the exact method to
      1e-12 relative, including mixed-banner plans (the V_k placement) and two character
      objectives coupled by the counter. `bruteForceCopyCounts` also carries one item's copies,
      capped, and P(exactly c copies within N) and P(pull N gives a copy with c before it) must
      match the counts and `gain` to 1e-12 too, for both kinds of rows (count rows with one and
      with two objectives on a banner, chain rows), down to a 10⁻¹⁹ chance in a tail.
    - **Hand checks:**
      - A weapon R1 with the Fate Point from weapon pity 76 takes one pull, a certain 5★, so 0
        copies.
      - With 4★ pity at hard − 1 or hard and the guarantee, P(the item on pull 1) is (1 − r₅)/3 on
        the character banner and (1 − r₅)/5 on the weapon banner, and the two pities give the same
        counts.
      - From 5★ pity 0 with the 4★ state unknown, plan-end values equal the long-run rate ×
        E[pulls] (renewal–reward), to 1e-11.
      - `research/fourstar_copies.mjs`'s values to 1e-9.
    - **Simulator:** `sim/reference.ts` already draws real trio and pool members. It gains
      tracked-item counts, and the means must fall within 4σ (some 50 comparisons a run: at 3σ one
      run in a few had a false alarm), a mean with no spread in its runs (no copy where one in 10⁵
      would) being left to the counts. Its histogram of copies gives
      P(at least k copies) at each checkpoint, whose two-sided tail must stay above 4σ's
      (6.3 × 10⁻⁵): normal while both expected counts reach 30, else the Poisson tail of the rarer
      side. A scenario with shares that change on one banner covers the chain rows.
    - **Data:** `research/fourstar_items.py` re-run each version for the pools, featured rates and
      the debut rule.
    - **e2e and axe:** a 4★ card with its default roles, edited roles, the panel's values and a
      share-link round trip; the 4★ tab's panel, curves, pulls needed and table agreeing, the gold
      line, the tabs' keys and Starglitter mode; axe on the 4★ tab in both schemes.
11. **4★ targets** (phase 13, §1.9, §2.13), in `plan/targets*.test.ts`, `state/goals*.test.ts`,
    `sim/targets.validate.ts` and `routes/targets.e2e.ts`:
    - **Unchanged plans:** without a target, results are bit-identical to the engine before it.
    - **Brute force:** the pull-by-pull oracle stops a card on its 5★s and its 4★ copies, walked to a
      fixed horizon, with the mass left compared too. To 1e-11 relative on P and 1 − P: a target
      alone, with a 5★, with two weapons and beside another target; copies from an earlier card on the
      same wish and on another; a later card on the target's wish and on another, the character
      counter included; two cards with targets; and the curves after a target. The oracle's plans
      with an unknown 4★ state on several wishes are too slow, so those give it.
    - **Hand checks:**
      - With 4★ pity 9 and the guarantee, P(first copy on pull 1) is (1 − r₅)/3.
      - A target met by earlier cards takes no pulls, and its card's completion is the previous one's.
      - The card's 5★ copies equal the same plan's without the target.
      - With the target on a phase's last card, the whole plan is never behind the same plan with it
        on an earlier one, at any budget.
      - §1.9's reference values, from `research/fourstar_target.mjs`.
    - **Never 100%:** no milestone from a target on reads Guaranteed, at any budget up to the largest
      entry, and P never falls as the budget passes the cutoff.
    - **The two tabs:** a target on the plan's first card has the same chances on both, to 1e-12,
      though separate runs work them out.
    - **Simulator:** the stopping rule in `sim/reference.ts`: every curve within 5σ and the 4★s' mean
      copies within 4σ, on four mixed plans of all three wishes.
    - **e2e and axe:** adding, editing and removing a target, a 4★-only card, several targets, a
      Chronicled card's picker, the phase hint, the Starglitter lock both ways, a milestone assumed
      reached, a reload, a share link, and a plan saved before targets.

---

## 7. Delivery phases

| Phase | Scope | Done when |
|---|---|---|
| 0. Scaffold ✅ | sv project, Tailwind v4, Vitest, Playwright, adapter-static, CI (lint, check, test, build) | empty app deploys |
| 1. Engine core ✅ | pity, character chain, Horner and composition, support analysis, Prob and format, brute-force and rational test oracles | tests 1–4 and 7 pass; `computePlan` works headless |
| 2. Weapon objectives ✅ | weapon chain, both-weapon objectives, min-E solver, switch-timing kernels and recommendation (removed 2026-10-24, §2.4), explainer | tests 5 pass |
| 3. Inputs and state ✅ | starting state, objective cards with reorder, counter helper, counter-2 setting, currency panel, persistence | plans are editable, saved and validated |
| 4. Visualizations ✅ | milestone curves (cumulative and per-pull, budget drag), budget panel, outcome bar, pulls-needed chart, table | e2e passes |
| 5. Starglitter ✅ | cost-domain kernels, Starglitter support analysis, slider UI, Monte Carlo validation | error budget met |
| 6. Polish ✅ | methodology page from `params.ts`, accessibility pass, performance tuning, share links, empty and error states | release |
| 7. Chronicled Wish ✅ | Chronicled pity and chain, one Designated Item per card, brute-force oracle with a third banner, card, pity field, methodology section (§1.7) | brute force agrees to 1e-12; e2e and axe pass |
| 8. Chronicled Starglitter ✅ | the wish's 5★ and 4★ character counts on the card, misses and an exact 4★ list in the cost domain, a third 4★ chain in the support walk and the simulator (§1.7) | error budget met; support search agrees |
| 9a. 4★ copies: research ✅ | `research/fourstar_items.py` and `fourstar_copies.mjs` (done), the standard 4★ weapon count in `params.ts`, and the audit of the collision rule and featured share (§1.8) | constants dated and sourced; audit recorded |
| 9b. 4★ copies: engine ✅ | types, normalization and issues, pools as a top-level input, per-banner DP, active weights, V_k placement, the second worker message (§2.10) | test 10 passes; brute force agrees to 1e-12; typical plans < 50 ms |
| 9c. 4★ copies: UI ✅ | 4★ cards, 4★ start state, the pools outside Starglitter mode, panel rows, table, methodology section, persistence and share links (§4) | e2e and axe pass |
| 9d. 4★ copy counts ✅ | exact P(exactly c copies within N), C0–C6 and R1–R5 (§2.11); the 4★ task in worker slices; the "4★ copies" tab with panel, curves, pulls needed and table (§4.3) | brute force agrees to 1e-12; the simulator agrees; e2e and axe pass |
| 10. Assumed milestones ✅ | assume a chain milestone reached: chances given it within the same count, and the curves in pulls after it (§2.12, §4.3) | brute force agrees to 1e-12 both ways; e2e and axe pass |
| 11. Several Chronicled targets ✅ | any number of targets of one path per Chronicled card, up to the wish's 5★s of that type: min-E designation, order and count progress curves, Starglitter refunds by level, the support walk, the simulator, the card, results and methodology (§1.7) | brute force agrees to 1e-12; min-E matches an independent value iteration; error budget met; e2e and axe pass |
| 12. One phase ✅ | cards grouped into phases, each character card linked to the previous one on its phase: one trio in Starglitter's 4★ stream (linked cards back to back composed as one), the support walk, the simulator and tracked 4★ roles; the phase frames, persistence and share links (§1.7, §4.2) | error budget met back to back; the 4★ oracle agrees from an owned trio; e2e and axe pass |
| 13a. 4★ targets: research ✅ | `research/fourstar_target.mjs`: tails, the phase example, copies from other wishes, the state after a target (§1.9) | §1.9's figures come from a committed script |
| 13b. 4★ targets: curves without a guarantee ✅ | curves that end at a mass left, `guaranteedFrom` = ∞ through the views, formatting and charts (§2.13) | current plans read the same; a made-up unbounded curve reads right in every view |
| 13c. 4★ targets: engine ✅ | the own-wish DP with every level at once, copies from other wishes, the state carried on, starts from a mix of states, support, the 4★ tab's part, the sliced plan task; pull mode, any share, several targets per card (§2.13) | test 11's engine parts pass; the size limit is set from measurements |
| 13d. 4★ targets: UI ✅ | targets on character and weapon cards, 4★-only cards, hints, results, persistence and share links, methodology section (§4) | e2e and axe pass |
| 13e. 4★ targets: Chronicled Wishes ✅ | targets on Chronicled cards, for 4★s in the list | brute force and simulator agree on Chronicled targets; e2e passes |
| 13f. 4★ targets: several per card ✅ | up to three characters or five weapons, within the size limit | brute force agrees with two targets on a card |
| Later | **4★ targets in Starglitter mode** (§1.9); 4★ copies at a fates budget in Starglitter mode; a joint trio for phases linked across another objective (§1.7); primogem income planner; i18n | — |

**Phase 1 notes (2026-10-21).**
- Some items in tests 1 and 4 depend on later phases, so they move there:
  - "R1 with no Fate Point: 154" moves to phase 2. Weapon pity 76–79 is already tested at the
    first-interval kernel.
  - The Starglitter support tests move to phase 5.
  - The check that share links omit the default counter-2 setting moves to phase 3.
- Until phase 2, `computePlan` rejected weapon objectives with a `weapon-unsupported` issue.
- Measured:
  - Brute-force agreement is ≤ 6.3 × 10⁻¹⁴ relative across 7,629 (milestone, N) points, with q as
    small as 6 × 10⁻⁴⁵.
  - P(C6 within 7 pulls) = 2.1898 × 10⁻¹⁸ matches exact rational arithmetic.
  - C6 + C6 + C6 with an Unknown counter computes in ~15 ms.
- "Long-run featured rate" (§1.2) means the **50/50 win rate**: the featured share of 5★s that were
  not guaranteed, the quantity behind the official 55%.

**Phase 2 notes (2026-10-21).**
- Weapon rules (§1.3) live in `model/weapon.ts`. Min-E is a Gauss–Seidel value iteration over the
  288 states (a, b ≤ 5). Ties keep the current chart (tolerance 10⁻¹²).
- The explainer turns the solved table into sentences:
  - without a Fate Point, chart the weapon you need more copies of
  - with a Fate Point toward a weapon that needs x more copies, give it up when the other needs at
    least t(x, g) copies; x = 1 always gives it up
  - x = 2: t = 3, or 2 when the next 5★ is guaranteed featured
  - x = 5: only when guaranteed featured and the other needs at least 4
- The candidate family, as implemented:
  - Holding a Fate Point: keep it, then from pity k give it up and chart the other weapon or
    re-chart the same one. k runs from the start pity ("now") to the last pull of the first
    interval.
  - No Fate Point: hold either weapon and, from pity k (after the start), chart the other.
  - Order of preference: "never" first, then later k.
  - The best option is the first one within 10⁻⁶ of the maximum. This keeps float noise from
    picking a switch point that gains nothing: at 206 pulls, k = 75 beat "never" by 4 × 10⁻⁸.
- Selection order:
  1. an explicit player choice
  2. else the dominant option, when no two options cross by ≥ 0.1 pp at any budget in the
     objective's support; no control is shown
  3. else the best at the budget
  4. else, with no budget, min-E's own first move (A×1 + B×1 with a Fate Point: give it up now)
- An explicit `switchAt` at or below the start pity means "now"; past the last pull it means
  "never". The rule of thumb ("keep while ≥ ~131 pulls remain") is the most common
  budget − (k − start pity) over the budgets where a later switch point wins, for the objective
  alone. It is shown only when that value occurs at least 3 times.
- The rest of test 5's last item (the recommendation following the committed budget, the
  "use recommendation" link) is UI state, so it moves to phase 3. The engine side is tested: a
  recommendation changes with the budget, and an explicit choice survives budget changes.
- Measured:
  - Brute-force agreement is ≤ 3.7 × 10⁻¹⁴ relative across 6,221 (milestone, N) points of weapon
    and mixed plans, with explicit and recommended switch points. P and 1 − P go down to 2.6 × 10⁻⁷³.
  - The per-pull optimum port reproduces the research figures. Largest gap on the grid: 0.515 pp
    (A×2 + B×3, no Fate Point, 414 pulls). It is 0 to 10⁻¹⁵ for every A×1 + B×1 start.
  - C6 followed by A×5 + B×5 with a Fate Point computes in ~33 ms cold. A×1 + B×1 after a C0 takes
    ~6–9 ms per budget change.
- Appendix A's 12.141 was a double rounding of 12.1405; it now reads 12.1405.

**Phase 3 notes (2026-10-21).**
- The editable state (`state/schema.ts`, `UiPlan` v1) is a superset of `PlanInput`. It adds the
  budget inputs, the display precision and the counter helper's history.
  - Saved and shared JSON goes through `sanitizePlan`, field by field. Well-typed values are kept
    even when out of range, so the engine reports them; malformed ones fall back to defaults.
  - Empty number fields reach the engine as NaN and come back as range errors on the right field.
  - Fate Points and chart are stored on each weapon card. Only the first weapon card's are sent, so
    reordering never loses them.
- Validation runs on the main thread on every edit (`validatePlan`, plus UI-only checks for
  currency amounts and the objective count). The worker only computes valid plans.
- Autosave: 250 ms after the last edit, and on tab hide.
- Share links: `#p=` + base64url JSON, without the display precision or the counter helper's
  history. The hash is cleared after loading.
  - If the link replaces a *different* saved plan, the old one is backed up and a banner offers
    "Restore my plan" or "Keep the shared one".
  - The counter-2 setting is stored as null (default) when it equals the default at the display
    resolution of 0.01 pp, so dragging the slider back to 54.49% is not "custom".
- Fate Point control (`state/fatepoint.ts`):
  - With a Fate Point, the rows are fixed by the held chart. Without one, they are framed on chart
    F: the player's explicit hold, else the recommendation's. "Now" means charting the other weapon
    from the start, so picking it doesn't flip the labels.
  - The weapon to chart after switching is left to the engine (the better one at the budget).
  - The k field shows the selected or recommended k; otherwise 62, where soft pity starts. Without
    that rule the best timed option is usually k = start + 1, which only restates "Now".
  - When the recommendation falls outside the framing, it is described in words, with a "Use
    recommendation" link.
- Counter helper (`model/history.ts`):
  - It replays won / lost / guaranteed / Radiance from counter 1.
  - Impossible steps get a warning and are replayed as the nearest possible result: anything after a
    loss counts as guaranteed, a loss or win at counter 3 counts as Radiance, and "guaranteed"
    without a prior loss counts as a win.
  - The history is saved locally (not shared), so new 5★s can be appended later.
- Currency: the formula is unchanged. A hint noted that Paimon's Bargains sells at most 5
  Intertwined Fates a month for Starglitter. *That was wrong and was removed in phase 5:* the
  Starglitter Exchange has no monthly limit on fates (§1.5); the limit of 5 is the Stardust
  Exchange's.
- The results column shows a minimal "At your budget" list until phase 4: every milestone with
  exact Impossible / Guaranteed badges and its support.
- Moved to phase 4: the phone's sticky budget bar and committing the budget on releasing the budget
  line (they need the slider and chart). Links from the counter-2 setting to the Methodology page
  move to phase 6.
- `#lib/...` subpath imports need explicit file names (`#lib/engine/index.js`,
  `#lib/state/plan.svelte.js`): Vite resolves directories and extensions, but TypeScript does not
  for package `imports`.
- Measured: typical plans compute in 15–20 ms in the worker. 10 Playwright tests cover building,
  validation, autosave, share links, reordering (buttons and drag), currency, the counter helper,
  the counter-2 setting, Fate Point stickiness and phone width.

**Phase 4 notes (2026-10-21).**
- Colors (`charts/palette.ts`):
  - One categorical slot per objective, from the dataviz skill's validated default palette in its
    fixed order (blue, orange, aqua, yellow, magenta, green, violet, red). Hues are never cycled,
    so `MAX_OBJECTIVES` drops from 10 to 8. Saved plans with more objectives are cut to 8 on load.
  - Milestones step through an OKLCH lightness ramp at the slot's hue: darker for later milestones
    in light mode, lighter in dark mode. Chroma is capped at 0.16 and reduced only as far as the
    sRGB gamut needs. Steps are at most 0.12, so two milestones don't jump from pastel to
    near-black. A lone milestone keeps the slot color.
  - Validator results, on #ffffff and #1a1815:
    - The categorical slots pass in both modes. Light mode warns on contrast for aqua, yellow and
      magenta, so the legend, direct labels and table carry identity there.
    - Ramps pass for 2, 4 and 7 milestones in all eight hues and both modes. At 11 (A×5 + B×5 +
      completion) adjacent steps are ΔL 0.038, under the 0.06 target. That is accepted, with the
      legend, labels and table as relief.
  - Unit tests check monotone lightness, the step limit, the hue, and 2:1 contrast for every ramp
    of 2–11 milestones.
- Milestone curves:
  - Paths are drawn at every integer N. Ticks under the axis mark "possible from" and ringed dots
    on the 100% line mark "guaranteed from".
  - The plot is a keyboard slider: arrow keys move a readout of every visible curve, also given as
    `aria-valuetext`.
  - Legend buttons hide series, but never the last one shown.
  - With at most four series, direct labels sit at the 50% crossing (else 75%, then 25%) and are
    skipped where they would collide. The caption explains their dots as well as the guarantee's.
  - The x-axis brush became a **Likely range | Full range** toggle. A brush adds little for one
    axis of pull counts; it can return in phase 6.
- Budget preview: dragging the budget line (or the phone's slider) sets `store.preview`. Every
  panel reads `store.shownBudget` and recomputes its views from the existing result, without
  calling the engine. Releasing commits the budget, which recomputes the recommendations. The handle
  also takes arrow keys, Page Up/Down, Home and End. In currency mode it is read-only.
- At your budget: Fate Point odds for Never / Now / k stay in the card's control. The panel states
  the strategy its numbers assume and why ("best at this budget", "your choice"), plus the
  recommended chance when the player's choice differs. A/B copy odds are rows of the objective's
  table rather than a sub-table.
- "Where you'll end up" (`outcomesAt`): neighbouring chain steps are differenced on whichever side
  is smaller, and steps the support analysis rules out are exactly 0. The bar hides segments under
  0.05%; the list below it keeps them.
- `d3-array` was not needed; only `d3-scale` and `d3-shape` are dependencies.
- Measured:
  - 120 unit tests (new: `state/results.test.ts`, `charts/palette.test.ts`). The outcome
    distribution sums to 1 within 10⁻¹² at every budget. A guaranteed featured 5★ takes 62.30
    pulls on average.
  - 15 Playwright tests. New ones cover budget drag (preview, then commit on release, plus keys),
    curve view, range and legend, the keyboard readout, pulls-needed against the table, table sort
    and copy, the outcome bar summing to 100%, and the phone budget bar.
  - Charts re-render without recomputing while dragging. A six-milestone plan computes in ~14 ms.
    The static build is 364 KB.

**Phase 5 notes (2026-10-21).**
- Model, as built (§1.5, §2.6, §2.7): Starglitter-mode curves are in fates. 4★ refunds are a
  distribution per pull count (`model/starglitter.ts`), not the planned deterministic `E_t(L)`: the
  featured trio is tracked by owned count, with C6 odds per 4★ state (not exact; fixed in the review
  fixes below), the off-banner pool by expected ownership. 5★ refunds are exact
  per branch, with earlier losses carried as a marginal distribution (`StandardLosses`). The
  composer (`plan/cost.ts`) works on deficit distributions per carried state, with the 5★ pull's
  4★ loss c and one step of headroom. Carried states the kernel can't tell apart are summed before
  the milestone convolutions.
- Changes to the plan: whole Starglitter instead of micro-Starglitter (every refund is an integer);
  no headroom in κ (one step back within an objective instead); offsets stay distributions in
  Starglitter between objectives (no re-binning to fates); FFT above 4 × 10⁶ products with a 10⁻¹²
  floor; two-weapon strategies chosen in pull mode at the budget's equivalent in pulls.
- Support (`plan/support-sg.ts`): whole-plan best and worst walks. They prune paths that an
  explored path provably covers (lower requirement and d in the best case; higher requirement,
  fewer losses and extra pulls that outweigh their possible refunds in the worst case), which
  leaves every threshold unchanged.
- Validation (`npm run validate`, scale 1, 27 tests, all passing). Starglitter off: max z 2.78
  over four scenarios, no run outside the support. Starglitter on, max |Δ| against the simulator
  (1–2 × 10⁶ runs, σ ≈ 0.03–0.05 pp):

  | Scenario | max \|Δ\| (pp) |
  |---|---|
  | Pinned: pity 73, guaranteed, C0 → C1, t = 0 | 0.038 |
  | C0, t = 0 / 0.5 / 1 | 0.096 / 0.066 / 0.071 |
  | C2, t = 0 / 1 | 0.088 / 0.054 |
  | C1, t = 0.25; C1 from C0 with 3 leftover | 0.058; 0.045 |
  | R1, t = 0 / 1; R5, t = 0 | 0.078 / 0.081; 0.165 |
  | R1 + R1, t = 0.5, budget 40 | 0.083 |
  | C1, R1, C0, t = 0.25 | 0.089 |
  | C6, t = 0 / 0.5 / 1 | 0.157 / 0.109 / 0.086 |
  | C6 + R5, t = 0 | 0.176 |

  The largest error beyond 2σ is about 0.10 pp (C6 + R5), within the 0.2 pp budget. No simulated
  run falls outside the support. The 4★ tables match a direct simulation in mean; their spread is
  narrower at t = 0 over long runs (sd 10.8 vs 12.6 at 400 pulls). This was put down to expected
  pool ownership; the review fixes below trace it to the trio's C6 odds.
- Performance: see §2.9. The C6 + R5/R5 + C6 + R5/R5 plan misses the 500 ms target at t ≤ 0.5
  (about 560 ms cold); one-weapon cards and every smaller plan are within it. Optimizations were
  checked to leave results unchanged: 20 plans against the earlier engine, identical supports and
  CDFs within 3 × 10⁻¹⁵.
- UI: a "Count Starglitter from these pulls" toggle and the "Other characters already at C6"
  slider in the budget panel (`StarglitterControl`), with a live 4★ payback per banner and a "How
  Starglitter is counted" note; a Starglitter toggle in the phone bar. Every results view switches
  its unit to fates, the "Pulls needed" chart becomes "Fates needed", and a footnote states the
  approximation. Fate Point option chances stay in pulls and say so. Share links carry the setting
  only when it is on.
- Corrected: the phase 3 hint about a monthly limit on Starglitter fates (Phase 3 notes).
- Measured: 143 unit tests (new: `model/starglitter.test.ts`, `dist/cost.test.ts`,
  `plan/starglitter.test.ts`, and Starglitter cases in the schema and share tests) and 16
  Playwright tests (new: Starglitter mode). `npm run validate` takes about 6 minutes.

**Phase 6 notes (2026-10-21).**
- Methodology page (`/methodology`): every figure is computed from `params.ts` by
  `engine/methodology.ts`: pity rates, means and the soft-pity share; the Radiance chain, its
  priors and long-run rates; the weapon outcome table and the min-E rules (from the explainer);
  4★ rates, the measured mix and refund shares. A chart of the 5★ rate per pull and when the 5★
  comes, with a keyboard readout and a table of every pull. The Starglitter validation table is
  recorded from the release run (`STARGLITTER_VALIDATION`), and a unit test keeps it within the
  error budget. Linked from the header, the footer, the counter-2 setting and the Starglitter note.
- States: a share link that can't be read says so and leaves the plan unchanged; blocked storage
  is reported and the planner still works; an engine error shows an alert with the technical
  details folded away; unknown paths get a not-found page (adapter-static `404.html` fallback).
- Accessibility: axe-core found scroll regions that keyboards could not reach (wide tables now
  sit in focusable labelled regions), a slider nested in the chart's pointer surface (the
  keyboard slider is now its own overlay), the budget handle under 24 px, and outcome-bar labels
  drawn in ink on the segment color (they now sit on their own surface). Also added: a skip link
  to the results, a `main` landmark, reduced motion for the reorder animation, and forced-colors
  styles for selected segments, tabs and switches, while chart marks keep their colors.
- Performance (§2.9): the pull-mode stages stop at the last weapon objective in Starglitter mode;
  the strategy curves reuse their buffers across budgets; the FFT does its length-2 butterflies
  without twiddles. 7–9% off the extreme plan cold and 8–11% warm, and no smaller plan is slower.
  Tried and dropped: a fused single pass in the 4★ stream and a joint pass over the short and long
  deficits (no gain, and slower on small plans). Results are bit-identical: 25 plans against the
  phase 5 engine, identical supports and CDFs.
- Support search (§6.4): of 23 cases tried, "guaranteed from" was exact in 18 and 1–2 fates late
  in the rest (C0 at t = 0.75: 178 vs 177; C0, then a second character's C6 copy, at t = 0.75 from
  pity 75: 193 vs 191); "possible from" was exact in all. The test keeps the 15 that run in
  seconds; the search needs too much memory for multi-objective plans at t = 0, where every pool
  is large.
- Release validation (`VALIDATE_SCALE=10`, 27 tests, all passing, 55 minutes). Starglitter off:
  max z 3.38 over four scenarios, no run outside the support. Starglitter on, max |Δ| against the
  simulator (10–20 × 10⁶ runs, σ ≈ 0.011–0.016 pp), now on the methodology page:

  | Scenario | max \|Δ\| (pp) |
  |---|---|
  | Pinned: pity 73, guaranteed, C0 → C1, t = 0 | 0.017 |
  | C0, t = 0 / 0.5 / 1 | 0.071 / 0.029 / 0.021 |
  | C2, t = 0 / 1 | 0.123 / 0.043 |
  | C1, t = 0.25; C1 from C0 with 3 leftover | 0.040; 0.055 |
  | R1, t = 0 / 1; R5, t = 0 | 0.029 / 0.021; 0.027 |
  | R1 + R1, t = 0.5, budget 40 | 0.065 |
  | C1, R1, C0, t = 0.25 | 0.039 |
  | C6, t = 0 / 0.5 / 1 | 0.092 / 0.037 / 0.028 |
  | C6 + R5, t = 0 | 0.115 |

  The largest error beyond 2σ is 0.095 pp (C2, t = 0), within the 0.2 pp budget. No simulated run
  falls outside the support. With ten times the runs most gaps shrank toward the noise (R5 0.165 →
  0.027 pp), so much of the phase 5 figures was noise. What remains is systematic, for characters
  at t = 0 (z up to 15 for C2 and C6): the 4★ tables are too narrow over long runs (sd 10.8 vs
  12.6 at 400 pulls, as in phase 5). This was put down to expected pool ownership; it was the
  trio's C6 odds (see the review fixes below).
- Measured: 150 unit tests (new: `engine/methodology.test.ts`, `plan/support-sg.test.ts`) and 35
  Playwright tests (new: methodology, states, and 15 accessibility runs). The static build is
  532 KB.

**Review fixes (2026-10-21).** A Codex review of the whole codebase (GPT-6.1 Sol, xhigh;
`research/reviews/`) made nine findings. All nine checked out and are fixed, each with a test that
fails without its fix.
- Starglitter cache (`plan/compute.ts`): the Starglitter prefix key now carries each character
  objective's starting constellation, since a first copy refunds nothing. C0 and C0 → C1 pull the
  same copies and used to share offsets.
- 4★ trio (§1.5, §2.6): the C6 odds came from the marginal count of featured drops and were
  applied alike to every 4★ state, losing the link between a member's copies and what it had
  paid. The stream now carries the copies of every unmaxed member (sorted, capped at 7; 120 states
  with three unmaxed) and runs what drops apart from when (`Q_L = Σ_n P(n 4★s) · D_n`). The
  off-banner pool's expected ownership now follows the 4★s so far rather than the pulls. A new
  oracle (`engine/testing/fourstar.ts`) walks pity, the 4★ guarantee, every member's copies and the
  4★ count pull by pull, and the stream matches it to 10⁻⁹ relative. This, not expected pool
  ownership, was the narrow spread noted in phases 5 and 6.
- Precision floor (§2.8): complements and differences of Starglitter-mode chances (`flip`,
  `stopAt`) and the per-fate tooltip keep the 10⁻¹² floor. "No milestone yet" showed
  5.2 × 10⁻¹² % at 172 fates as if resolved.
- Share links: milestone chips are listed only for ranges within the game's limits. A target of
  2³² now shows the input error instead of crashing the card, also after a reload (the plan is
  saved before it renders).
- Strategy (§2.4): with no Fate Point, a timed switch to the chart already held resolves to
  "never" with that chart. It used to match no option and throw. Every well-typed choice now
  resolves.
- Worker (§2.9): the generation advances when input is queued, not when it is sent. A response to
  older input that arrives during the debounce is dropped and "computing" stays on.
- Fate Point control: an explicit choice that falls short of the dominant option keeps the control
  and its "Use recommendation" link. Only an option within 0.1 pp of the best everywhere is called
  the best at every budget.
- Curves: the x-range holds while the budget line is dragged. It grew with the preview, so the line
  chased the pointer (one drag to the edge of a 200-pull range set 1,500). Hidden series are
  reconciled with the milestones and never all hidden, so removing the one shown no longer blanks
  the chart.
- A second review, of the fixes, made three findings. All three checked out:
  - The 4★ stream cut drop counts entry by entry, against the counts' own largest entry. Every
    count feeds every refund entry, so those cuts added up: after 20 pulls at t = 1, P(82
    Starglitter) lost 7 × 10⁻⁶ of itself. Over 1,500 pulls they compounded to 4.7 × 10⁻²⁴ of the
    largest entry (2.2 × 10⁻²⁴ before the review). The counts now lose at most a fixed total per
    pull, against the refund's largest entry: at most 6.7 × 10⁻²⁵ over 1,500 pulls. §2.8 now
    states the cut as the absolute bound it is. A test checks the bound against an exact walk at
    t = 1 over 1,500 pulls.
  - An outcome step's floor is the sum of two curves' floors (2 × 10⁻¹²), but its nines claimed
    1 − P < 10⁻¹². The floor is now rounded up to a power of ten.
  - Reconciling hidden series cleared the set before reading what to keep, which is derived from
    it. Removing a hidden milestone showed the others.
- A third review found the 4★ cut still not bounded over long runs away from t = 1. On the weapon
  banner at t = 0, after 1,500 pulls, an entry was 2.1 × 10⁻²⁴ of the largest below the uncut
  stream. Cuts sized against the current largest entry have no cumulative bound, since that
  entry shrinks as the distribution spreads. Both cuts are now absolute budgets: 10⁻³⁰ of
  probability per pull from the drop counts, and 10⁻³⁰ per 4★ from the refund states. After L
  pulls no entry is low by more than 2L × 10⁻³⁰, and none is high (§2.8). Over 1,500 pulls the
  worst entry is 1.6 × 10⁻³⁰ below the uncut stream (t = 0 and 0.5, both banners) and 4 × 10⁻³¹
  below the exact walk (t = 1). The stream is as fast as before, within 5%.
- Validation (`VALIDATE_SCALE=10`, 27 tests, all passing, 55 minutes) ran on the first round of
  fixes. The later changes to the cuts move values by under 10⁻²³. Starglitter off: unchanged,
  max z 3.38. Starglitter on, max |Δ| against the simulator, where it changed by more than
  0.001 pp (now on the methodology page):

  | Scenario | Phase 6 (pp) | Now (pp) |
  |---|---|---|
  | C2, t = 0 | 0.123 | 0.090 |
  | C6, t = 0 / 0.5 | 0.092 / 0.037 | 0.049 / 0.023 |
  | C6 + R5, t = 0 | 0.115 | 0.084 |
  | R1, t = 0 | 0.029 | 0.025 |

  The largest error beyond 2σ is now 0.058 pp (C2, t = 0), down from 0.095. The 4★ tables now
  match the simulator in spread as well as in mean. For characters at t = 0, at 400 pulls, the sd
  is 12.65 vs 12.63 and the worst CDF gap is 0.10 pp; before, those were 10.78 and 4.21 pp. What
  remains for characters at t = 0 is at C0 near 86 fates (0.071 pp, z 6.4), unchanged by the fix.
  On the weapon banner at t = 0 the tables stay a little wide over long runs (sd 6.88 vs 6.54 at
  400 pulls, CDF gap 1.4 pp). Their only approximation left is expected pool ownership.
- Performance (§2.9): the extreme plan is 4–17% slower cold than before the review (566 vs
  504 ms at t = 0.5), and R5/R5 alone 45–51%. The character-banner stream got faster and the
  weapon-banner stream slower. Plans with one-weapon cards are within 3% except at t = 1 (+12%).
- Measured: 159 unit tests (new file: `worker/client.test.ts`) and 37 Playwright tests.

**UI follow-ups (2026-10-22).**
- The gold line on the curves is now the pull count the results read at, apart from the budget
  (§4.3). It is draggable in currency mode too, which could not be dragged before. Dragging no
  longer commits a budget, so the preview state is gone: the engine keeps comparing strategies at
  the budget, and the views recompute from the existing result. The "Assumes" line says "best at
  your budget" and stays while exploring; it drops the recommended option's chance, which is at the
  budget. The phone bar's slider does the same, with a Reset button.
- The **Likely range | Full range** toggle is gone; the curves always run to the last guarantee.
  Measured from pity 0 with no budget, stopping at the 99.9th percentile (rounded up to a step of
  10 to 100) saved about 3% of the width for one copy (C0 2.8%, R1 2.6%), 5–19% for the other
  single targets (C3 4.8%, C5 19.2%: the rounding step decides much of it), 10–14% for A1 + B1,
  C0 + R1, C2 + R1 and C0 × 3, 19% for C6 + R5 and 27% for two of those. Starglitter mode saved
  more past one copy (7–26%: R2 7.1%, C5 26.4%, C6 + R5 25.8%), since Guaranteed assumes the least
  Starglitter; for C0 it saved 1.7%, and for R1 the old range was 0.7% longer. Past the 99.9th
  percentile the curves are within 0.3 px of the 100% line, but that is where the Guaranteed dots
  are.
- One milestone highlight, shared by every view and the objective chips (§4.3).
- "Where you'll end up" and the budget panel's milestones read down columns (CSS columns; the panel
  rows became an ARIA table of divs so they can flow).
- Wide and ultrawide layouts (§4.1). The results grid needed `grid-cols-1`: an implicit column
  grew to the table's 34rem minimum and overflowed phones.
- Measured: 158 unit tests and 41 Playwright tests (new: exploring a currency budget, the shared
  highlight, the ultrawide layout and its axe run).
- Second round:
  - The curves and pulls needed are stacked on one x frame (`charts/frame.ts`,
    `PullCharts.svelte`): the same 46 / 18 px margins and the same range, held for both while
    either gold line is dragged. Pulls needed lost its `.nice()` domain and its side columns; names
    and pulls moved onto a line above each row, so the curves keep their full width.
  - Pulls needed's gold line drags, and either chart's dashed budget line goes back on click. The
    curves' "budget" label sits on the side away from the gold line, whose drag strip would
    otherwise cover it.
  - Nothing moves when exploring starts or stops: the heading keeps one form ("At N pulls"), the
    "your budget" badge and the "Back to budget" button share one cell, the footnotes no longer
    change, and the recommended option's chance stays (now "at your budget"). "Make N the budget"
    became "Use N from the charts" beside the budget field. The phone bar keeps its Reset button's
    space, so the slider no longer shrinks under the finger as sliding starts. The old line was
    missing the space before "·": Svelte drops whitespace at the start of an `{#if}` block.
  - The budget field steps by 1, not 10. Its `step="10"` also made the browser call 5 pulls
    invalid ("the two nearest valid values are 0 and 10").
  - Measured: 158 unit tests and 45 Playwright tests (new: both charts stacked and aligned at 1280
    and 1920 px with drag and click-back, no movement when exploring at 390, 1280 and 1920 px, and
    the budget stepper).
- Review (Codex, GPT-6.1 Sol xhigh; `research/reviews/2026-10-22-codex-ui-review-*`): four
  findings, all verified and fixed.
  - The phone slider's maximum left out the pull count shown. Explore to 360 on C1, then shorten the
    plan to C0: the results stayed at 360, but the slider stopped at 180. It now includes the count
    and, like the charts, holds its range while dragged.
  - A second pointer could take over a drag, and either chart's release let go of the shared range
    while the other was still being dragged, so the range shrank under the first finger. `axisDrag`
    follows one pointer and ends without moving on a cancel or a lost capture; `PullCharts` allows
    one drag at a time.
  - The phone bar's count changed width at a digit boundary (99 → 100), moving the slider under the
    finger. The count is now as wide as the largest one the slider reaches.
  - The range figures above had skipped C3–C5 and claimed 9–14% for C1–C6; corrected from a full
    rerun.
  - Measured: 163 unit tests (new: `charts/frame.test.ts`) and 46 Playwright tests (new: the phone
    bar holding still and reaching any count shown).
- Third round:
  - Dragging an objective down left it held and needed a much longer drag than going up. The list
    reordered during the drag, and moving the held card's DOM node dropped the handle's pointer
    capture, so the release never arrived. The swap test also used the pointer, which sits at the
    card's top, against the neighbor's middle: going down, the pointer had to cross the whole held
    card first. Now the card follows the pointer, the cards it passes slide out of its way, and the
    list reorders only on release (`flip` lands the card from under the pointer). A card passes a
    neighbor once its leading edge crosses the neighbor's middle, the same distance both ways. The
    page scrolls near the window's edges, and Escape puts the card back.
  - "Clear all amounts" in the currency budget empties every field (an empty field counts as 0).
  - The milestones table no longer sorts: its rows keep the plan's order. With the header buttons
    gone it needed `ScrollTable` to stay keyboard-scrollable at phone width (axe).
  - The curves lost the "possible from" ticks under the x axis: 2 px marks that sat bunched near 0.
    Pulls needed and the table still show "possible from".
  - The counter helper works from the latest 5★s instead of every one since 5.0 (§1.2). Its saved
    list became `{ results, sinceV5 }`, newest first. When they leave the counter open, the plan can
    take the **odds of each counter** they leave (§1.2): a third kind of starting counter,
    `{ recent }`, which the engine turns into odds and expands like Unknown. `NormalizedPlan` now
    carries either a counter or the odds, so Unknown is expanded there too; the brute-force oracle,
    the path enumerator and the simulator read the same odds.
  - Tests: the possible counters against every reachable start state for every sequence of up to
    six results; the odds against Bayes' rule by path enumeration from a power-iterated long run,
    for every sequence of up to five results at w₂ = default, 50%, 75% and 100%; a plan with odds
    against the odds-weighted mix of fixed-counter plans; two odds plans in the brute-force set.
  - The methodology page shows the odds for four short sequences, computed by the engine.
  - Once the counter is settled, or the list goes back to 5.0, earlier 5★s can't change it: the
    helper's add buttons give way to a green "Settled: counter X" box (a new `ok-soft` token), and
    focus moves from the button just pressed, now gone, to "Use counter X". Undo brings the
    buttons back. axe also scans the settled dialog in both schemes.
  - The helper takes three results instead of four: **featured**, lost 50/50 and Capturing
    Radiance. Whether a featured 5★ won its 50/50 or was guaranteed follows from the 5★ before it,
    so labelling it again only invited contradictions; the list now shows which it was. Only the
    oldest entry lost anything. "Guaranteed" there said the 5★ before it was a loss, exactly the
    odds of entering that loss too (the long run's guaranteed states are its losses' after-states),
    and "won" said it wasn't, less than entering it. Either now takes that one extra entry.
  - Fixed: back to 5.0 the replay started without a guarantee, but one from a 50/50 lost before 5.0
    carried over. A first 5★ since 5.0 entered as guaranteed was flagged impossible and counted as
    a win (counter 0, not 1), and "no 5★s since 5.0" switched the planner's guarantee off. The
    helper now asks whether the last 5★ before 5.0 was a lost 50/50 when it matters (§1.2), and the
    saved helper list keeps the answer (`lostBeforeV5`).
  - Tests: the replay against every reachable start for every sequence of up to seven results,
    now also whether each featured 5★ is shown as won, guaranteed or either; Bayes' rule for
    every sequence of up to six; the 5.0 start with and without the carried guarantee, and
    unanswered. The browser tests answer the 5.0 question both ways, and axe scans it.
  - The methodology page's odds examples are five sequences of the new results.
  - The helper's list reads in time order. It was numbered 1, 2, 3 down from the latest, the
    reverse of the events, with no hint of where a new entry would land. Now the oldest is at the
    top and the latest is tagged at the bottom, so the counter after each 5★ reads down to the
    current one. "Undo last" became a remove button on the top entry, and the settled box moved
    below the list, next to "Use counter X".
  - The add buttons first moved into a shaded slot above the list, which still read as a toolbar.
    Now the list's first row is an insertion row: outlined with dashes, the height of an entry,
    a + where the entries have their dot, and the results as small buttons. A pick slides in just
    below it (`slide`, off with reduced motion), and the list scrolls to it. "No earlier ones since
    5.0" became "or none since 5.0" in that row; it turns the row into a "Start of 5.0 (2024-08-28)
    → counter 1" row with the question about 5.0 under it and a remove button. Focus follows
    whichever control replaced the one pressed: "Use counter X" on settling, the question on
    "none since 5.0", the next remove button after removing.
  - The helper no longer takes an impossible entry and then warns about it: the add row disables
    a result that would make a step impossible, with the reason under it. For an open list only a
    loss right before a loss or a Radiance can be one (tested exhaustively, §1.2). Warnings stay
    for lists that turn impossible later.
  - Measured: 181 unit tests and 48 Playwright tests (new: dragging down and back up with the
    held state cleared, Escape, clearing the currency, the helper settling from recent 5★s, using
    its odds, and the question about 5.0).
- Review (Codex, GPT-6.1 Sol xhigh; `research/reviews/2026-10-22-codex-helper-review-*`): four
  findings, all verified and fixed.
  - A counter settled at w₂ = 100% went to the plan as a plain counter, which stayed put when the
    setting changed: lost, featured, lost settles 2 at 100% but leaves 2 or 3 (52.3% / 47.7%) at
    the default. The plan now keeps the 5★s unless the list goes back to 5.0 (§1.2).
  - Removing or moving an objective from the keyboard while dragging another left the drag's
    indices stale, and the release moved a card that was gone, breaking the list. The drag now
    ends, the card back in place, whenever the list changes under it.
  - The helper and the starting state rounded 99.98% up to "100.0%". The odds now go through
    `formatProb` (§3): "> 99.9%" and "< 0.1%".
  - The warning for a loss at counter 2 with w₂ = 100% said the 50/50 "ends in Capturing
    Radiance", though half of them are won. It now says Radiance replaces every would-be loss.
  - Found while checking them: pressing "Lost 50/50" from the keyboard disabled the button in
    focus, and "Clear" removed itself, both dropping focus to the page. Focus now moves on to the
    add row.
  - Measured: 182 unit tests and 49 Playwright tests (new: a settled counter following the
    setting, near-certain odds, a list changed under a drag, focus after Lost and Clear).
- Second review (`research/reviews/2026-10-22-codex-helper-fix-review-1-*`): three findings, all
  verified and fixed.
  - A list back to 5.0 still went to the plan as a plain counter, so a setting that made it
    impossible went unnoticed: lost, featured, lost from 5.0 gives counter 3 at the default, but
    at w₂ = 100% counter 2 can't lose. The plan now keeps those 5★s too, with the 5.0 start, and
    the engine reports the impossible step.
  - "Fix it in Find my counter" couldn't be done for a shared plan: the helper opened this
    browser's own list, which share links don't carry. It now opens the 5★s behind the plan's
    counter.
  - Older: the Unknown prior, solved by elimination, rounded counter 3 below 0 just under
    w₂ = 100% (−5.6 × 10⁻¹⁷ at 99.999 999 999 999 99%, where it is 2.2 × 10⁻¹⁷), which dropped it
    from the possible counters and the plan. It is now in closed form (§1.2).
  - Measured: 184 unit tests and 50 Playwright tests (new: the prior at every setting and near
    100%, the 5.0 evidence in the engine, saved plans and share links, and in the browser a shared
    plan's 5★s turning impossible and opening in the helper).
- Third review (`research/reviews/2026-10-22-codex-helper-fix-review-2-*`): two findings, both
  verified and fixed.
  - Older: the counter-2 setting kept any value typed or loaded, but every view rounds it to 0.01%.
    99.9999% showed as 100.00% in the field and the results chip, while losses at counter 2 stayed
    possible. It is now stored on the field's 0.01% steps (§1.2).
  - 5★s back to 5.0 without the answer about before 5.0 meant "no" to the engine but "unanswered"
    to the helper. One rule (`asksBeforeV5`, which `evidenceStart` applies to kept 5★s) now serves
    the helper, the engine and the starting state: the answer counts only where the 5★s leave it
    open, and the engine asks for it there.
  - Measured: 187 unit tests and 50 Playwright tests.
- Fourth review (`research/reviews/2026-10-22-codex-helper-fix-review-3-*`): one finding, verified
  and fixed, which uncovered an older bug.
  - Where the 0.01% steps left the stored setting as it was (99.9999 typed over 100%), the number
    field kept showing 99.9999 while the engine used 100%.
  - Older: the field couldn't be typed into at all. Each keystroke stored a value and rewrote the
    field in 0.01% form, so "9" became "9.00" and 99.9999 typed out came to 9.05. The field now
    shows the stored setting except while it is typed in, and again on Enter or leaving it.
  - Measured: 187 unit tests and 51 Playwright tests (new: typing into the field).
- Fifth review (`research/reviews/2026-10-22-codex-helper-fix-review-4-*`): one finding, verified
  and fixed. The field skipped the stored setting whenever it had focus, edited or not, and
  Chromium fires no `change` on Enter without an edit: a share link opened while it had focus left
  the old setting in it until it was left. It now skips only during an edit (from typing to Enter
  or leaving it), and Enter ends one. Measured: 187 unit tests and 51 Playwright tests.
- Sixth review (`research/reviews/2026-10-22-codex-helper-fix-review-5-*`): one finding, verified
  and fixed. A plan replaced during an edit (a share link opened on the page) left the edit open,
  and the field showed its digits instead of the new plan's setting. An edit now belongs to the
  plan it began in and ends when that plan is replaced. Measured: 187 unit tests and 51 Playwright
  tests.
- Seventh review (`research/reviews/2026-10-22-codex-helper-fix-review-6-*`): no issues found.

**Fixed min-E for two-weapon objectives (2026-10-24).** Switch timing is gone; every two-weapon
objective follows min-E from its first pull (§2.4, decision and reasons there).
- Removed: `plan/strategy.ts` (candidates, recommendation), `state/fatepoint.ts` and the
  `FatePointControl` card control, the per-objective `fatePoint` choice in saved plans and share
  links (dropped by sanitizing; there are no saved plans to migrate), and the "Assumes…" line in the
  budget panel.
- Engine: one kernel per objective again, with an ordinary first interval, so the split first
  interval and its support segments are gone and Starglitter `rMin` is exact. Starglitter mode no
  longer runs the pull-mode stages that only fed the recommendation.
- The budget left `PlanInput`: the strategy was its only engine use. Its validation (`budget-range`)
  moved to the main thread's input issues, and budget edits don't recompute (§2.9).
- `PlanResult.strategies` keeps each two-weapon objective's start, first move and rules; the card
  words the first move (`state/strategy.ts`).
- Measured on the §2.4 grid: min-E is never above the per-pull optimum, at most 4.516 pp below it
  (A×1 + B×1, Fate Point, 206 pulls) and at most 1.803 pp elsewhere. A×1 + B×1 with a Fate Point
  takes 2.5625 μ = 136.454 pulls on average. The simulator's "R1 + R1, Fate Point toward A"
  scenario, now under min-E, still agrees.
- min-E now also considers re-charting the same weapon (cancelling the course gives up its Fate
  Point), which the per-pull optimum always allowed but the solver and its brute-force check left
  out. It helps only with the guarantee and at least 3 copies of one weapon wanted (§2.4): E for
  fresh A×5 + B×5 drops from 11.9913 to 11.9667, by up to 0.078 5★s in any state, and the A×2 + B×3
  gaps from 0.539 / 1.043 pp to 0.139 / 0.730 pp. Worst cases are unchanged. The card words that
  first move as "Give up the Fate Point toward A and chart A again".
- 178 unit tests (the switch-timing and control tests went; the min-E gap, mean-pulls, first-move
  and re-charting tests are new; the brute force covers all three moves) and 51 Playwright tests
  (the control's test now checks the card's strategy line).
- Review (`research/reviews/2026-10-24-codex-min-e-review-*`): one finding, verified and fixed. A
  currency budget in Starglitter mode still sent a computation on every currency edit: the
  engine input reads the Starglitter left over through the whole currency breakdown, and a new
  input object re-ran the request. The store now sends one only when the input's JSON changes,
  and coming back from an input error to the input last sent sends none. Measured: 178 unit tests
  and 52 Playwright tests (new: currency edits send no computation, a new Starglitter remainder
  does).
- Second review (`research/reviews/2026-10-24-codex-min-e-fix-review-1-*`): no issues found.

**Phase 7 notes (2026-10-24).** Chronicled Wish objectives, one Designated Item per card (§1.7).
- Review (Codex, GPT-6.1 Sol xhigh; `research/reviews/2026-10-24-codex-chronicled-review-*`): no
  issues found. It checked the rules against Fandom, HoYoLAB and the Luna VIII wish notice, ran the
  unit tests, and matched mixed Event and Chronicled plans against the brute force to 3.8 × 10⁻¹⁴.
- One point it set aside is fixed: switching a card's path kept its Fate Point, though a Fate
  Point toward a character can never count toward a weapon. From pity 80 with that Fate Point, a
  weapon R1 showed "Guaranteed" at 10 pulls instead of 52.38% (certain at 100). The switch now
  resets it, and the card's e2e test checks that.
- Measured: 196 unit tests and 55 Playwright tests.

**Phase 8 notes (2026-11-09).** The Chronicled Wish in Starglitter mode (§1.7).
- Research (`research/chronicled_fourstar.py`): Paimon.moe's upload validator checks only 5★
  pulls, so the Chronicled 4★ mix is unbiased. 4★ characters are 49.947% of 4,166,408 4★s (SE
  0.024%), uniform within each wish's list; 4★ pity has the Character Event's shape (the naive
  per-pity rates read 5.6–6.1% because each upload's unfinished interval is dropped, so the official
  5.1% stays).
- The first simulator pass (`VALIDATE_SCALE=1`) found a systematic bias at t = 0: the curves ran
  0.22 pp high on a Chronicled C0 (z = 7.7), with z 6–8 in every t = 0 scenario, fading toward
  t = 1. Its cause was the 4★ list's independent-drops approximation; with the list exact
  (`ListRefunds`) the same scenarios gave z 2.5 (C0), 2.4 (R1) and 3.3 (C0, then R1).
- All four Chronicled C6 scenarios kept a common 0.16–0.20 pp pattern whatever the list size. With
  seed 7 the model was 0.16 pp below the simulator at C5–C6, with seed 11 0.19–0.20 pp above at C2:
  shared simulation noise, since every scenario draws the same 5★ sequence. `VALIDATE_SEED` now
  sets the seed (default 7).
- Event-only Starglitter results are bit-identical to phase 7 on 10 plans.
- The support search (`testing/sgsupport.ts`) gained the Chronicled Wish: a third banner, fresh
  pools per objective, a 4★ chain that starts on the first pull there, and a reset of what no
  later objective reads, without which mixed plans ran out of memory. On 10 Chronicled cases
  "possible from" is exact and "guaranteed from" at most 2 fates late.
- The 4★ list table to K = 200 drops takes 8 / 19 / 93 / 205 ms for lists of 4 / 13 / 50 / 99, and
  is cached per list and slider value. A cold Lightrace C6 at t = 0 computes in 154 ms, a
  Chronicled R5 with 99 4★ characters in 198 ms, and a C6, Lightrace C6 and R5 plan in 276 ms.
- Release run (`VALIDATE_SCALE=10`, 10–20 million runs each, on the final model of 2026-11-10;
  the methodology table): all 31 Starglitter scenarios pass, none outside the support. The
  largest gap is 0.082 pp (C2 at t = 0, σ 0.016), so at most 0.050 of the 0.2 pp budget beyond
  2σ is used. The Event rows are 0.012–0.082 pp and the 12 Chronicled rows 0.016–0.070 pp. Both
  C6, then R5 rows (49 and 40 4★ characters, the weapon banner seeing the trio) are 0.081 pp.
  At this scale a residual of 0.05–0.08 pp is resolved (max z 6.6): every Event plan at t = 0
  with a C0 milestone peaks there by 86 fates (model 58.832%, simulator 58.88–58.91%). At that
  point and at every Chronicled row's largest gap, the model sits below the simulator, the
  conservative side.
- **Event pools as inputs.** Valeriy (7.2, featured on Myriad Patterns Unfold) raises the 4★
  characters on a Character Event banner to 49, so 46 off-banner (45 through 7.1, which Paimon.moe
  confirms on both 7.1 banners). Heavenlit Prophecy's 50 is a different list: 47 Event 4★s at 6.7
  (Alyosha came in 7.0) plus Amber, Kaeya and Lisa. The standard 5★s stay 8 (seven seen on 7.1,
  Mizuki filtered out). Rather than constants, both pools are now Starglitter inputs (`EVENT_POOL`,
  `starglitter.pool`), with 7.2's figures as defaults and fields under the panel's "Advanced:
  character pools"; null in the plan follows the defaults, and share links carry only set pools.
  Every cache key, the support search, the simulator and the oracles take them.
- Sensitivity (last milestone's curve, max |Δ| over fates; C0, C2, C6, C1 + R1, C6 + R5, R5): 48
  or 50 4★ characters instead of 49 move it at most 0.010 pp at t = 0 and 0.071 pp at t = ½, 60 at
  most 0.092 pp (re-measured on the final model, with the weapon banner's trio split out). At t = ½ the change is mostly the rounding of `round(t · size)` (23 of 46 maxed;
  23 of 45, 24 of 47). 9 standard 5★s instead of 8 move it up to 0.045 pp at t = 0 but 0.62 pp at
  t = ½ (C0): 5 of 9 maxed instead of 4 of 8.
- Review (Codex, GPT-6.1 Terra max; `research/reviews/2026-11-09-codex-chronicled-starglitter-
  review*`): all 5 rounds used, never APPROVED. Every finding is fixed or, for overlaps, scoped.
  - Round 1. A Chronicled miss or an Event loss can land on another objective's target, so
    "Possible from" could be late; the best case now prices it (`ownedTarget`). The weapon
    banner's non-featured 4★s are all 49 characters, not 46 (`EventPools.weapon4`). Also an
    invalid saved slider value reaching the preview, share links dropping a reader's custom
    pools, pool fields that kept a custom pool at the default values, and an unbounded cache
    (`lru.ts`).
  - Round 2. One explicit model of which pools the plan's own targets can be in: any other
    character target may be a standard 5★ (Keqing was featured) or one of a Chronicled Wish's
    other characters. The worst case puts all of them in every pool, unowned (`worstMaxed`), so
    Navia → Clorinde at t = 1 is Guaranteed from exactly 174 fates, not earlier. The best case
    lets losses and misses be any other target and credits a later target from pools with no
    maxed member (`low`, `copyRefund(level, c)`): Keqing → Hu Tao → Venti gives [1, 2, 2]. The
    weapon banner now sees the latest character objective's trio with its drops, in the model
    (`trioDropsBefore`, `SgContext.trioDrops`), the simulator and the oracles (`MODEL_VERSION`
    2026.11.10).
  - Rounds 3 and 4. Objectives that share characters put the curves off by several points
    either way: two cards on one Chronicled Wish, a phase's two banners sharing the trio, a
    target among the standard 5★s. The simulator gained an option for each (`SimOptions`), with
    the measured gaps in §1.7 and in "Known limit: overlapping objectives"; none fell outside
    the support. The user chose to scope the claim (0.2 pp only for objectives that share no
    characters, everywhere it appears) over a per-objective phase and wish input, which stays a
    possible follow-up. The model is unchanged since round 3.
  - Round 5, fixed without re-review. "Possible from" is a lower bound across pool memberships
    and can be reached at 0% (§2.7, the methodology page, the results note). §2.6 no longer says
    fresh-pool refunds only run low. The validation table's C6 + R5 rows are the modeled trio
    case, not an overlap.
- Measured: 214 unit tests and 56 Playwright tests.

**Phase 9 notes (2026-11-10).** 4★ copies (§1.8, §2.10, §4).
- Research and audit (9a): §1.8 records them; the collision rule stays. The Chronicled Wishes list
  20–22 4★ weapons (`CHRONICLED_POOL.default.weapons4` = 22), and the weapon banner drops the
  standard weapons less the 4 it usually features (`WEAPON_BANNER_STANDARD_4W`). `MODEL_VERSION`
  2026.11.10-2.
- **The Unknown prior** is ν·Qᵖ (`fourStarPrior`): ν converges to 4 ulps in about 10 iterations.
  With it, plan-end copies from 5★ pity 0 equal the long-run rate × E[pulls] exactly
  (renewal–reward, now a test to 1e-11). The 0.0207 / 0.0165 gaps recorded earlier came from the
  4★-only stationary start, which `research/fourstar_copies.mjs` used as "unknown"; it now uses the
  app's prior and keeps the stationary state as comparison rows. Within N the shortcut is still off
  by up to 0.027 copies.
- Engine (9b): `plan/fourstar.ts`. The per-banner DP is cached by banner, 5★ pity and 4★ start, and
  the other banners' durations go into the plan cache under `4★{banner}|` keys, so only a change of
  start state or objectives recomputes. Inputs: top-level `pools` (was `starglitter.pool`),
  `fourStars`, the 4★ starts and a Chronicled `pool.weapons4`. A 4★ input error blocks the request,
  like every other input error.
- Tests: `fourstar.test.ts` (19): the prior against the joint chain to 1e-13, the research values to
  1e-9, renewal–reward to 1e-11, the hand checks, role weights, and the brute force
  (`testing/bruteforce.ts` gained each banner's 4★ pity and guarantee) to 1e-12 on six plans,
  mixed banners and counter-coupled character objectives among them.
- Simulator: each tracked 4★ takes a slot by role on each objective. The extra draw that tells 4★
  weapons apart is made only for a tracked one, so plans without tracked 4★s keep their random
  streams. `sim/copies.validate.ts` (three scenarios, 200,000 runs each: Unknown states, known
  states with a Chronicled card, custom pools with a two-weapon card) compares the means within N
  and at plan end: largest |z| 1.41 with seed 7, 2.24 with seed 11.
- Timings (Node, cold cache, two tracked 4★s): C0 10 ms, C2 + R1 13 ms, R5/R5 71 ms, C6 + R5 56 ms,
  C6 + C6 147 ms. Edits that keep the start states (names, roles, the budget) take at most 1.3 ms.
  The 5★ results never wait for them (§2.9).
- UI (9c):
  - "Also count a 4★" cards below the objectives: name, type and a role row per objective, Featured
    only on the item's own type, "Only when featured", at most 8.
  - "Enter my 4★ pity" on each banner, only with a 4★ tracked.
  - The Event pools (`EventPools.svelte`): in Starglitter mode's settings, else below the 4★ cards,
    now with the standard 4★ weapons. A Chronicled card asks for its 4★ characters or weapons when
    a tracked 4★ is in its list.
  - The panel's "4★ copies" rows with a by-objective disclosure (plan end only in Starglitter
    mode), a 4★ table under the milestone table that is copied with it, and the methodology
    section "4★ copies".
  - Saved plans and share links carry the 4★s, their roles as set and the 4★ starts. A link
    without 4★s keeps the reader's 4★ starts, and one with neither 4★s nor Starglitter mode keeps
    the reader's pools.
- An expected-copies chart (E[copies within N pulls], a line per 4★) came first. It gave way to the
  copy counts below, and `FourStarChart.svelte` and `copiesSeries` are gone (`copiesAt` stays, for
  the panel).
- **Copy counts (9d, §2.11)**: `plan/copycount.ts`, with chain rows first. They took 2.9 s cold for
  C6 + R5 and 24 s for C6 + C6, so count rows (with the same shares, ~4× fewer rows) and per-row
  5★ moves followed: 1.4 s and 7.4 s. `FourStarResult` gained `cap` and `dist` (null until counted).
  - Tests: `fourstar.test.ts` (38) checks the counts and arrivals against `bruteForceCopyCounts`
    to 1e-12 on six plans, among them chain rows, count rows with two objectives on a banner, and
    all three banners near hard pity. The three-banner plan of the expectation tests is too slow
    for the copy walk (27–41 s), so its counts are checked on that short plan instead, and two slow
    plans over their first 40 and 30 pulls. Further tests check the caps, that each N's counts add
    up to 1, the mean against the expected copies when the cap can't be reached, a zero share,
    that the task yields the expected copies first, that its steps stay short (four C6s; eight
    objectives on two banners, cold and warm), that each sliced loop yields as often as its
    input's work requires, a tail arrival far below a cdf's rounding, and roles read as own
    entries.
  - The walk now sums with Neumaier's method: naive sums of ~47,000 tiny state masses lost
    1.8 × 10⁻¹² against the engine.
  - The client keeps a previous item's counts (same id and cap) while new ones are computed, and
    `client.test.ts` checks the three messages and that carry, a failure of the 4★ part before and
    after the expected copies, and that a disposed client delivers nothing, with a worker or
    without.
- **The 4★ tab (§4.3, item 5)**: `Results.svelte` holds the tabs (`store.resultsTab`, not saved),
  `FourStarPanel.svelte` replaces `FourStarCopies.svelte`, and the charts and table take a `copies`
  variant: `MilestoneCurves` (a `unit` prop in place of the result, curves that level off, direct
  labels only at levels a curve reaches), `PullsNeeded` (nullable quantiles drawn dashed to the
  plan's end, no mean), `ResultsTable` (By plan end, no mean or guarantee; plan end only in
  Starglitter mode), and `OutcomeBar` (takes its steps and title). `results.ts`: `copyMilestones`,
  `fourStarItems`, `copyOutcomesAt`, `outcomeSteps`, a nullable `quantileOf`; `palette.ts`:
  `rampColors`, `fourStarColors`, `NONE_COLOR`. `probAt` reads a capped curve's plan-end chance past
  its end. Ids that more than one chart or table can render are per instance (`$props.id()`).
- Simulator: `sim/reference.ts` counts runs by copies at each checkpoint, and `copies.validate.ts`
  checks P(at least k copies) against them (tail above 4σ's, Poisson for rare events: the normal
  z gave 4.5 for 1 hit where 0.05 were expected), with a fourth scenario for chain rows. Seed 7:
  smallest tail 0.013 over about 190 comparisons.
- **Codex review** (round 1, 7 findings, all fixed):
  - The pmf of a copy milestone differenced cdfs and lost tail chances: the engine now gives the
    arrivals directly (`gain`, above), checked against the walk.
  - A disposed client's fallback slices could deliver after a newer client's; `dispose()` now ends
    its generation.
  - The expected copies ran unsliced (0.6 s for four C6s, 1.4 s for six); their DP now yields like
    the counts'. Benchmarking then showed count-stage steps of up to 114 ms: one pull over many
    chain rows, and tails of zeros the work count skipped. Yields come after each row, zeros count,
    and the slice is 10⁶: the longest step is now 53 ms (four C6s), 21 ms (six), 24 ms
    (C2 + R1 + C2 + R1).
  - A failed 4★ message showed "Computing…" forever; it now shows an error on the 4★ tab.
  - The known 4★ pity rejected hard, which a 5★ on the due pull leaves; it is accepted now.
  - After a type change (same id) the old type's results showed until the new ones came; a result
    with another cap is ignored.
  - The 4★ table showed and copied stale counts unmarked; it now dims and holds Copy while pending.
- **Codex review, round 2** (5 findings, all fixed):
  - The 4★ views counted as pending only once the new plan message came, so during the debounce
    and the plan's computation the old counts could still be copied, and a type change said the
    plan couldn't give a copy. A queued or running plan now counts; an e2e test holds the debounce
    with Playwright's clock.
  - The expected copies' placement convolved without yielding (47 ms of a warm 53 ms in one step,
    eight objectives on two banners); the convolutions are sliced, and the longest step is 4 ms.
  - Renaming a tracked 4★ sent a new request and restarted the counts. Its name left the engine
    input, and a request that only renames objectives takes over the 4★ task (above).
  - An objective id like `__proto__` (valid by the old pattern) lost its 4★ role, which a plain
    object can't store. Saved ids that are Object properties get new ones, their roles following;
    the engine reads roles as own entries, and the UI keeps its plain read, which the state proxy
    tracks before a role is set (`Object.hasOwn` isn't tracked for a missing key, so a first role
    went unseen) and which nothing an id inherits passes as a role.
  - The copies validation failed on a mean with no spread (no run got a copy, where 1.2 were
    expected: seed 5) and, at 3σ, on chance (|z| 3.06 for one mean, seed 5, where nine other seeds
    scatter both ways); see test 10.
- **Codex review, round 3** (2 findings and a suggestion, all taken):
  - Featured again after None, an item kept its empty counts (same id and cap) until the new ones
    came, and the panel said the plan couldn't give a copy, beside a positive expected count. While
    pending, an empty set of milestones now says "Counting copies…" (`copyNote`).
  - The slicing tests timed steps, and failed on a contended CPU (196 ms against 150). The loops
    now share one work budget (above), the unit tests check counted work per step, and the times
    went to `slicing.validate.ts` as a measurement.
  - A 4★ failure stayed on screen while an edit was computed; from the edit on, the views show the
    pending state instead (`fourStarStatus`).
- **Codex review, round 4** (2 findings, both fixed, both in the slicing tests):
  - The four-C6 test failed in a shuffled order (seed 2): an earlier test had left its DP in the
    module's cache, so it counted no work. The task-level slicing tests now empty the caches first
    (`clearFourStarCaches`).
  - Those tests see only the work that reaches `spend()`, so a loop that stopped counting passed
    them. Direct tests now run `convolve2`, `convolveSliced`, `bannerDP` and `bannerCopies` on
    inputs of known size and check that each yields at least as often as that work requires: the
    products of dense grids, or the (5★ count, pity) rows that hold mass from pity 0 (row m at
    every pity before pulls m + 90 … 90m + 1). Without its yield, or counting one unit per row or
    entry, each loop fails its test.
- Measured: 274 unit tests, 65 Playwright tests, and all 58 `npm run validate` tests at
  `VALIDATE_SCALE=1`.

**After phase 9 (2026-11-20).** The theme switch, Fate Points on the first weapon and Chronicled
cards, the Advanced settings dialog, forgetting the helper's 5★s, "1 in X" in words, and shorter
planner text; the commits describe them.
- Review (Codex, GPT-6.1 Terra max; `research/reviews/2026-11-20-codex-ui-polish-review-*`): five
  rounds, approved in the fifth. 14 findings, all verified: 13 fixed, each with a test that fails
  without its fix, and one open (§8).
  - Label dots on the curves sat at the first pull at or past their level, below the line where a
    curve rises steeply (guaranteed at pity 89: pull 1 at 50%, where the line is at 100%). They are
    now where the line crosses the level (`crossing`).
  - A two-weapon card showed the last result's strategy even when it was for other inputs: with an
    input error, when nothing recomputes, or for the 120 ms debounce and the computation after a
    Fate Point change. It shows none with errors or when the result started from another Fate
    Point or chart than the card has, and fades while a new result is on its way.
  - Forgetting the helper's 5★s left them in the plan a share link had set aside. A link opened
    within the autosave's 250 ms, or with storage refusing writes, opened over the older saved
    copy and brought them back too. A link opened on the page now opens over the plan on the page.
    The plan it replaces is kept in memory for "Restore my plan", no longer in storage (the banner
    never outlasted the visit), and forgetting reaches it.
  - The planner reloaded the saved plan whenever it mounted, so with storage refusing writes, going
    to the methodology and back showed an older plan. Only the first start reads storage.
  - Closing Advanced settings after a reset from the "Custom Radiance" chip, which the reset
    removes, left focus on the page; it goes to the gear.
  - At its 200 entries, the counter helper still said earlier 5★s might settle the counter; it says
    the list is full.
  - On narrow phones the confidence picker wrapped to the left, under a caption that puts it at the
    top right; it stays at the right.
  - The phone budget bar test read the page width once, before the charts' ResizeObserver caught up
    with the resize (807 px for 390), and could slide before the first result set the slider's
    range. It polls the width and waits for the result. The tests that depend on timing hold the
    page's clock (`holdTimers`).
- Measured: 276 unit tests and 75 Playwright tests.

**After phase 9 (2026-11-24).** 0% on a 4★ copy curve's last pull, budget cards (§1.6, §4.2), and
Prettier 3.10.1 with prettier-plugin-svelte 4.2.0; the commits describe them.
- Review (Codex, GPT-6.1 Terra max; `research/reviews/2026-11-24-codex-budget-cards-review-*`):
  three rounds, approved in the third. 12 findings, all verified: 11 fixed, each with a test that
  fails without its fix, and one answered (an empty currency card is a budget of 0, as empty
  currency fields have always counted as 0; §1.6 now says only empty "Total pulls" fields leave no
  budget).
  - The last-pull fix covered only the plan's end: a 4★ counted on the first of two objectives read
    "> 0%" on every pull of the second. A floating-point 0 can't decide it, since the chance the
    plan is still running underflows near the end of a long plan. The engine gives each item the
    spans of pulls that can give a copy, from the support analysis (`copyPulls`, §2.11); outside
    them the chance is exactly 0, and a 0 inside them reads as the bound "< 10⁻³⁰⁰ %"
    (`mayBeZero`, §3). While the counts are pending, the client keeps the spans with the previous
    counts they describe.
  - A 5★ certain on its only possible pull (guaranteed at pity 89) read "< 100%" in the per-pull
    view; it reads 100%.
  - With no budget, the 4★ tab showed plan-end copies under "At your budget"; it asks for a budget,
    like the 5★ tab. The phone bar says "Fix the budget" for an invalid card, not "Enter a budget".
  - The explored count survived a new Starglitter remainder (engine input in Starglitter mode) and
    reset on removing a card that wasn't counted; the reverse now.
  - The budget tabs follow the ARIA tabs pattern (arrow keys, Home, End, one tab stop, a labelled
    panel), and removing a card hands the focus to the remove button in its place, or "+ Budget".
  - Two amounts each exact in a double could sum past 2⁵³ and round the Starglitter remainder.
    Budget fields take whole numbers up to 1,000,000,000, and the stepper stops there.
- Measured: 289 unit tests and 82 Playwright tests.
- Objective and tracked-4★ cards dropped the focus to the page when removed, as budget cards had.
  All three lists now share `focusAfterRemove` (`components/inputs/removal.ts`): the remove button
  in the removed card's place, or the one before it, or with none left the list's add button
  ("+ Character", "+ 4★", "+ Budget"). 83 Playwright tests.

**Phase 10 notes (2026-12-05).** A milestone assumed reached (§2.12, §4.3).
- Asked for as "mark one milestone as assumed completed and show the conditional probabilities of
  the following ones". The two readings are both offered: the conditional within the same count
  (a ratio of existing curves, view-side), and the pulls after it (a plan restarted from the
  state it leaves, engine-side).
- Example, C0 → C1 then a weapon's R1, pity 0, Unknown counter: within 120 pulls, C1 is 16.0%
  and 21.8% given C0; R1 1.7%, 2.3% given C0 and 10.5% given C1. From 180 pulls C0 is certain, and
  the chances given it are the plain ones.
- The oracle gained a stop-at-milestone walk, a walk from given states, and pair sums
  (`bruteForceAfter`, `bruteForceBetween`).
- **Headroom across objectives** (found by a Codex review of the above). The composer carried only
  the deficit between objectives, so the objective after a refunding 5★ could need fewer fates
  than that 5★. With C0 → C1, then both featured weapons from weapon pity 67 guaranteed (t = ½),
  P(either weapon) sat above P(C1) at 118 budgets, by up to 1.16 pp. Offsets now carry the deficit
  by headroom (§2.6). Over 13 plans no step reads above the one before at any budget; the old
  engine had such steps in 4 of them, by up to 4.87 pp. With R1, then C0 from pity 89 guaranteed,
  P(C0) = P(R1) to 10⁻¹³, as it is in truth.
- Against the simulator (1 million runs, seed 7), the largest gap before → after: that weapons plan
  1.46 → 0.12 pp; R1, then C0 from pity 89 guaranteed 4.93 → 0.07; R1 from weapon pity 79
  guaranteed, then C0 → C1 from pity 85 guaranteed 4.58 → 0.08; C0 → C2 from pity 75 guaranteed,
  Chronicled C0 from pity 85, R1 1.94 → 0.11. Single objectives are unchanged. Release run
  (`VALIDATE_SCALE=10`, 2026-12-05): all 35 Starglitter scenarios pass, none outside the support.
  The four plans above, now in the methodology table, are 0.022–0.029 pp; the earlier plans of
  several objectives moved by at most 0.004 pp, and the largest gap is still 0.082 pp (C2 at
  t = 0). The cost is up to 1.75× on plans of several objectives (§2.9).
- A Codex review of that change: the Starglitter cache counted stages, not bytes, and would have
  held 577 MiB over 16 slider positions of the C6 + R5/R5 plan, so it got a 64 MiB budget; the
  last objective built end states no objective used, now left out until one follows; and the
  floor of 5 on r dropped Starglitter an end state had kept, now headroom. Its curves moved by
  at most 3.5 × 10⁻⁶.

**Phase 11 notes (2026-12-09).** Several targets per Chronicled card (§1.7).
- Asked for as "support for targeting multiple characters or weapons from a single Chronicled
  Wish". Scope chosen: any number of targets, up to the wish's 5★s of the type, in pull mode and
  Starglitter mode at once.
- Research (`research/chronicled_multi_target.py`, §1.7): min-E designates a target needing the
  most copies and never loops, so a copy still takes at most two 5★s and the chain stays bounded.
  Thresholds alone describe the Fate Point rule with two targets left, not with three or more, so
  the card's rules text says so and its strategy line gives the move for its own copies.
- The engine runs one chain over every target's copies (§2.2) and records the order two targets
  finish in, or how many of three or more are finished. A kept Fate Point can rule an order out;
  such a curve is never reached, which `supportStep`, `between` and the composers had not met
  before (§2.7). The brute force (`testing/bruteforce.ts`) and the Starglitter support search
  (`testing/sgsupport.ts`) walk several targets too: the brute force agrees to 1e-12 on six cards
  of two and three targets, milestones and progress curves, and the support walk passes seven new
  cases against the search.
- Single-target results are unchanged: over a fixed set of plans, pull mode and Starglitter mode,
  the largest difference from the engine before the change is 5.2 × 10⁻¹⁶.
- Starglitter mode: `chronicledRefunds` follows each target's level (§2.6). Pricing misses up to
  the records' most, not the 5★ count, cut four characters to C6 on a wish of 20 from 5.5 s to
  2.4 s; the state cap rose from 4,096 to 7,776 so that five weapons to R5 fit (§2.9).
- The simulator simulates several targets with the engine's `chronicledMove`. With one target its
  random stream is unchanged. Release run of the nine new Starglitter scenarios
  (`VALIDATE_SCALE=10`, seed 7): all within the budget, 0.027–0.079 pp, none outside the support;
  the largest is C2 + C0 + C1 on a wish of 3 at t = 0. The full suite at scale 1: 76 tests pass,
  the new pull-mode scenarios within 5σ. The overlap of a two-target card and a third character's
  card on one wish reads 2.7 pp high at t = ½ (§1.7).
- UI: the card lists its targets with letters, adds and removes them with focus handling, asks for
  the wish's 5★ count with several, and puts the Fate Point toward one of them (§4.2). The outcome
  bar steps are "Only X finished" with two and "j of N characters finished" with more; the
  methodology page gained a part on several items, its figures computed by `ChronicledPolicy`.
  Playwright: a multi-target walk-through (strategy text, outcome steps, the Fate Point's target,
  the wish-size check, removal) and an axe pass with a two-target card in Starglitter mode.

**Phase 12 notes (2026-12-10).** Character cards on one phase (§1.7).
- Asked for from the methodology page's note on shared banners: a player wishing for both featured
  characters of a phase could not say that their cards share the featured 4★s. Scope chosen: a
  link to the previous character card, read by Starglitter mode and tracked 4★s. A first premise,
  that the weapon banner shares the trio too, was wrong: it features 4★ weapons, and its 4★
  characters come from the general pool (§1.8's debut rule). Weapon cards have no link and keep
  their `trioDrops` pricing, now summed over the linked objectives.
- Engine: `samePhase` and `trioGroup` in normalization, a tracked 4★'s role following the link
  (`phaseLinks`), the 4★ stream started from a trio distribution (`trioStart`) and giving the
  trio's state after its pulls (`trioAfter`, from the stream's masses by 4★ count, so it costs
  almost nothing), carried in `SgContext.trio` with a weapon objective's Poisson update. The
  support walk adds no trio for a linked objective, which tightens Guaranteed slightly.
- First built with the trio carried as a marginal for every link: C0 then C0 at t = 0 read
  0.78 pp off, outside the budget. Given an independent run's trio, the simulator matched the
  marginal within 0.1 pp, so the gap was its correlation with the deficit. Linked objectives back
  to back are now composed as one (`linkedRuns`, `mergeRun`); across another objective the
  marginal stays, a measured known limit (§1.7). Carrying the trio jointly with the deficit would
  take up to 120 refund streams per linked objective, and wasn't taken.
- Unlinked plans are unchanged: over six plans, pull mode and Starglitter mode, the results are
  bit-identical to the engine before the change.
- Tests: the 4★ oracle (`testing/fourstar.ts`) walks from an owned trio (§6), and the stream
  matches it. The Starglitter support search (`testing/sgsupport.ts`) follows links; on C0 then a
  linked C0 at t = 0.83 from pity 70, guaranteed, its best case needs 970 (972 unlinked) and the
  walk's Guaranteed 196 fates (197), within the search's bounds. Larger linked cases (t ≤ 0.75,
  or a weapon card between) overflow the search's state map.
- Validation, release run of the six new and moved scenarios (`VALIDATE_SCALE=10`, seed 7), none
  outside the support. Linked back to back, within the budget: C0 then C0 0.041 pp at t = 0 and
  0.020 at t = ½, C6 then C6 from counter 0 0.067 pp at t = 0 (it read 0.186 at scale 1, noise
  at 5 × 10⁵ runs). Linked across another objective, a known limit: C1, R1, then C0 at t = ¼ and
  C2, a Chronicled C0, then C0 at t = 0 both read 0.30 pp low (z 48 and 28). R5 then C6 on one
  phase, unlinkable, reads 0.25 pp low (0.27 at scale 1). The full suite at scale 1: 80 tests pass, no
  simulated run outside the support in any of its 65 Starglitter scenarios.
- Timing (§2.9): C6 then a linked C6 takes about 1.3× the unlinked plan, 250–330 ms; a link
  across an R5 costs nothing measurable. Both stay under the 500 ms target.
- UI, first built as a "Same phase as card N (name)" switch on a character card after another.
  Replaced the same day by phases in the list (§4.2): with Starglitter mode on or a 4★ tracked,
  cards on one phase share a frame, close together under a header with the phase's number, a drag
  handle and ↑/↓ that move the whole phase; the gaps join and split them. A phase can hold every
  card of its run, weapon and Chronicled ones included, as in the game, which the switch couldn't
  say; the engine input is unchanged (`characterPhaseLinks` makes the links). Editable phase names
  were tried and dropped: a lone card is a phase too, with no header to name it in. A linked
  card's 4★ role reads "Featured, as on card 1: the same phase". Saved plans and share links carry
  `phaseJoined` only while joined (§4.4). Unit tests: phases, card and phase moves, and removals.
  Playwright: the gaps show only when read, joining raises the second card's chance and moves the
  focus to the gap's other button, it survives a reload and a share link and moves a tracked 4★'s
  role, ↑/↓ keep a card on its phase and join the one it lands inside, and a phase is numbered
  among all phases and moves by its buttons and its handle; axe on two character cards on one
  phase and a weapon card, with a tracked 4★, in both schemes. Its footer measured
  23.8 px of space around "How the odds are computed" against axe's 24 px target rule (sub-pixel
  layout, so the other states passed by chance): the footer's lines are 4 px further apart.

**Phase 13 notes (2026-12-23).** 4★ targets (§1.9, §2.13).
- Asked for as "4★ characters and weapons as objectives". Designed first (13a), with two calls made
  then: targets go on the wish cards, and Starglitter mode waits.
- Engine: one pull-by-pull DP per wish, through all its cards, replaced the design's split between a
  target's own DP and the composer after it (§2.13). It took several targets per card from the
  start, so 13c covers 13f's engine part. One component serves all three card kinds, so 13d covers
  13e's and 13f's UI.
- Found on the way: "Neither … nor …" read "< 0.01%" from the card's 5★ guarantee on, where it is
  exactly 0%. "At least one finished" now takes the 5★ part's guarantee.
- The research script rounds Radiance's counter-2 rate to 0.0897, so the tests against its figures
  set the engine to that.
- Validation (scale 1, seed 7): the four target plans pass, on every milestone and every tracked
  4★'s mean copies.
- The Methodology page's section has figures kept as numbers (`FOUR_STAR_TARGETS`), checked against
  the engine by a test: working them out takes some 250 ms, and the page would do it on load.
  Phones would notice.

---

## 8. Decisions and open questions

**Decided (2026-10-20 – 21):**
- Starglitter "Guaranteed" uses worst-case Starglitter, not zero (§1.5, §2.7).
- The slider is the **share of each group already at C6** at plan start: `round(t · size)` characters
  of the 8 standard 5★s, the 3 featured 4★s and the 45 other 4★s (46 from 2026-11-09), the rest unowned (phase 5; it
  replaced linear interpolation of values). Pigeonhole (copies pulled during the plan count)
  applies to both the curves and the worst case.
- Names are free text only.
- Charts use linear axes only; near-0/near-100% precision lives in numeric labels.
- Radiance: the counter-2 default is anchored to the **official 55% long run** (r₂ = 0.0897,
  w₂ = 54.49%). The earlier Paimon.moe-based 57.22% calibration was withdrawn (2026-10-21): post-5.5
  Paimon.moe data drops every upload containing a Mizuki loss.
- Radiance: the only UI-configurable part is the **50/50 win chance at counter 2** (advanced
  setting, default 54.49%). The rest of the model is fixed.
- Fate Point strategy (revised 2026-10-24): two-weapon objectives follow the fixed **min-E** policy
  from the first pull (§2.4). The budget-dependent switch timing first shipped (never / now / if no
  5★ by pity k, the k best for the budget recommended) was removed: hard to understand, complex,
  and only relevant to players chasing 3 or more featured weapons from one banner, who top up
  rather than hold a fixed budget. The budget is no longer an engine input.
- Share links that replace a different saved plan back it up, with a "Restore my plan" banner
  (phase 3).
- Starglitter mode: Impossible is exact. Guaranteed is a conservative bound (it ignores the 4★
  stabilization rule). The standard 5★ pool is 8 (an input since 2026-11-09). A milestone's own 5★
  Starglitter never funds it.
- Starglitter mode (phase 5): 4★ refunds are **random**, with their distribution given the pull
  count, not a deterministic expected table. Convolutions use the **FFT above a size limit**, so
  Starglitter-mode curves have a floor of 10⁻¹² (§2.8). The budget is in fates.
- Applied the 2026-10-21 Codex review (GPT-6.1 Sol xhigh; `research/reviews/`). Verified findings
  were fixed. The Starglitter-funding finding was partly a wording ambiguity, now resolved in §2.6.

**Decided (2026-10-24):**
- Chronicled Wish (§1.7), phase 7: one Designated Item per card. Its curve is the Character
  Event's. A non-designated 5★ is taken as **uniform over the other items of its type** (not
  published).

**Decided (2026-11-09):**
- Chronicled Wish in Starglitter mode (§1.7), phase 8: the card asks for the wish's 5★ and 4★
  character counts (two number fields, Starglitter mode only, defaults 5 and 4) rather than a list
  of wishes, so a new wish needs no update. Each Chronicled objective takes its wish afresh, apart
  from every other pool: the app can't tell two cards on one wish, and carrying pools across
  different wishes would overstate refunds.
- The Chronicled 4★ split is the official 50% characters (measured 49.95% ± 0.02%), and its 4★ list refunds are
  exact, not an independent-drops approximation (§1.7).
- The Event pools (§1.5) are inputs, not constants: the app fetches no game data and should keep
  working without updates, and Starglitter mode is a best-effort approximation, so it defaults to
  the current version's counts (7.2: 8 standard 5★s, 49 4★ characters with the featured three) and
  takes newer ones under Advanced. Valeriy (7.2) made the earlier 45 off-banner 4★s 46.

**Decided (2026-11-10), 4★ copies (phase 9, §1.8, §2.10):**
- The baseline is the **expected copies** of each tracked 4★ that the 5★ plan's pulls give. The
  distribution came the same day (below), 4★ targets are phase 13 (§1.9).
- **The exact per-banner DP**, not the long-run-rate shortcut or renewal in the composer. Pull mode
  stays exact, and the DP is the oracle anyway. Optimize it before approximating.
- **Off-banner drops count.** A standard 4★ weapon gains about 1 copy per 500 character-banner
  pulls, and a featured character about 0.24 over an R5 weapon run (≈ 430 pulls).
- **4★ pity and 4★ guarantee** are optional starting inputs, Unknown by default. A known state
  moves the value by up to 0.30 copies.
- **Starglitter mode** shows the plan-end values only.
- **The collision rule stays** the engine's (1 − r₅)·r₄. Phase 9a's audit (§1.8) found neither it nor
  min(r₄, 1 − r₅) fits 4★ per pull on both banners, and one featured item's rate is closer to it.
- **Copy counts** (§2.11), asked for after the expected copies: milestones of 1–7 copies for a
  character (C0–C6) and 1–5 for a weapon (R1–R5), the cap meaning that many or more; R5 kept over
  counting weapons to 7. Exact, like the rest of pull mode. They keep the expected copies, which
  the capped counts can't give. Since 2026-12-22 a weapon can count further (§2.11), entered as a
  number of copies rather than of R5s, so that any count works (11 more with 4 in hand).
- **A results tab for the 4★s**, so the 5★ views keep their layout; the header, the gold line and
  the x range are shared.

**Resolved (2026-12-03):**
- The outcome bar ("Furthest milestone reached", §4.3) had a two-weapon objective on its chain only
  at the "A + B" step, so holding one of the two counted as the step before: first in the plan, it
  read "No milestone yet" while one weapon could be certain (pity 76 and guaranteed, one pull). The
  engine now gives the chances of only A and only B finished (§2.2), each a step of the bar. Copies
  short of a finished weapon stay in the step before, which says so.

**Decided (2026-12-09), several Chronicled targets (phase 11, §1.7):**
- One card wants **any number of targets of one path**, up to the wish's 5★ count of that type,
  rather than two linked cards marked as one wish: a miss counts toward the card's other targets
  only when the chain tracks them together.
- The card follows **fixed min-E**, as two weapons do (§2.4): no budget-dependent strategy. Its
  ties go to the target needing the most copies, then the first listed, and keeping wins a tie with
  giving up.
- With two targets the outcome bar shows the order they finish in (only A, only B); with three or
  more, how many are finished, not each of the 2^N sets.
- A chain of at most 7,776 states per card (five weapons to R5), about 2 s at worst in Starglitter
  mode.

**Decided (2026-12-22), 4★ targets (phase 13, §1.9, §2.13), designed before building:**
- **On the wish's card**, not a card of their own: one wish's pulls serve both, in any order.
- **Copies from other wishes and "in pulls after it" are in the first version.** Both change what
  passes from one card to the next, so adding them later would redo the composition and its tests.
- **Featured 4★s only on Event Wishes**, by choice: off-banner, a copy takes thousands of pulls. A
  Chronicled Wish's listed 4★s follow in 13e, with the engine ready for them from 13c.
- **Several targets per card (13f) and Starglitter mode (Later) can wait**: the first only grows the
  DP, the second needs a design of its own.

**Decided (2026-12-23), building phase 13:**
- **Several targets per card are in after all**: the DP took them from the start.
- **The size limit is on the work**, not on copy states (§2.13), and allows plans that take 5–15 s: a
  slow answer is better than none, and a newer edit stops it.
- **The role a target needs is derived**, not stored alone, and a 4★ with a target defaults to
  Off-banner on the other Event cards (§4.2).
- **"In pulls after it" past a target that can take over 10,000 pulls** counts the paths that reach it
  within them.

**Waiting:**
- Per-counter Radiance data (§1.2): an existing paimon-moe-api issue asks for it, still unanswered.
  Revisit the default when data appears. OneBST/feixiaoqiu remains a fallback source.

---

## Appendix A: Prototype numbers (Python, `research/`)

| Quantity | Value |
|---|---|
| P(character 5★ interval reaches pull 90) | 7.23 × 10⁻⁸ |
| P(weapon 5★ exactly at pull 77) | 8.93 × 10⁻⁸ |
| Long-run featured rate, counter model (r₀ = r₁ = 0.018%), r₂ = 0 / r₂ = 1 | 54.551% / 60.006% |
| r₂ for the official 55% (**default**) | **0.0897 → featured at c = 2: 54.49%** |
| Paimon.moe 50/50 rate: pre-5.0 / 5.2–5.4 / 5.5–7.1 | 51.66% / 55.09% / 58.71%. Post-5.5 is biased by the Mizuki upload filter |
| Paimon.moe guaranteed wins ÷ losses: pre-5.0 / 5.2–5.4 / 5.5–7.1 | 0.970 / 0.997 / 1.050, the filter's signature |
| E[5★] for A×1 + B×1 (fresh): min-expected vs never-abandon-Fate-Point | 2.5625 vs 2.6406 |
| E[5★] for A×5 + B×5 (fresh): min-expected vs never-abandon-Fate-Point | 11.9667 vs 12.1405 (11.9913 without re-charting the same weapon) |
| Worst-case 5★ from fresh A×a + B×b, min-expected policy | equals minimax: 4, 6, 8, 8, 10, 12, 20 for (1,1), (1,2), (2,2), (1,3), (2,3), (1,5), (5,5) |
| Earlier gaps against a reference that only decided at 5★ events (superseded) | min-E 3.2 × 10⁻³ fresh / 4.5 × 10⁻² with a Fate Point; minimax-first up to 2.1 × 10⁻¹; never-abandon up to 4.7 × 10⁻² |
| Gap to the **per-pull** optimum, **min-E from the first pull** (the app, §2.4) | **≤ 4.52 × 10⁻²** over the tested grid (A×1 + B×1, Fate Point, 206 pulls); ≤ 1.81 × 10⁻² elsewhere; 0 when at most two featured weapons are wanted from the banner, counting any already pulled |
| Historical (switch timing, removed): first move only (switch now or never), then min-E | up to 1.29 × 10⁻² (A×1 + B×1, Fate Point, 193 pulls) |
| Historical (switch timing, removed): **best switch pity k**, then min-E | ≤ 5.2 × 10⁻³ over the tested grid; 0 for A×1 + B×1 with a Fate Point |
| Per-pull optimum, A×1 + B×1, Fate Point toward A | gives it up if no 5★ by pity ≈ budget − 131 (137 → 6, 160 → 29, 193 → 62); keeps it from about 206 |
| P(needs a 4th 5★) after giving up the Fate Point now, A×1 + B×1, then min-E | 7.8% (P(done within 3) = 92.2%) |
| One featured 4★ per pull, long run with 5★ collisions: character banner (1 of 3) / weapon banner (1 of 5) | 2.889% / 2.365% (Paimon.moe 2.86–2.91% / 2.36–2.38%) |
| E[copies of one featured 4★] by the end of C0 / C6 / R1 / R5, from pity 0, 4★ state unknown | 2.700 / 18.340 / 2.046 / 10.230 |
| Rate × expected pulls minus exact: at the end, 4★ state unknown / 4★-only stationary state; within N | 0 / +0.0207 (character), +0.0165 (weapon); up to 0.027 |
| Renewal in the composer minus exact: 4★ state unknown / known (extreme) | ≤ 3.5 × 10⁻⁴ / ≤ 5.8 × 10⁻³ copies |

Sources:
- u/OneBST, "Understanding Genshin Impact's Capturing Radiance: In-Depth Analysis of 4 Million
  Pulls" (r/Genshin_Impact, 2024-12-13)
- HoYoverse, "'Capturing Radiance' Mechanic: You Ask, I Answer!" (updated 2025-02-10: base 0.018%,
  consolidated 55%, guaranteed after three consecutive)
- genshin-wishes, "Statistical model for Genshin Impact's droprates" (HoYoLAB #497840)
- Paimon.moe public wish-tally API (`api.paimon.moe/wish?banner=<id>`, data as of 2026-10-19) and
  its open-source banner list
- 一棵平衡树 (NGA/Zhihu), 原神抽卡机制 model including the 4★ stabilization (平稳) rule
- Genshin Impact Fandom wiki: Wish, Masterless Starglitter, Paimon's Bargains
