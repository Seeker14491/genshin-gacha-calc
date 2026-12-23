<script lang="ts">
	// The Methodology page. Every model number comes from the engine (`methodology.ts` and
	// `model/params.ts`), so the documentation cannot drift from the calculator.
	import { resolve } from '$app/paths';
	import PityChart from '#lib/components/charts/PityChart.svelte';
	import RadianceDiagram from '#lib/components/charts/RadianceDiagram.svelte';
	import ScrollTable from '#lib/components/ScrollTable.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import ThemeSwitch from '#lib/components/ThemeSwitch.svelte';
	import {
		FFT_FLOOR,
		formatProb,
		MODEL_VERSION,
		sci,
		WEAPON_COPIES_RANGE
	} from '#lib/engine/index.js';
	import {
		FOUR_STAR_TARGETS,
		fourStarCopyFacts,
		fourStarFacts,
		pityFacts,
		radianceFacts,
		STARGLITTER_VALIDATION
	} from '#lib/engine/methodology.js';
	import {
		CHRONICLED_POOL,
		DEFAULT_COUNTER2_WIN,
		EVENT_POOL,
		eventPools,
		FEATURED_4,
		FEATURED_4W,
		FOUR_STAR,
		RADIANCE,
		STARGLITTER
	} from '#lib/engine/model/params.js';
	import {
		chronicledOutcomes,
		chronicledPolicy,
		explainChronicled,
		MAX_CHRONICLED_STATES
	} from '#lib/engine/model/chronicled.js';
	import { explainMinE, weaponOutcomes } from '#lib/engine/model/weapon.js';
	import { MAX_PULLS } from '#lib/engine/plan/targetsize.js';

	const pity = {
		character: pityFacts('character'),
		weapon: pityFacts('weapon'),
		chronicled: pityFacts('chronicled')
	};
	const radiance = radianceFacts();
	const four = {
		character: fourStarFacts('character'),
		weapon: fourStarFacts('weapon'),
		chronicled: fourStarFacts('chronicled')
	};
	const chronPool = CHRONICLED_POOL.default;
	const eventPool = EVENT_POOL.default;
	const offBanner = eventPools().offBanner4;
	const weaponPool4 = eventPools().weaponW4;
	const copies = fourStarCopyFacts();
	/** 4★ targets on a card of their own. */
	const TARGET_WISH = {
		character: 'Featured 4★ character',
		weapon: 'Featured 4★ weapon',
		chronicled: `Chronicled Wish, one of ${chronPool.characters4} characters`
	} as const;
	const targetRows = FOUR_STAR_TARGETS.rows.map((r) => ({
		...r,
		label: `${TARGET_WISH[r.wish]}, ${r.copies === 1 ? 'first copy' : r.wish === 'weapon' ? `R${r.copies}` : `C${r.copies - 1}`}`
	}));
	const phasePulls = FOUR_STAR_TARGETS.phase;
	const weaponRules = explainMinE(5, 5, { A: 'A', B: 'B' });

	const weaponRows = (
		[
			{ label: '0 Fate Points, not guaranteed', fp: 0, g: false },
			{ label: '0 Fate Points, guaranteed featured', fp: 0, g: true },
			{ label: '1 Fate Point', fp: 1, g: false }
		] as const
	).map(({ label, fp, g }) => {
		const out = weaponOutcomes({ fp, chart: 'A' }, g);
		const p = (item: string) => out.find((o) => o.item === item)?.p ?? 0;
		return { label, cells: [p('A'), p('B'), p('S')] };
	});

	// One item wanted: the Designated Item (0), or another 5★ of its type (−1).
	const chronicledRows = ([0, 1] as const).map((fp) => {
		const out = chronicledOutcomes(2, 1, { designated: 0, fp });
		const p = (item: number) => out.find((o) => o.item === item)?.p ?? 0;
		return { label: fp ? '1 Fate Point' : '0 Fate Points', cells: [p(0), p(-1)] };
	});

	// Several items on one card: min-E's expected 5★s to finish them, by the wish's 5★ count of
	// their type, against the same copies wanted one at a time (where misses help no item).
	const CHRON_WISHES = [2, 5, 6] as const;
	const chronExpected = (k: number, needs: number[]) => chronicledPolicy(k).value(needs);
	const chronicledCards = (
		[
			{ label: 'Two items, one copy each', needs: [1, 1] },
			{ label: 'Two copies of one, one of another', needs: [2, 1] },
			{ label: 'Three items, one copy each', needs: [1, 1, 1] },
			{ label: 'Two characters from not owned to C6', needs: [7, 7] }
		] as const
	).map(({ label, needs }) => ({
		label,
		alone: needs.reduce((a, x) => a + chronExpected(2, [x]), 0),
		cells: CHRON_WISHES.map((k) => (needs.length <= k ? chronExpected(k, [...needs]) : null))
	}));
	/** One copy each of A and B on a wish of two, a Fate Point toward A: keep it, or give it up. */
	const chronQuirk = {
		keep: +(1 + chronExpected(2, [1])).toFixed(2),
		giveUp: +chronExpected(2, [1, 1]).toFixed(2)
	};
	const chronRules = explainChronicled([7, 7], chronPool.characters5);

	const worstGap = Math.max(...STARGLITTER_VALIDATION.rows.map((r) => r.maxGap));
	/** A chance that is never certain or impossible, so it can't read 0% or 100%. */
	const chance = (p: number) => formatProb({ p, q: 1 - p, exact: null }, 1).text;
	const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
	const share = (x: number, d: number) => (x === 0 || x === 1 ? `${x * 100}%` : pct(x, d));

	const BANNERS = [
		{ id: 'character', label: 'Character Event' },
		{ id: 'weapon', label: 'Weapon Event' },
		{ id: 'chronicled', label: 'Chronicled Wish' }
	] as const;

	const sections = [
		['overview', 'The short version'],
		['pity', '5★ rates and pity'],
		['character', 'Character Event Wish'],
		['radiance', 'Capturing Radiance'],
		['weapon', 'Weapon Event Wish'],
		['chronicled', 'Chronicled Wish'],
		['plans', 'Multi-banner plans'],
		['starglitter', 'Starglitter refunds'],
		['four-star', '4★ copies'],
		['four-star-targets', 'Pulling for a 4★'],
		['under-the-hood', 'Under the hood & accuracy'],
		['limits', 'Limitations & sources']
	] as const;
</script>

<svelte:head>
	<title>How the odds are computed · Genshin Gacha Calc</title>
	<meta
		name="description"
		content="Plain-English guide to how Genshin Gacha Calc computes wish odds: soft pity, 50/50s, Capturing Radiance, Epitomized Path, Chronicled Wish, Starglitter, and 4★ copies."
	/>
</svelte:head>

<div class="mx-auto max-w-3xl px-4 pt-6 pb-10 sm:pt-10">
	<header class="mb-8">
		<div class="flex items-center justify-between gap-4">
			<a class="link" href={resolve('/')}>← Back to the planner</a>
			<ThemeSwitch />
		</div>
		<h1 class="mt-4 text-3xl font-semibold tracking-tight">How the odds are computed</h1>
		<p class="mt-2 text-muted">
			Model {MODEL_VERSION} · Every rate and figure below is generated by the same engine that runs the
			calculator.
		</p>
	</header>

	<main id="main" class="doc space-y-12 leading-relaxed">
		<nav aria-labelledby="toc-title" class="rounded-xl border border-line bg-surface p-5">
			<h2 id="toc-title" class="mb-2 font-semibold">On this page</h2>
			<ol class="grid list-decimal gap-x-8 gap-y-1.5 pl-6 sm:grid-cols-2">
				{#each sections as [id, title] (id)}
					<li><a class="link" href="#{id}">{title}</a></li>
				{/each}
			</ol>
		</nav>

		<section id="overview" aria-labelledby="overview-title">
			<h2 id="overview-title">The short version</h2>
			<p>
				Most wish calculators estimate your odds by running thousands of random simulations. This
				one doesn't: it <strong>computes the exact probability</strong> for every pull count directly
				from the game's wish rules, right in your browser.
			</p>
			<div class="grid gap-3 sm:grid-cols-3">
				<div class="rounded-lg border border-line bg-surface p-4">
					<p class="font-semibold">Exact, not simulated</p>
					<p class="mt-1.5 text-sm text-muted">
						No random noise. Every milestone's probability is calculated down to the rarest tail.
					</p>
				</div>
				<div class="rounded-lg border border-line bg-surface p-4">
					<p class="font-semibold">Honest 0% and 100%</p>
					<p class="mt-1.5 text-sm text-muted">
						You only see 0% when a goal is truly impossible, and 100% when it is genuinely
						guaranteed—never from rounding.
					</p>
				</div>
				<div class="rounded-lg border border-line bg-surface p-4">
					<p class="font-semibold">One clear exception</p>
					<p class="mt-1.5 text-sm text-muted">
						<a class="link" href="#starglitter">Starglitter mode</a> uses a fast approximation. It
						stayed within {worstGap.toFixed(3)} percentage points of the simulation in the benchmark below,
						which uses the slider and unknown 4★ pity. Overlapping character pools can shift the odds
						by several points.
					</p>
				</div>
			</div>
			<p>
				HoYoverse publishes base rates, consolidated rates, and hard pity guarantees, but not the
				exact soft-pity curve or every detail of Capturing Radiance. Where the calculator relies on
				community measurements to fill in those gaps, this page calls it out clearly.
			</p>
		</section>

		<section id="pity" aria-labelledby="pity-title-h">
			<h2 id="pity-title-h">5★ rates and pity</h2>
			<p>
				Your chance of pulling a 5★ depends on one thing: your <strong>pity</strong>—the number of
				pulls you've made on that banner since your last 5★. For most of the cycle, the odds stay
				flat at a low base rate. Once you hit <strong>soft pity</strong>, the rate shoots up by a
				fixed step on every pull until a 5★ is guaranteed.
			</p>
			<!-- Seven columns of short values: the headings wrap so that no value splits. -->
			<ScrollTable label="5★ rates by banner" class="[&_tbody_:is(th,td)]:whitespace-nowrap">
				<table>
					<thead>
						<tr>
							<th scope="col">Banner</th>
							<th scope="col">Base rate</th>
							<th scope="col">Soft pity starts</th>
							<th scope="col">Increase per pull</th>
							<th scope="col">Hits 100% at</th>
							<th scope="col">Average pulls per 5★</th>
							<th scope="col">Consolidated rate</th>
						</tr>
					</thead>
					<tbody>
						{#each BANNERS as b (b.id)}
							{@const f = pity[b.id]}
							<tr>
								<th scope="row">{b.label}</th>
								<td>{pct(f.base)}</td>
								<td>pull {f.softStart}</td>
								<td>+{pct(f.step, 0)}</td>
								<td>pull {f.certainAt}</td>
								<td>{f.meanPulls.toFixed(2)}</td>
								<td>
									{pct(f.consolidated, 3)}
									<span class="text-muted">(official {pct(f.official.consolidated, 2)})</span>
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<div class="rounded-xl border border-line bg-surface p-4">
				<PityChart character={pity.character} weapon={pity.weapon} />
			</div>
			<p>Two things stand out once you look at the curve:</p>
			<ul>
				<li>
					<strong>Most 5★s arrive in soft pity.</strong> Roughly {pct(pity.character.softShare, 0)} of
					character 5★s and {pct(pity.weapon.softShare, 0)} of weapon 5★s drop after soft pity kicks in
					(the tall spike in the "When it comes" view above). Reaching hard pity is extraordinarily rare.
				</li>
				<li>
					<strong>Weapon hard pity is effectively pull {pity.weapon.certainAt}.</strong> Even though
					the in-game details list hard pity at {pity.weapon.official.hard}, adding +{pct(
						pity.weapon.step,
						0
					)} per pull from pull {pity.weapon.softStart} reaches 100% by pull {pity.weapon
						.certainAt}. So in this model, a weapon 5★ never takes more than {pity.weapon.certainAt} pulls.
				</li>
				<li>
					<strong>Chronicled Wish uses the character curve.</strong> Its in-game details list the
					same
					{pct(pity.chronicled.base)} base rate, {pct(pity.chronicled.official.consolidated, 1)}
					consolidated rate, and {pity.chronicled.official.hard}-pull hard pity for both characters
					and weapons. Its soft pity hasn't been measured independently, so the model applies the
					character banner curve.
				</li>
			</ul>
			<p>
				Starting at a higher pity only shifts your <em>first</em> 5★—it picks up on the exact same curve
				from where you left off. After that 5★ drops, pity resets to 0.
			</p>
		</section>

		<section id="character" aria-labelledby="character-title">
			<h2 id="character-title">Character Event Wish</h2>
			<p>
				When a 5★ drops on a Character Event banner, it is either the <strong>featured 5★</strong>
				or one of the {eventPool.standard5} standard 5★ characters (Diluc, Jean, Keqing, Mona, Qiqi, Tighnari,
				Dehya, and since version 5.5, Mizuki).
			</p>
			<ul>
				<li>
					<strong>If your last 5★ was a standard character</strong>, your next 5★ is
					<strong>100% guaranteed</strong> to be the featured character.
				</li>
				<li>
					<strong>Otherwise, you face a 50/50.</strong> Half the time you win outright. On the other
					half (a would-be loss), <strong>Capturing Radiance</strong> gets a chance to rescue the pull
					and turn it into the featured character anyway. If it doesn't trigger, you get a standard 5★
					and gain a guarantee for next time.
				</li>
			</ul>
			<p>
				Both Character Event Wishes running in the same phase share your pity, guarantee, and
				Capturing Radiance counter, and all three carry over to future Character Event banners.
			</p>
		</section>

		<section id="radiance" aria-labelledby="radiance-title">
			<h2 id="radiance-title">Capturing Radiance</h2>
			<p>
				Introduced in version 5.0, Capturing Radiance is bad-luck protection for losing 50/50s.
				HoYoverse tells us three things: it has a <strong>
					{pct(RADIANCE.baseRate, 3)} base chance
				</strong>
				to trigger, it brings the overall 50/50 win rate from 50% to a
				<strong>consolidated 55%</strong>, and you can't lose more than three 50/50s in a row.
				HoYoverse doesn't say how the chance changes in between, so the calculator uses
				<strong>OneBST's counter model</strong>, worked out from roughly 4 million post-5.0 pulls,
				with one addition described below the table.
			</p>
			<p>
				Think of Capturing Radiance as a hidden counter from <strong>0 to 3</strong> that tracks your
				recent 50/50 luck:
			</p>
			<ul>
				<li>
					Everyone started at counter <strong>{RADIANCE.counterAtV5}</strong> when version 5.0 launched
					(2024-08-28).
				</li>
				<li><strong>Lose a 50/50:</strong> counter goes up by 1.</li>
				<li><strong>Win a 50/50 normally:</strong> counter goes down by 1 (stopping at 0).</li>
				<li><strong>Trigger Capturing Radiance:</strong> counter resets to 1.</li>
				<li><strong>Pull a guaranteed 5★:</strong> counter does not change.</li>
				<li>
					<strong>Reach counter {RADIANCE.certainAt}:</strong> your next 50/50 is guaranteed to trigger
					Capturing Radiance.
				</li>
			</ul>
			<div class="rounded-xl border border-line bg-surface p-4">
				<RadianceDiagram {radiance} />
			</div>
			<ScrollTable label="Capturing Radiance by counter">
				<table>
					<thead>
						<tr>
							<th scope="col">Counter</th>
							<th scope="col">Radiance rescue chance (on a loss)</th>
							<th scope="col">Total 50/50 win chance</th>
							<th scope="col">Where this number comes from</th>
						</tr>
					</thead>
					<tbody>
						{#each radiance.r as r, c (c)}
							<tr>
								<th scope="row">{c}</th>
								<td>{share(r, c === 2 ? 2 : 3)}</td>
								<td>{share(radiance.featured[c], c === 2 ? 2 : 3)}</td>
								<td>
									{#if c < 2}
										HoYoverse's {pct(RADIANCE.baseRate, 3)} base rate (OneBST's model: none)
									{:else if c === 2}
										Not published; tuned to match the official {pct(RADIANCE.officialLongRun, 0)}
										long-run rate (adjustable in settings)
									{:else}
										Official: guaranteed after three losses in a row
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				<strong>The one addition to OneBST's model:</strong> OneBST's model (December 2024) has no
				Capturing Radiance at counters 0 and 1, just an even 50/50. HoYoverse published the {pct(
					RADIANCE.baseRate,
					3
				)} base rate two months later, without saying where it applies. The calculator reads it as the
				rescue chance on a would-be loss at counters 0 and 1, the lowest counters. That makes the total
				win chance there 50% + 50% × {pct(RADIANCE.baseRate, 3)} = {share(radiance.featured[0], 3)}.
				OneBST's data fits either value: wish history doesn't record Capturing Radiance, so at
				counters 0 and 1 it looks like a normal win. Leaving the base rate out would raise the
				rescue chance at counter 2 by about 0.12 percentage points (to 1 in 11, 9.09%) to keep the
				55% long run, and move no other figure on this page by more than 0.06 points.
			</p>
			<p>
				The only other unpublished number is the win chance at <strong>counter 2</strong>. Setting
				it to
				<strong>{pct(DEFAULT_COUNTER2_WIN, 2)}</strong> (about a {pct(radiance.r[2], 1)} rescue chance
				on a would-be loss) gives <strong>exactly the official {pct(radiance.longRun, 0)}</strong>
				long-run win rate, and sits comfortably inside OneBST's pre-5.5 estimate (52–62%). Across the
				entire possible range for counter 2 (from 50% with no boost up to 100% certain), the long-run
				rate only shifts between {pct(radiance.longRunRange[0], 2)} and {pct(
					radiance.longRunRange[1],
					2
				)}.
			</p>
			<p>
				If you want to test a different assumption, you can change the counter-2 rate under
				<strong>Advanced settings</strong> (the gear icon at the top of the planner). Unless you set it
				all the way to 100%, it never changes the Impossible or Guaranteed pull counts—only the odds in
				between.
			</p>

			<h3>When you don't know your counter</h3>
			<p>You have two easy options in the planner:</p>
			<ul>
				<li>
					<strong>Pick "Unknown":</strong> the calculator weights counters 0–3 by how often an
					average player lands on each one in the long run ({radiance.prior
						.map((p, c) => `counter ${c}: ${pct(p, 1)}`)
						.join(', ')}; or if your next 5★ is guaranteed, {radiance.priorGuaranteed
						.slice(1)
						.map((p, i) => `counter ${i + 1}: ${pct(p, 1)}`)
						.join(', ')}).
				</li>
				<li>
					<strong>Use "Calculate my counter":</strong> enter your most recent Character Event 5★ results
					from newest to oldest. Often just a few pulls pin down your exact counter—any Capturing Radiance
					leaves you at 1, two 50/50 wins in a row leave you at 0, and three losses in a row leave you
					at 3. If your recent history still leaves more than one counter possible (for example, alternating
					wins and losses), the calculator automatically weights the remaining possibilities by how likely
					each one was to produce your history.
				</li>
			</ul>

			<details class="detail-box">
				<summary>Why isn't counter 2 calibrated to Paimon.moe's 58.7% win rate?</summary>
				<div class="detail-body">
					<p>
						Paimon.moe's public stats show roughly 58.7% of 50/50s won since version 5.5—much higher
						than HoYoverse's published 55%. That isn't a hidden buff in the game; it's a bug in
						Paimon.moe's data collection.
					</p>
					<p>
						When Mizuki joined the standard pool in version 5.5, Paimon.moe's
						<a
							class="link"
							href="https://github.com/MadeBaruna/paimon-moe-api/blob/main/src/queue/wish.ts"
							rel="external noopener"
						>
							upload validator
						</a>
						wasn't updated to recognize her as a standard 5★. Any wish upload containing a Mizuki loss
						gets rejected outright, stripping out real 50/50 losses and inflating the reported win rate.
						Even before Capturing Radiance existed (versions 4.1–4.8, when the true rate was exactly 50%),
						Paimon.moe's aggregates read 51.66% due to selection bias. Because whole uploads are dropped,
						there is no clean way to unbias those counts, so the model anchors to HoYoverse's official
						55%.
					</p>
				</div>
			</details>

			<details class="detail-box">
				<summary>Math details: the long-run formula &amp; example counter-helper odds</summary>
				<div class="detail-body">
					<p>In the counter model's Markov chain, the long-run fraction of 50/50s won is:</p>
					<p class="formula">
						long-run win rate = (1 + w₀) / (2 + a + a·b), where w₀ = ½(1 + r₀), a = ½(1 − r₁), b =
						½(1 − r₂)
					</p>
					<p>
						When the counter helper can't narrow your history down to a single counter, it starts
						from the long-run counter mix before your oldest entered 5★ and updates the odds using
						Bayes' rule. Here are a few examples at the default {pct(DEFAULT_COUNTER2_WIN, 2)} setting:
					</p>
					<ScrollTable label="Counter odds from example recent 5★ histories">
						<table>
							<thead>
								<tr>
									<th scope="col">Recent 5★s (oldest → newest)</th>
									{#each [0, 1, 2, 3] as c (c)}<th scope="col">Counter {c}</th>{/each}
								</tr>
							</thead>
							<tbody>
								{#each radiance.fromRecent as ex, i (i)}
									<tr>
										<th scope="row">{ex.results.join(', ')}</th>
										{#each ex.odds as p, c (c)}<td>{share(p, 2)}</td>{/each}
									</tr>
								{/each}
							</tbody>
						</table>
					</ScrollTable>
				</div>
			</details>
		</section>

		<section id="weapon" aria-labelledby="weapon-title">
			<h2 id="weapon-title">Weapon Event Wish</h2>
			<p>
				The Weapon Event banner features <strong>two 5★ weapons</strong>. Before pulling, you chart
				one of them with the <strong>Epitomized Path</strong>. Since version 5.0, the Epitomized
				Path caps at <strong>1 Fate Point</strong>: if you pull any 5★ other than your charted
				weapon, you earn 1 Fate Point, and your next 5★ is guaranteed to be your charted weapon.
			</p>
			<ScrollTable label="Weapon Event outcomes">
				<table>
					<thead>
						<tr>
							<th scope="col">Before the 5★</th>
							<th scope="col">Charted weapon</th>
							<th scope="col">Other featured weapon</th>
							<th scope="col">Standard 5★</th>
						</tr>
					</thead>
					<tbody>
						{#each weaponRows as r (r.label)}
							<tr>
								<th scope="row">{r.label}</th>
								{#each r.cells as p, i (i)}<td>{+(p * 100).toFixed(1)}%</td>{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				Pulling your charted weapon resets Fate Points to 0; pulling a standard 5★ also guarantees
				that your next 5★ is one of the two featured weapons. Switching your charted weapon resets
				Fate Points to 0, but keeps that featured guarantee. Between banners, pity and the featured
				guarantee carry over, while Fate Points always reset.
			</p>

			<h3>When you want both featured weapons</h3>
			<p>
				If you only want one weapon, the calculator simply charts it the whole time. If you want
				<strong>both</strong> featured weapons on the same banner, the calculator assumes you chart
				whichever weapon minimizes the <strong>average number of 5★s</strong> needed to finish both.
			</p>
			<div class="callout">
				<p class="font-semibold">A surprising quirk: it can pay to give up a Fate Point</p>
				<p class="mt-1">
					Suppose you want R1 of both weapons and you just pulled Weapon A off-chart, giving you a
					Fate Point toward Weapon B—great, keep it. Now imagine you need <strong>R1 of A</strong>
					and <strong>R1 of B</strong>, and you somehow started with a Fate Point toward A after
					losing to a standard weapon. If you keep the Fate Point, you're guaranteed A next, and
					then you have to chase B from scratch (with a risk of getting duplicate copies of A). If
					you
					<em>cancel</em> the Fate Point and chart A again, your next 5★ is still guaranteed
					featured, so
					<em>either</em> weapon is a win. Pull B, and you get a fresh Fate Point toward A, which makes
					A your next 5★. Pull A, and you chase B from scratch, exactly as if you had kept the Fate Point.
				</p>
			</div>
			<p>
				In short: without a Fate Point, always chart the weapon you still need more copies of (and
				once one is finished, chart the other). If you have a Fate Point toward a weapon you only
				need 1 more copy of—while still needing the other weapon—giving up the Fate Point saves 5★s
				on average.
			</p>
			<details class="detail-box">
				<summary>
					Full charting rules (all refinement targets up to R5) &amp; optimality note
				</summary>
				<div class="detail-body">
					<p>
						The exact minimum-average-5★ policy evaluated before your first pull and after each 5★:
					</p>
					<ul>
						{#each weaponRules as rule (rule)}<li>{rule}</li>{/each}
					</ul>
					<p>
						Because Genshin lets you switch your chart before <em>any</em> single pull, a player with
						a strict fixed budget chasing 3+ copies total could theoretically squeeze out a slightly higher
						success rate by switching strategy mid-plan depending on how many pulls are left. Across every
						tested combination (up to 2 copies of one weapon and 3 of the other), this simpler policy
						stays within 1.81 percentage points of the theoretical per-pull optimum (4.52 points in the
						single edge case of needing 1 more of each with an existing Fate Point and no guarantee).
						In those tests it is the per-pull optimum whenever you want at most two featured weapons from
						the banner, counting any you have already pulled there.
					</p>
				</div>
			</details>
		</section>

		<section id="chronicled" aria-labelledby="chronicled-title">
			<h2 id="chronicled-title">Chronicled Wish</h2>
			<p>
				The Chronicled Wish (and the <strong>Lightrace Wish</strong>, which uses the exact same
				rules and shares pity with it) lets you pick one 5★ as your
				<strong>Designated Item</strong>. Pick a character and every 5★ you pull is a character;
				pick a weapon and every 5★ is a weapon.
			</p>
			<ScrollTable label="Chronicled Wish outcomes">
				<table>
					<thead>
						<tr>
							<th scope="col">Before the 5★</th>
							<th scope="col">Designated Item</th>
							<th scope="col">Another 5★ of the same type</th>
						</tr>
					</thead>
					<tbody>
						{#each chronicledRows as r (r.label)}
							<tr>
								<th scope="row">{r.label}</th>
								{#each r.cells as p, i (i)}<td>{+(p * 100).toFixed(1)}%</td>{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				Missing your Designated Item gives you <strong>1 Fate Point</strong> (the maximum), which
				guarantees your Designated Item on the next 5★. Getting your Designated Item—or changing
				your pick—resets Fate Points to 0. That means every copy takes one or two 5★s: at most
				{2 * pity.chronicled.certainAt} pulls from pity 0, or {pity.chronicled.certainAt} with the Fate
				Point. There is no Capturing Radiance and no separate featured guarantee. Pity carries over between
				Chronicled and Lightrace Wishes, while Fate Points expire when the banner ends.
			</p>

			<h3>When you want several items from one wish</h3>
			<p>
				One card can want several items of the same type from one wish, up to as many as the wish
				has 5★s of that type. A 5★ that isn't your Designated Item is one of the wish's other 5★s of
				the type. The game doesn't say which, so the calculator takes each as likely: where the wish
				has {chronPool.characters5} 5★ characters, each of the other {chronPool.characters5 - 1} comes
				with a 1-in-{2 * (chronPool.characters5 - 1)} chance. A miss can therefore be a copy of another
				item you want, for free, and the card needs fewer 5★s than the same items wanted one at a time.
				On average, by how many 5★s of the items' type the wish has:
			</p>
			<ScrollTable label="Expected 5★s to finish several Chronicled items">
				<table>
					<thead>
						<tr>
							<th scope="col">Items wanted</th>
							<th scope="col">One at a time</th>
							{#each CHRON_WISHES as k (k)}<th scope="col">On a wish of {k}</th>{/each}
						</tr>
					</thead>
					<tbody>
						{#each chronicledCards as r (r.label)}
							<tr>
								<th scope="row">{r.label}</th>
								<td>{+r.alone.toFixed(2)}</td>
								{#each r.cells as v, i (i)}<td>{v === null ? '—' : v.toFixed(2)}</td>{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				The wish of {CHRON_WISHES[0]} can't hold three items, hence the "—". The fewer other 5★s the wish
				has, the likelier a miss is one of your items, and the more the card saves.
			</p>
			<p>
				The calculator designates as on the Weapon Event Wish: before the first 5★ and after each,
				it takes the move with the <strong>fewest 5★s on average</strong> to finish every item.
				Without a Fate Point it designates the item you need the most copies of. With a Fate Point
				toward an item you still need, it usually keeps it, but not always. On a wish of {CHRON_WISHES[0]}
				characters, wanting one copy of each with a Fate Point toward A, keeping it takes {chronQuirk.keep}
				5★s on average (A, then B from scratch). Giving it up and designating again takes {chronQuirk.giveUp}:
				every 5★ is then one of your two, and a miss is the other one, with a fresh Fate Point
				toward the first. Where the wish has {chronPool.characters5}, it gives up a Fate Point with
				two items left only when the other needs many more copies, as below. Each card lists its own
				rules under "How it designates".
			</p>
			<details class="detail-box">
				<summary>
					Designating rules for two characters up to C6 on a wish of {chronPool.characters5}
				</summary>
				<div class="detail-body">
					<ul>
						{#each chronRules as rule (rule)}<li>{rule}</li>{/each}
					</ul>
					<p>
						These are the exact minimum-average-5★ moves, worked out for each combination of copies
						you still need. As on the Weapon Event Wish, a player who knows how many pulls are left
						could sometimes do slightly better by changing course near the end; the calculator keeps
						to this fixed policy.
					</p>
				</div>
			</details>
			<p>
				In the results, the card's row is the chance of finishing <em>every</em> item. With two
				items, the outcome bar also shows the chance that only one of them is finished; with three
				or more, how many are. In Starglitter mode, a 5★ that is another of your items pays
				Starglitter by that item's copies so far, like any 5★ (nothing for a character's first copy, {STARGLITTER
					.char5[1]} up to C6, {STARGLITTER.char5[2]} beyond).
			</p>
			<p>
				One card tracks every combination of its items' copies, so it can follow at most {MAX_CHRONICLED_STATES.toLocaleString(
					'en-US'
				)} of them (each item's copies plus one, multiplied): five weapons from none to R5, or four characters
				from not owned to C6. For more, put an item on a card of its own.
			</p>
		</section>

		<section id="plans" aria-labelledby="plans-title">
			<h2 id="plans-title">Multi-banner plans</h2>
			<p>
				When you add several objectives, the calculator works through them <strong>in order</strong>
				from a single pool of pulls. As soon as an objective finishes, the very next single pull goes
				toward the next objective (so there is never any 10-pull "overshoot"). Everything that carries
				over in-game carries over between objectives on the same banner type:
			</p>
			<ScrollTable label="What carries over between objectives">
				<table>
					<thead>
						<tr>
							<th scope="col">Banner state</th>
							<th scope="col">Character Event</th>
							<th scope="col">Weapon Event</th>
							<th scope="col">Chronicled Wish</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">5★ Pity</th>
							<td>Carries over</td>
							<td>Carries over</td>
							<td>Carries over (shared with Lightrace)</td>
						</tr>
						<tr>
							<th scope="row">Featured guarantee</th>
							<td>Carries over</td>
							<td>Carries over</td>
							<td>—</td>
						</tr>
						<tr>
							<th scope="row">Radiance counter</th>
							<td>Carries over</td>
							<td>—</td>
							<td>—</td>
						</tr>
						<tr>
							<th scope="row">Fate Points</th>
							<td>—</td>
							<td>Resets (each card is its own banner)</td>
							<td>Resets (winning the item clears it)</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<p>
				Your starting pity, guarantee, and Radiance counter apply to the first objective of each
				banner type. Starting Fate Points apply only to the first Weapon or Chronicled objective in
				your plan.
			</p>

			<h3 id="assume">Assuming a milestone reached</h3>
			<p>
				In the results panel, <strong>Assume</strong> marks a milestone as reached, for as long as the
				page is open: it is not saved, and share links leave it out. The milestones it implies read "Reached",
				and the later ones read one of two ways:
			</p>
			<ul>
				<li>
					<strong>Within the same pulls</strong>: a later milestone's chance within your pulls,
					counting only the ways of reaching the assumed one within them too. Reaching a later
					milestone always means having reached the earlier one, so this is the later milestone's
					chance divided by the assumed one's, exact, and 0% or 100% exactly where the later
					milestone's own chance is. It is not a count of pulls needed: more pulls also count the
					ways of reaching the assumed milestone late, with fewer pulls left, so its curve can dip
					(where soft pity starts, typically), and there are no pulls-needed figures for it. In
					Starglitter mode it reads "—" where the model can't resolve it: where the assumed
					milestone is too unlikely, or where the model's approximations make a later milestone more
					likely than one before it, which no real plan can be.
				</li>
				<li>
					<strong>Pulls after it</strong>: the pulls counted from the one that reaches the assumed
					milestone, however many that took. What happens next depends only on the banners' state,
					and that state is known there: every banner the plan has pulled on is at pity 0 without a
					guarantee or Fate Point, and the others are as you start them. The one unknown is the
					Capturing Radiance counter, whose odds follow from the plan before it. Starglitter mode
					has no such reading, as the Starglitter in hand at that point depends on the fates spent
					before it.
				</li>
			</ul>
			<p>
				Both work for any character, Chronicled or single-weapon copy, and for having both of two
				weapons or every item on a Chronicled card. One of two weapons alone can't be assumed, nor
				some of a Chronicled card's items: they can come in any order, so one implies nothing about
				the others. The same goes for a card's 5★ and <a class="link" href="#four-star-targets">
					the 4★ it also wants
				</a>: only having everything on the card can be assumed. On a card that wants one 4★ alone,
				any of its copies can.
			</p>
		</section>

		<section id="starglitter" aria-labelledby="starglitter-title">
			<h2 id="starglitter-title">Starglitter refunds</h2>
			<p>
				4★ and 5★ weapons and duplicate characters give <strong>Masterless Starglitter</strong>. A
				new character gives none. Paimon's Bargains lets you trade
				<strong>{STARGLITTER.perFate} Starglitter for 1 Intertwined Fate</strong>
				with no monthly cap. When you turn on <strong>"Count Starglitter from these pulls"</strong>,
				your budget represents the fates you <em>start</em> with, and Starglitter earned along the
				way automatically buys extra pulls—always after it drops (a 5★'s own Starglitter can never
				pay for that same 5★). Any leftover Starglitter under {STARGLITTER.perFate} from your currency
				input rolls into the first refunds.
			</p>
			<ScrollTable label="Starglitter per item">
				<table>
					<thead>
						<tr>
							<th scope="col">Item pulled</th>
							<th scope="col">First copy (new)</th>
							<th scope="col">C1–C6 copy</th>
							<th scope="col">Beyond C6</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">5★ character</th>
							{#each STARGLITTER.char5 as v, i (i)}<td>{v}</td>{/each}
						</tr>
						<tr>
							<th scope="row">4★ character</th>
							{#each STARGLITTER.char4 as v, i (i)}<td>{v}</td>{/each}
						</tr>
						<tr>
							<th scope="row">5★ weapon</th>
							<td colspan="3">{STARGLITTER.weapon5} (always)</td>
						</tr>
						<tr>
							<th scope="row">4★ weapon</th>
							<td colspan="3">{STARGLITTER.weapon4} (always)</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>

			<h3>How much does Starglitter actually give back?</h3>
			<p>
				Over 90 pulls, 4★ drops alone refund roughly
				<strong>
					{pct(four.character.refundShare[0])} to {pct(four.character.refundShare[2])}
				</strong>
				of your pulls on a Character banner,
				<strong>{pct(four.weapon.refundShare[0])} to {pct(four.weapon.refundShare[2])}</strong> on a
				Weapon banner, and
				<strong>
					{pct(four.chronicled.refundShare[0])} to {pct(four.chronicled.refundShare[2])}
				</strong>
				on a typical Chronicled Wish—depending on how many 4★ characters you already have at C6. On top
				of that, duplicate 5★ characters and all 5★ weapons pay back {STARGLITTER.weapon5}–{STARGLITTER
					.char5[2]} Starglitter each (2 to 5 extra pulls per 5★).
			</p>

			<h3>The "Other characters already at C6" slider</h3>
			<p>
				Your objective cards set the starting levels of your targets. For other characters, the
				slider sets how many start at C6, rounded to a whole number in each group. The groups are
				the {eventPool.standard5} standard 5★s, the {FEATURED_4} featured 4★s, the
				{offBanner} other 4★s and each Chronicled Wish's characters. The rest start unowned. The 90-pull
				previews use these settings and assume unknown 4★ pity.
			</p>
			<h3>Using your own 4★ levels and pity</h3>
			<p>
				Open <strong>Featured 4★ constellations</strong> on a phase's first character card. Choose
				Not owned or C0–C6 for each character in any order. Changing one level sets all three
				independently of the slider. Cards on the same phase share the trio. For example, if you
				start at C5, the next copy brings you to C6 and pays {STARGLITTER.char4[1]}. Each later copy
				pays {STARGLITTER.char4[2]}. Choose <strong>Use the C6 slider</strong>
				to go back to the estimate.
			</p>
			<p>
				Under <strong>Starting state</strong>, you can enter 4★ pity for each banner and the
				featured guarantee for each Event Wish. These settings apply even if you aren't tracking a
				specific 4★. A 5★ takes priority over a due 4★, which waits for the next pull without a 5★.
				If you leave pity unknown, Starglitter uses the banner's long-run 4★ averages.
			</p>

			<h3>Where Starglitter mode is approximate</h3>
			<p>
				The calculator tracks the characters most likely to repeat in detail. For the larger
				off-banner pools it estimates how many copies you own from earlier drops.
			</p>
			<ul>
				<li>
					<strong>5★ refunds are tracked exactly</strong>, including which standard 5★ or Chronicled
					miss you get.
				</li>
				<li>
					<strong>4★ refunds are modeled from their pull-count distribution</strong> (using the 4★ pity
					curve and Paimon.moe's measured 4★ character/weapon mix), tracking featured 4★s and Chronicled
					4★s copy by copy. When you return to a banner with entered pity, the model carries the odds
					of each 4★ pity and guarantee state forward separately from how much you spent.
				</li>
				<li>
					<strong>Starglitter is spent only after it arrives</strong>, checked at every 5★. What a
					5★'s refund leaves unspent carries on to the next 5★ and into your next objective, so an
					objective never needs fewer fates than the one before it. Within one objective,
					Starglitter left from two 5★s back isn't tracked: a small effect, measured in the
					simulation below.
				</li>
				<li>
					The <strong>simulation benchmark</strong> below covers {STARGLITTER_VALIDATION.rows
						.length}
					plans with the slider and unknown 4★ pity ({STARGLITTER_VALIDATION.scale}–{2 *
						STARGLITTER_VALIDATION.scale} million runs each). The largest gap was
					<strong>{worstGap.toFixed(3)} percentage points</strong> for plans with separate pools or two
					consecutive character cards on the same phase.
				</li>
				<li>
					<strong>Two characters from one phase:</strong> a phase's two Character Event Wishes feature
					the same three 4★s. Put the two character cards on one phase ("Same phase" between the cards),
					and the copies of those 4★s pulled for the first count toward the second, with those a weapon
					card between them pulls off-banner. Two such cards back to back are computed as one, within
					the accuracy above. With a weapon or Chronicled card between them, the shared 4★s carry over
					without their tie to how many pulls the first card took, and the curves read up to 0.3 percentage
					points low in our tests. If you pull for a weapon first on the same phase, the calculator uses
					the levels on the first character card for its off-banner refunds and estimates how many copies
					carry over to that character card.
				</li>
				<li>
					<strong>Watch out for other shared banners:</strong> the calculator assumes each Chronicled
					card is its own wish, and that a character card on a phase of its own has its own three featured
					4★s. If two cards share the same Chronicled Wish, or two character cards of one phase aren't
					put on it together, the curves can be off by several percentage points either way: 0.3 to 7.2
					in our tests, and 11 on a Chronicled Wish with only two characters. Characters, or weapons,
					from one Chronicled Wish belong on one card, which counts them together.
				</li>
				<li>
					<strong>Guaranteed still means guaranteed.</strong> The "Guaranteed" threshold uses the
					least Starglitter the game's rules allow—fewest 4★s, cheapest drops—so it may be slightly
					conservative. A 4★ you mark as unowned may already drop on an earlier banner for no
					Starglitter. The guarantee allows for this even across phases. The odds estimate uses that
					4★'s level only within its phase. Tiny chances within {sci(FFT_FLOOR * 100, 1)}&#8239;% of
					0% or 100% are shown at that floor instead of resolved further.
				</li>
			</ul>

			<details class="detail-box">
				<summary>4★ rates, pool counts (v{EVENT_POOL.asOf}), and full simulation benchmark</summary>
				<div class="detail-body">
					<p>
						On Event Wishes, a 4★ drops at {pct(four.character.params.base)} base ({pct(
							four.weapon.params.base
						)} on weapons), jumps at soft pity (pull {four.character.params.softAt} / {four.weapon
							.params.softAt}), and is guaranteed by pull {four.character.params.hard} / {four
							.weapon.params.hard}. If a 5★ drops on the pull a 4★ was due, the 5★ takes priority
						and the 4★ shifts to the next pull.
					</p>
					<ScrollTable label="4★ rates and mix">
						<table>
							<thead>
								<tr>
									<th scope="col">Banner</th>
									<th scope="col">4★ pity rule</th>
									<th scope="col">Featured 4★ rule</th>
									<th scope="col">4★s / pull</th>
									<th scope="col">Mix: featured / off-char / off-weapon</th>
								</tr>
							</thead>
							<tbody>
								{#each BANNERS as b (b.id)}
									{@const f = four[b.id]}
									{@const off = f.perPull.all - f.perPull.featured}
									<tr>
										<th scope="row">{b.label}</th>
										<td>
											{pct(f.params.base)} base; {pct(f.params.soft)} at pull {f.params.softAt};
											100% at pull {f.params.hard}
										</td>
										<td>
											{f.params.featured
												? `${pct(f.params.featured, 0)}, guaranteed after a miss`
												: 'none'}
										</td>
										<td>{pct(f.perPull.all, 2)}</td>
										<td>
											{pct(f.perPull.featured / f.perPull.all)} / {pct(
												f.perPull.offCharacter / f.perPull.all
											)} / {pct((off - f.perPull.offCharacter) / f.perPull.all)}
											<span class="text-muted">
												(measured {pct(f.measured.featured)} / {pct(f.measured.offCharacters)} / {pct(
													f.measured.offWeapons
												)})
											</span>
										</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</ScrollTable>
					<p>
						Default Event pools reflect version {EVENT_POOL.asOf}: {eventPool.standard5} standard 5★s,
						{eventPool.characters4} 4★ characters (excluding Amber, Kaeya, and Lisa, who aren't on Event
						Wishes), and {eventPool.weapons4} standard 4★ weapons. Chronicled defaults match Names Forged
						Beneath Blazing Skies ({chronPool.characters5 - 1} other 5★ characters and {chronPool.characters4}
						4★ characters). All pool sizes can be adjusted in the planner as new characters release.
					</p>
					<p>
						Each row shows the largest difference between Starglitter mode and a pull-by-pull
						simulation across all budgets for that plan. These tests use slider estimates for
						ownership and unknown 4★ pity.
					</p>
					<ScrollTable label="Starglitter mode against the simulation">
						<table>
							<thead>
								<tr>
									<th scope="col">Plan</th>
									<th scope="col">Others at C6</th>
									<th scope="col">Largest gap</th>
									<th scope="col">Sim noise (1σ)</th>
								</tr>
							</thead>
							<tbody>
								{#each STARGLITTER_VALIDATION.rows as r, i (i)}
									<tr>
										<th scope="row">{r.plan}</th>
										<td>{pct(r.t, 0)}</td>
										<td>{r.maxGap.toFixed(3)} pp</td>
										<td>{r.sigma.toFixed(3)} pp</td>
									</tr>
								{/each}
							</tbody>
						</table>
					</ScrollTable>
				</div>
			</details>
		</section>

		<section id="four-star" aria-labelledby="four-star-title">
			<h2 id="four-star-title">4★ copies</h2>
			<p>
				Using <strong>"Also count a 4★"</strong>, you can track how many copies of a specific 4★
				character or weapon you're likely to pick up <em>while pulling for your 5★ plan</em>. The
				<strong>4★ copies</strong> tab in the results shows both your average copy count and the
				exact chance of reaching each constellation (C0–C6) or number of weapon copies. Want several
				R5s of the same 4★ weapon? Set it to count up to {WEAPON_COPIES_RANGE[1]} copies, and the chance
				of each further R5 shows too (15 copies make three).
			</p>
			<p>
				One important thing to keep in mind: <strong>
					counting a 4★ doesn't make the plan pull for it.
				</strong>
				Pulling still stops when your plan finishes. That's why 4★ copy curves flatten out below 100%—if
				you get your 5★ early, you stop wishing and don't get more chances at the 4★. To keep wishing
				until you have it, <a class="link" href="#four-star-targets">make it a target</a>. (In
				Starglitter mode, where the budget is measured in starting fates rather than total pulls,
				only the end-of-plan 4★ numbers are shown.)
			</p>
			<h3>Where a tracked 4★ can drop</h3>
			<ul>
				<li>
					<strong>Featured:</strong> one of the {FEATURED_4} rate-up 4★ characters on a Character banner
					({pct(FOUR_STAR.character.featured, 0)} featured chance, guaranteed after a miss), or one of
					the {FEATURED_4W} rate-up 4★ weapons on a Weapon banner ({pct(
						FOUR_STAR.weapon.featured,
						0
					)} featured chance, guaranteed after a miss). Each featured item is equally likely.
				</li>
				<li>
					<strong>Off-banner:</strong> any non-featured 4★ on an Event banner, split into characters
					and weapons using Paimon.moe's measured mix ({offBanner} off-banner characters or {eventPool.weapons4}
					standard weapons on Character banners; all {eventPool.characters4} characters or {weaponPool4}
					non-featured standard weapons on Weapon banners).
				</li>
				<li>
					<strong>In this wish (Chronicled):</strong> half of all 4★ drops are characters from that
					wish's list and half are 4★ weapons, equally likely within each group. Every wish so far
					has listed all
					{eventPool.weapons4} standard weapons, plus limited ones from its region on most.
				</li>
			</ul>
			<h3>What typical numbers look like</h3>
			<p>
				Starting from 0 pity with unknown 4★ pity, chasing a single featured 4★ alongside a 5★ goal
				gives roughly:
			</p>
			<ScrollTable label="Typical featured 4★ copies during a 5★ goal">
				<table>
					<thead>
						<tr>
							<th scope="col">Your 5★ goal</th>
							<th scope="col">Expected copies of 1 featured 4★</th>
							<th scope="col">Chance of at least C0 / R1</th>
							<th scope="col">Chance of full C6 / R5</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">C0 character</th>
							<td>{copies.C0.copies.toFixed(2)}</td>
							<td>{chance(copies.C0.atLeast[0])}</td>
							<td>{chance(copies.C0.atLeast[6])}</td>
						</tr>
						<tr>
							<th scope="row">C6 character</th>
							<td>{copies.C6.copies.toFixed(2)}</td>
							<td>{chance(copies.C6.atLeast[0])}</td>
							<td>{chance(copies.C6.atLeast[6])}</td>
						</tr>
						<tr>
							<th scope="row">R1 weapon</th>
							<td>{copies.R1.copies.toFixed(2)}</td>
							<td>{chance(copies.R1.atLeast[0])}</td>
							<td>{chance(copies.R1.atLeast[4])}</td>
						</tr>
						<tr>
							<th scope="row">R5 weapon</th>
							<td>{copies.R5.copies.toFixed(2)}</td>
							<td>{chance(copies.R5.atLeast[0])}</td>
							<td>{chance(copies.R5.atLeast[4])}</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<p>
				The same 4★ pity and guarantee settings apply here. When they are unknown, the tracked copy
				calculation uses the typical 4★ pity state at your current 5★ pity (for instance, right
				after pulling a 5★, a 4★ is more likely to be due because the 5★ bumped it to the next
				pull). Starting a C0 with a guaranteed featured 4★ due on the very next pull raises the
				average from {copies.C0.copies.toFixed(2)} to {copies.C0due.copies.toFixed(2)}, while
				starting fresh right after a featured 4★ lowers it to {copies.C0fresh.copies.toFixed(2)}.
			</p>
		</section>

		<section id="four-star-targets" aria-labelledby="four-star-targets-title">
			<h2 id="four-star-targets-title">Pulling for a 4★</h2>
			<p>
				A wish card can also want a 4★, up to a constellation or refinement you choose:
				<strong>"+ Also want a featured 4★"</strong> on an Event card, or a 4★ from the wish's list
				on a Chronicled one. The card is then done when you have <em>everything</em> on it, in whatever
				order it comes. Want only the 4★? Switch the 5★ off with "Only the 4★".
			</p>
			<ul>
				<li>
					<strong>Copies from earlier cards count,</strong> on any banner. If you already have enough
					when a card starts, its 4★ takes no pulls at all.
				</li>
				<li>
					<strong>Nothing guarantees it.</strong> The 4★ guarantee promises <em>one of</em> the featured
					4★s, not the one you want, and you can miss yours again and again. So the 4★, its card and everything
					after them never show "Guaranteed", however many pulls you have. The card's own 5★ keeps its
					guarantee.
				</li>
				<li>
					<strong>5★s keep coming while you pull for it.</strong> Once the card's own 5★s are done, any
					further ones are extra copies or losses, but they still move your pity, guarantee and Radiance
					counter. The next card starts from wherever those end up. On the Weapon Event Wish, the calculator
					assumes you cancel your Epitomized Path course once you want no more of its 5★s.
				</li>
			</ul>
			<h3>How many pulls a 4★ takes</h3>
			<p>For the 4★ alone, from not owned and 0 pity, with unknown 4★ pity:</p>
			<ScrollTable label="Pulls to finish a 4★ target">
				<table>
					<thead>
						<tr>
							<th scope="col">4★ target</th>
							<th scope="col">Average pulls</th>
							<th scope="col">Enough 50% of the time</th>
							<th scope="col">90%</th>
							<th scope="col">99%</th>
						</tr>
					</thead>
					<tbody>
						{#each targetRows as r (r.label)}
							<tr>
								<th scope="row">{r.label}</th>
								<td>{r.mean.toFixed(1)}</td>
								{#each r.by as n, i (i)}<td>{n}</td>{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				Off-banner, each copy of one particular 4★ takes hundreds or thousands of pulls, so an Event
				card offers only its featured 4★s as targets.
			</p>
			<h3>Two character banners in one phase</h3>
			<p>
				Both feature the same 4★s, so it pays to want the 4★ on the <em>last</em> card you pull on:
				the pulls for its 5★ bring copies too, and no featured 5★ you still need comes while you are
				pulling only for the 4★. For two C0s and a featured 4★ to C6, the whole plan takes {phasePulls.last.toFixed(
					0
				)} pulls on average that way, against {phasePulls.first.toFixed(0)} with the 4★ on the first card.
				The planner points it out and can move the 4★ for you.
			</p>
			<details class="detail-box">
				<summary>How 4★ targets are computed, and where the numbers stop</summary>
				<div class="detail-body">
					<p>
						A plan with a 4★ target can't use the shortcut described below, which relies on every
						goal ending on a 5★. Instead, each banner is followed pull by pull: 5★ pity, guarantee
						and Radiance counter, 4★ pity and guarantee, and the copies so far. The banners are then
						combined by the copies each one gave the target. The results are still exact.
					</p>
					<p>
						With no last pull, the numbers have to stop somewhere: where less than one plan in 10¹⁸
						is still pulling, or at {MAX_PULLS.toLocaleString('en-US')} pulls on one banner. Past that,
						a chance shows as a bound, such as "&gt; 99.9%". "Pulls after it", for a milestone past a
						4★ that rare, counts only the ways of reaching it within those pulls.
					</p>
					<p>
						Several large targets in one plan can take seconds, and a plan that would take much
						longer gets a message instead. If only the 4★ tab's exact copy counts would take too
						long, it shows the averages alone.
					</p>
				</div>
			</details>
		</section>

		<section id="under-the-hood" aria-labelledby="exact-title">
			<h2 id="exact-title">Under the hood &amp; accuracy</h2>
			<p>
				How can the calculator produce exact numbers for a multi-banner C6 + R5 plan in
				milliseconds, right inside a browser tab?
			</p>
			<ol class="list-decimal space-y-2 pl-5">
				<li>
					<strong>Split "when" from "what."</strong> The number of pulls between two 5★s never
					depends on <em>which</em> 5★ you got. So, unless a card
					<a class="link" href="#four-star-targets">also wants a 4★</a>, the engine solves two much
					smaller problems separately—how many 5★s your goal takes (accounting for 50/50s, Radiance,
					and Fate Points) and how many pulls that many 5★s take—and combines them exactly.
				</li>
				<li>
					<strong>Never throw away tiny tails.</strong> Every probability distribution is kept all the
					way to its final possible pull, so even a 1-in-10¹⁸ lucky streak is computed rather than dropped.
					A 4★ target has no final pull; what is left where its numbers stop is kept and shown as a bound.
				</li>
				<li>
					<strong>Track both success and failure.</strong> Standard computer math loses precision near
					100% (1 − 0.9999999999999999 can round to 0). By computing both the chance of success and the
					chance of failure directly from positive terms, values like "&gt; 99.99%" keep their exact digits
					in tooltips.
				</li>
				<li>
					<strong>Prove 0% and 100% with whole numbers.</strong> A separate exact count finds the best
					possible luck (every 5★ on pull 1, every 50/50 won) and worst possible luck (every 5★ at hard
					pity, every 50/50 lost). The 0%, 100%, "Impossible", and "Guaranteed" labels come strictly from
					those bounds—never from rounding.
				</li>
			</ol>
			<p>
				Everything runs locally in a background Web Worker on your device. Your plan is saved only
				in your browser, and share links encode your plan directly in the URL.
			</p>

			<details class="detail-box">
				<summary>How the engine is tested and verified</summary>
				<div class="detail-body">
					<ul>
						<li>
							<strong>Brute-force cross-check:</strong> on small plans, an independent pull-by-pull solver
							with zero shortcuts matches the engine to 1 part in 10¹² (for both 5★ odds and 4★ copy distributions),
							and to 1 part in 10¹¹ on plans with 4★ targets.
						</li>
						<li>
							<strong>Exact fractions:</strong> arbitrary-precision rational arithmetic verifies extreme
							tails, such as the 2.19 × 10⁻¹⁸ chance of getting C6 in 7 pulls.
						</li>
						<li>
							<strong>Known hard thresholds:</strong> verified against hand-derived worst cases (for example,
							C0 guaranteed by 180 pulls at counter 1 or 90 at counter 3; R1 guaranteed by 154 pulls;
							Chronicled copy guaranteed by 180 pulls, or 90 with a Fate Point).
						</li>
						<li>
							<strong>Monte Carlo simulation:</strong> millions of simulated runs confirm that Starglitter-off
							odds, 4★ copy counts, 4★ targets, and Starglitter-on approximations all match real pull-by-pull
							mechanics, with zero runs ever falling outside the Impossible / Guaranteed bounds.
						</li>
					</ul>
				</div>
			</details>
		</section>

		<section id="limits" aria-labelledby="limits-title">
			<h2 id="limits-title">Limitations &amp; sources</h2>
			<h3>What this calculator does not model</h3>
			<ul>
				<li>
					<strong>4★ targets in Starglitter mode:</strong> a plan can have one or the other. Event cards
					also can't pull for a 4★ they don't feature, nor any card for more than one R5 of a 4★ weapon.
				</li>
				<li>
					<strong>Shared wishes in Starglitter mode:</strong> each Chronicled card assumes its own wish.
					Character cards share their featured 4★s only when put on one phase, and exactly only back to
					back.
				</li>
				<li>
					<strong>Lucky off-banner hits for another target:</strong> losing a 50/50 or missing on Chronicled
					never counts toward another card's copies, even if that character is in the pool. Items of one
					type from one Chronicled Wish belong on one card, where a miss does count toward the others.
				</li>
				<li>
					<strong>The Standard Banner (Wanderlust Invocation)</strong> and future unannounced changes
					to Genshin's wish rules.
				</li>
			</ul>
			<h3>Sources</h3>
			<ul>
				<li>
					<strong>In-game Wish Details:</strong> base rates, consolidated rates, guarantees, and Capturing
					Radiance rules.
				</li>
				<li>
					<strong>Community soft-pity model:</strong> genshin-wishes / HoYoLAB statistical analysis
					(~24M wishes) and the Genshin Impact Wiki's
					<a
						class="link"
						href="https://genshin-impact.fandom.com/wiki/Wish"
						rel="external noopener"
					>
						Wish
					</a>,
					<a
						class="link"
						href="https://genshin-impact.fandom.com/wiki/Chronicled_Wish"
						rel="external noopener"
					>
						Chronicled Wish
					</a>, and
					<a
						class="link"
						href="https://genshin-impact.fandom.com/wiki/Masterless_Starglitter"
						rel="external noopener"
					>
						Masterless Starglitter
					</a> pages.
				</li>
				<li>
					<strong>Capturing Radiance counter model:</strong> OneBST's
					<a
						class="link"
						href="https://www.reddit.com/r/Genshin_Impact/comments/1hd1sqa/understanding_genshin_impacts_capturing_radiance/"
						rel="external noopener"
					>
						analysis of ~4M post-5.0 pulls
					</a>
					(Reddit, December 2024;
					<a class="link" href="https://github.com/OneBST" rel="external noopener">GitHub</a>).
				</li>
				<li>
					<strong>Capturing Radiance rates:</strong> HoYoverse's
					<a
						class="link"
						href="https://genshin.hoyoverse.com/en/news/detail/125274"
						rel="external noopener"
					>
						"Capturing Radiance" Mechanic: You Ask, I Answer!
					</a>
					(updated February 2025): the {pct(RADIANCE.baseRate, 3)} base rate, the consolidated 55%, and
					the trigger after three losses in a row.
				</li>
				<li>
					<strong>4★ character/weapon mix and 50/50 diagnostics:</strong>
					<a class="link" href="https://paimon.moe" rel="external noopener">Paimon.moe</a>.
				</li>
			</ul>
		</section>
	</main>

	<SiteFooter />
</div>
