<script lang="ts">
	// The Methodology page (PLAN.md §1–§3, §6). Every model number comes from the engine, so the page
	// cannot drift from the code; prose that restates a number reads it from the same facts.
	import { resolve } from '$app/paths';
	import PityChart from '#lib/components/charts/PityChart.svelte';
	import ScrollTable from '#lib/components/ScrollTable.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import ThemeSwitch from '#lib/components/ThemeSwitch.svelte';
	import { FFT_FLOOR, MODEL_VERSION, sci } from '#lib/engine/index.js';
	import {
		fourStarCopyFacts,
		fourStarFacts,
		pityFacts,
		radianceFacts,
		STARGLITTER_VALIDATION
	} from '#lib/engine/methodology.js';
	import {
		CHRONICLED_POOL,
		COPIES_TO_C6,
		DEFAULT_COUNTER2_WIN,
		EVENT_POOL,
		eventPools,
		FEATURED_4,
		FEATURED_4W,
		FOUR_STAR,
		RADIANCE,
		STARGLITTER
	} from '#lib/engine/model/params.js';
	import { chronicledOutcomes } from '#lib/engine/model/chronicled.js';
	import { explainMinE, weaponOutcomes } from '#lib/engine/model/weapon.js';

	const pity = {
		character: pityFacts('character'),
		weapon: pityFacts('weapon'),
		chronicled: pityFacts('chronicled')
	};
	const radiance = radianceFacts();
	const RESULT = { featured: 'featured', lost: 'lost', radiance: 'Radiance' };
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
	const weaponRules = explainMinE(5, 5, { A: 'A', B: 'B' });
	/** Charted (A), other featured (B) and standard (S) chances, from the weapon chain. */
	const weaponRows = (
		[
			{ label: '1 Fate Point', fp: 1, g: false },
			{ label: '0, guaranteed', fp: 0, g: true },
			{ label: '0, not guaranteed', fp: 0, g: false }
		] as const
	).map(({ label, fp, g }) => {
		const out = weaponOutcomes({ fp, chart: 'A' }, g);
		const p = (item: string) => out.find((o) => o.item === item)?.p ?? 0;
		return { label, cells: [p('A'), p('B'), p('S')] };
	});
	/** Designated Item and any other 5★ of its type, from the Chronicled chain. */
	const chronicledRows = ([1, 0] as const).map((fp) => {
		const out = chronicledOutcomes(fp);
		const p = (designated: boolean) => out.find((o) => o.designated === designated)?.p ?? 0;
		return { label: fp ? '1 Fate Point' : '0 Fate Points', cells: [p(true), p(false)] };
	});
	const worstGap = Math.max(...STARGLITTER_VALIDATION.rows.map((r) => r.maxGap));

	const pct = (x: number, d = 1) => `${(x * 100).toFixed(d)}%`;
	/** Exact 0 and 1 without trailing zeros. */
	const share = (x: number, d: number) => (x === 0 || x === 1 ? `${x * 100}%` : pct(x, d));
	const BANNERS = [
		{ id: 'character', label: 'Character Event' },
		{ id: 'weapon', label: 'Weapon Event' },
		{ id: 'chronicled', label: 'Chronicled Wish' }
	] as const;

	const sections = [
		['overview', 'What it computes'],
		['pity', '5★ rates and pity'],
		['character', 'Character Event banner'],
		['radiance', 'Capturing Radiance'],
		['weapon', 'Weapon Event banner'],
		['chronicled', 'Chronicled Wish'],
		['plan', 'Plans with several objectives'],
		['exact', 'How the numbers are computed'],
		['starglitter', 'Starglitter mode'],
		['four-star', '4★ copies'],
		['checks', 'How the engine is checked'],
		['limits', 'Limits and sources']
	] as const;
</script>

<svelte:head>
	<title>How the odds are computed · Genshin Gacha Calc</title>
	<meta
		name="description"
		content="The model behind Genshin Gacha Calc: pity, the 50/50, Capturing Radiance, Epitomized Path, Chronicled Path, Starglitter and how exact odds are computed."
	/>
</svelte:head>

<div class="mx-auto max-w-3xl px-4 pt-6 pb-10 sm:pt-10">
	<header class="mb-6">
		<div class="flex items-center justify-between gap-4">
			<a class="link text-sm" href={resolve('/')}>← Back to the planner</a>
			<ThemeSwitch />
		</div>
		<h1 class="mt-3 text-2xl font-semibold tracking-tight">How the odds are computed</h1>
		<p class="mt-1 text-sm text-muted">
			Model {MODEL_VERSION}. The rates and derived figures on this page are computed by the same
			engine the calculator runs.
		</p>
	</header>

	<main id="main" class="doc space-y-10 text-sm leading-relaxed">
		<nav aria-labelledby="toc-title" class="rounded-xl border border-line bg-surface p-4">
			<h2 id="toc-title" class="mb-2 text-sm font-semibold">On this page</h2>
			<ol class="grid list-decimal gap-x-6 gap-y-1 pl-5 sm:grid-cols-2">
				{#each sections as [id, title] (id)}
					<li><a class="link" href="#{id}">{title}</a></li>
				{/each}
			</ol>
		</nav>

		<section id="overview" aria-labelledby="overview-title">
			<h2 id="overview-title">What it computes</h2>
			<p>
				For each milestone of your plan (every character copy and weapon copy you want), the
				calculator gives the chance of reaching it within each number of pulls. The chances are
				<strong>computed exactly</strong> from the model below, not simulated: each is a sum of products
				of the model's probabilities, in double precision.
			</p>
			<p>
				<strong>0% and 100% are never rounded.</strong> They appear only where a separate count in whole
				numbers proves that a milestone is impossible, or certain, at that budget. Anything else shows
				as, for example, "&lt; 0.01%" or "&gt; 99.99%", with the exact figure in the tooltip.
			</p>
			<p>
				Starglitter mode is the one approximation: it is checked against a pull-by-pull simulation
				and stays within 0.2 percentage points when a plan's objectives share no characters (<a
					class="link"
					href="#starglitter"
				>
					Starglitter mode
				</a>).
			</p>
			<p>
				The model is the community's reconstruction of the game's rules. HoYoverse publishes the
				base rates, the consolidated rates and the guarantees, but not the soft-pity curve or the
				full Capturing Radiance rules. Where the model goes beyond what is published, this page says
				so.
			</p>
		</section>

		<section id="pity" aria-labelledby="pity-title-h">
			<h2 id="pity-title-h">5★ rates and pity</h2>
			<p>
				The chance of a 5★ depends only on how many pulls you have made since your last one on that
				banner (your pity). From a soft-pity pull onward, it rises by a fixed step per pull until it
				reaches 100%:
			</p>
			<p class="formula">rate on pull k = base + step × (k − soft pity + 1), at most 100%</p>
			<ScrollTable label="5★ rates by banner">
				<table>
					<thead>
						<tr>
							<th scope="col">Banner</th>
							<th scope="col">Base rate</th>
							<th scope="col">Soft pity from</th>
							<th scope="col">Step</th>
							<th scope="col">100% on pull</th>
							<th scope="col">Pulls per 5★, on average</th>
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
								<td>{f.certainAt}</td>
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
			<p>
				The consolidated rate is one 5★ per {pity.character.meanPulls.toFixed(2)} pulls on the character
				banner, which matches the official {pct(pity.character.official.consolidated, 1)}. On the
				weapon banner the model's rate reaches 100% on pull {pity.weapon.certainAt}, before the
				official hard pity of {pity.weapon.official.hard}, so no weapon 5★ takes more than
				{pity.weapon.certainAt} pulls. About {pct(pity.character.softShare, 0)} of character and
				{pct(pity.weapon.softShare, 0)} of weapon 5★s come in soft pity. The Chronicled Wish publishes
				the character banner's figures, for characters and weapons alike, so the model gives it the same
				curve; its soft pity has not been measured on its own.
			</p>
			<div class="rounded-xl border border-line bg-surface p-4">
				<PityChart character={pity.character} weapon={pity.weapon} />
			</div>
			<p>
				The base rates and step sizes come from the community's statistical model of soft pity
				(genshin-wishes and HoYoLAB, about 24 million wishes) and the Fandom wiki's Wish page. Your
				starting pity shifts only the first 5★: it comes from the same curve, given that no 5★ has
				dropped in the pulls so far.
			</p>
		</section>

		<section id="character" aria-labelledby="character-title">
			<h2 id="character-title">Character Event banner</h2>
			<p>
				Each 5★ is the featured character or one of the {eventPool.standard5} standard 5★ characters (Diluc,
				Jean, Keqing, Mona, Qiqi, Tighnari, Dehya and, since version 5.5, Mizuki). The outcome depends
				on whether your next 5★ is guaranteed and on the Capturing Radiance counter c:
			</p>
			<ScrollTable label="Character Event outcomes">
				<table>
					<thead>
						<tr>
							<th scope="col">Before the 5★</th>
							<th scope="col">Outcome</th>
							<th scope="col">Chance</th>
							<th scope="col">After</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">Guaranteed</th>
							<td>featured</td>
							<td>100%</td>
							<td>not guaranteed, c unchanged</td>
						</tr>
						<tr>
							<th scope="row">Not guaranteed, c = {RADIANCE.certainAt}</th>
							<td>Capturing Radiance: featured</td>
							<td>100%</td>
							<td>c = 1</td>
						</tr>
						<tr>
							<th scope="row" rowspan="3">Not guaranteed, c &lt; {RADIANCE.certainAt}</th>
							<td>won the 50/50: featured</td>
							<td>½</td>
							<td>c − 1 (not below 0)</td>
						</tr>
						<tr>
							<td>Capturing Radiance: featured</td>
							<td>½ × r<sub>c</sub></td>
							<td>c = 1</td>
						</tr>
						<tr>
							<td>lost: a standard 5★</td>
							<td>½ × (1 − r<sub>c</sub>)</td>
							<td>guaranteed, c + 1</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<p>
				The Radiance check happens only on a would-be loss, which matches the in-game wording: a
				"50.000% chance (excluding the triggering of Capturing Radiance)". Pity, the guarantee and
				the counter are shared by both Character Event wishes and carry over between banners.
			</p>
		</section>

		<section id="radiance" aria-labelledby="radiance-title">
			<h2 id="radiance-title">Capturing Radiance</h2>
			<p>
				The calculator uses OneBST's counter model, fitted to about 4 million pulls made after
				version 5.0 (Reddit, December 2024). The counter starts at {RADIANCE.counterAtV5} with version
				5.0 (2024-08-28), goes down by 1 when you win a 50/50 (not below 0), up by 1 when you lose one,
				and back to 1 after Capturing Radiance. A guaranteed 5★ leaves it alone.
			</p>
			<ScrollTable label="Capturing Radiance by counter">
				<table>
					<thead>
						<tr>
							<th scope="col">Counter c</th>
							<th scope="col">Radiance chance on a would-be loss, r<sub>c</sub></th>
							<th scope="col">50/50 win chance</th>
							<th scope="col">Source</th>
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
										official base rate of {pct(RADIANCE.baseRate, 3)}
									{:else if c === 2}
										not published; set to match the official {pct(RADIANCE.officialLongRun, 0)}
										(you can change it)
									{:else}
										official: three losses in a row force Radiance
									{/if}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				In this chain, the long-run share of 50/50s won is
				<span class="whitespace-nowrap">(1 + w₀) / (2 + a + a·b)</span>, with
				<span class="whitespace-nowrap">w₀ = ½(1 + r₀)</span>,
				<span class="whitespace-nowrap">a = ½(1 − r₁)</span> and
				<span class="whitespace-nowrap">b = ½(1 − r₂)</span>. The counter-2 chance is the one
				unknown: from no boost to certain Radiance it moves the long run from {pct(
					radiance.longRunRange[0],
					2
				)} to
				{pct(radiance.longRunRange[1], 2)}. The default, a {pct(DEFAULT_COUNTER2_WIN, 2)} win chance at
				counter 2, gives exactly the official {pct(radiance.longRun, 0)}, and fits OneBST's
				estimates from before version 5.5 (52–62%).
			</p>
			<p>
				You can change it in the planner's Advanced settings (the gear at the top). It moves the
				chances in between, but never the Impossible and Guaranteed points, which depend only on
				which outcomes can happen. The one exception is 100%, which makes losing at counter 2
				impossible.
			</p>
			<p>
				<strong>Why not calibrate it to Paimon.moe?</strong> Paimon.moe's public counts show 58.7%
				of 50/50s won since version 5.5, well above 55%. But Mizuki joined the standard pool in 5.5,
				and the site's
				<a
					class="link"
					href="https://github.com/MadeBaruna/paimon-moe-api/blob/main/src/queue/wish.ts"
					rel="external noopener"
				>
					upload validator
				</a>
				does not list her as a standard 5★, so it rejects every banner upload that contains her. Uploads
				with a Mizuki loss are dropped whole, which biases the rate upward in a way no simple correction
				can undo. The site also reads high without it: in versions 4.1–4.8, when the true rate was exactly
				50%, it showed 51.66%.
			</p>
			<h3>"Unknown" counter</h3>
			<p>
				If you don't know your counter, the calculator averages over the counter values in the
				chain's long run:
			</p>
			<ScrollTable label="Counter when unknown">
				<table>
					<thead>
						<tr>
							<th scope="col">Next 5★</th>
							{#each [0, 1, 2, 3] as c (c)}<th scope="col">c = {c}</th>{/each}
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">Not guaranteed</th>
							{#each radiance.prior as p, c (c)}<td>{share(p, 2)}</td>{/each}
						</tr>
						<tr>
							<th scope="row">Guaranteed (just lost)</th>
							{#each radiance.priorGuaranteed as p, c (c)}<td>{share(p, 2)}</td>{/each}
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<h3>Counter from your latest 5★s</h3>
			<p>
				The counter helper works it out from your Character Event 5★ results, from the latest back,
				each one featured, lost or Capturing Radiance. A featured 5★ right after a lost 50/50 was
				guaranteed and leaves the counter alone; any other won its 50/50. Before the oldest one you
				enter, it starts from the long-run mix above, guaranteed or not, so the oldest featured 5★
				could be either. Each result then weighs every counter by how likely it made that result
				(Bayes' rule). A few 5★s often leave a single counter: Capturing Radiance always leaves 1,
				two 50/50 wins in a row 0 and three losses in a row 3. Once one is left, earlier 5★s can't
				change it, so the history since version 5.0 is never needed. When the counter is still open,
				the calculator uses the odds of each counter that is left:
			</p>
			<ScrollTable label="Counter from the latest 5★s">
				<table>
					<thead>
						<tr>
							<th scope="col">5★s, oldest first</th>
							{#each [0, 1, 2, 3] as c (c)}<th scope="col">c = {c}</th>{/each}
						</tr>
					</thead>
					<tbody>
						{#each radiance.fromRecent as ex, i (i)}
							<tr>
								<th scope="row">{ex.results.map((r) => RESULT[r]).join(', ')}</th>
								{#each ex.odds as p, c (c)}<td>{share(p, 2)}</td>{/each}
							</tr>
						{/each}
					</tbody>
				</table>
			</ScrollTable>
			<p>
				A run of alternating wins and losses never settles it: from counter 0 or 1, a loss leaves 1
				or 2 and a win 0 or 1 again. Telling them apart takes something more, such as two wins or
				three losses in a row, a Capturing Radiance, or the 5★s back to version 5.0, when every
				counter started at {RADIANCE.counterAtV5}. A guarantee from a 50/50 lost before 5.0 carried
				over, so the helper then asks whether your last 5★ before it was one.
			</p>
			<p>
				The calculator keeps your 5★s rather than the counter, so the odds follow the counter-2 win
				chance. At 100% the same 5★s can settle more: counter 2 can't lose a 50/50, so lost,
				featured, lost leaves 2, where any lower setting leaves 2 or 3. Back to 5.0 they set the
				counter at any setting, but at 100% that same run, lost at counter 2, is impossible, and the
				calculator says so.
			</p>
		</section>

		<section id="weapon" aria-labelledby="weapon-title">
			<h2 id="weapon-title">Weapon Event banner</h2>
			<p>
				The banner features two 5★ weapons. You chart one with the Epitomized Path. Fate Points (at
				most 1 since version 5.0) make the next 5★ the charted weapon:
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
				Getting the charted weapon resets Fate Points to 0; any other 5★ gives one. A standard 5★
				makes the next 5★ guaranteed featured. Changing the chart resets Fate Points to 0 and keeps
				the guarantee. Pity and the guarantee carry over between banners; Fate Points do not.
			</p>
			<h3>Which weapon to chart</h3>
			<p>
				With one target weapon, the plan always charts it. With both featured weapons wanted, it
				follows the policy with the fewest 5★s on average, deciding before the first pull and again
				after every 5★. Giving up a Fate Point can be right, because the other weapon is also wanted
				and losing it gives a fresh Fate Point.
			</p>
			<ul>
				{#each weaponRules as rule (rule)}<li>{rule}</li>{/each}
			</ul>
			<p>
				The game lets you change the chart before any pull, so the best chance at a fixed budget can
				come from changing course mid-way, at a point that depends on the budget. On every tested
				case (up to 2 copies of one weapon and 3 of the other, with and without a Fate Point or the
				guarantee), the fewest-5★s policy comes within 4.52 percentage points of that optimum, and
				within 1.81 points except for one more copy of each with a Fate Point and no guarantee. When
				you want at most two featured weapons from a banner, counting any already pulled, it is the
				optimum. A budget-dependent choice only helps when chasing three or more, and then most
				players top up rather than stop at a fixed budget.
			</p>
		</section>

		<section id="chronicled" aria-labelledby="chronicled-title">
			<h2 id="chronicled-title">Chronicled Wish</h2>
			<p>
				The Chronicled Wish brings back older event characters and weapons. You pick one of its 5★s
				as your Designated Item with the Chronicled Path: pick a character and every 5★ there is a
				character, pick a weapon and every 5★ is a weapon. The Lightrace Wish, new in version 6.7,
				has the same rules and shares the same pity.
			</p>
			<ScrollTable label="Chronicled Wish outcomes">
				<table>
					<thead>
						<tr>
							<th scope="col">Before the 5★</th>
							<th scope="col">Designated Item</th>
							<th scope="col">Another 5★ of its type</th>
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
				Any other 5★ gives a Fate Point, and 1 is the most there can be. Getting the Designated
				Item, or picking another one, resets it to 0. So each copy takes one or two 5★s: at most
				{2 * pity.chronicled.certainAt} pulls from pity 0, or {pity.chronicled.certainAt} with the Fate
				Point. There is no Capturing Radiance and no other guarantee. Pity carries over to the next Chronicled
				or Lightrace Wish; Fate Points end with the wish.
			</p>
			<p>
				Each Chronicled card is one Designated Item, and which other 5★ a miss gives doesn't change
				its odds, only its Starglitter (<a class="link" href="#starglitter">Starglitter mode</a>).
			</p>
		</section>

		<section id="plan" aria-labelledby="plan-title">
			<h2 id="plan-title">Plans with several objectives</h2>
			<p>
				Objectives are pulled in order from one budget. You stop pulling for an objective on the
				pull that completes it, and the next starts on the very next pull: the calculator counts
				single pulls, so a 10-pull never overshoots. The state each objective leaves carries into
				the next on the same banner:
			</p>
			<ScrollTable label="What carries over between objectives">
				<table>
					<thead>
						<tr>
							<th scope="col">Carried over</th>
							<th scope="col">Character Event</th>
							<th scope="col">Weapon Event</th>
							<th scope="col">Chronicled Wish</th>
						</tr>
					</thead>
					<tbody>
						<tr>
							<th scope="row">Pity</th><td>yes</td><td>yes</td><td>yes, shared with Lightrace</td>
						</tr>
						<tr><th scope="row">Guarantee</th><td>yes</td><td>yes</td><td>—</td></tr>
						<tr><th scope="row">Radiance counter</th><td>yes</td><td>—</td><td>—</td></tr>
						<tr>
							<th scope="row">Fate Points</th><td>—</td><td>
								no: each weapon card is its own banner
							</td><td>no: getting the item resets them</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<p>
				Your starting state applies to the first objective on each banner. The Fate Points and chart
				you set on the first weapon card are those of the banner running now, and likewise the Fate
				Points toward the first Chronicled card's item. When that banner comes later, they stay at
				0.
			</p>
		</section>

		<section id="exact" aria-labelledby="exact-title">
			<h2 id="exact-title">How the numbers are computed</h2>
			<ul>
				<li>
					<strong>Timing and outcomes are separate.</strong> The pulls between two 5★s don't depend on
					which 5★ dropped. So for each milestone the engine works out how many 5★s it takes (from the
					small chain of guarantee, counter and Fate Point states) and, separately, how many pulls a given
					number of 5★s takes, then combines the two. Objectives are combined in order, with the exact
					distribution of where each one starts.
				</li>
				<li>
					<strong>Nothing is cut off.</strong> Every distribution is kept to its last possible pull, so
					even a 1-in-10¹⁸ tail is computed, not dropped.
				</li>
				<li>
					<strong>Both sides of every chance.</strong> Each chance is computed as success and, separately,
					as failure, from sums of non-negative terms only. A value near 100% is read from its tiny failure
					chance, so "&gt; 99.99%" keeps its digits instead of rounding to 100%.
				</li>
				<li>
					<strong>Exact Impossible and Guaranteed.</strong> A separate count in whole numbers finds, for
					each milestone, the fewest pulls that could reach it (every 5★ on its first pull, every outcome
					lucky) and the most it could take (every 5★ at its last possible pull, every outcome unlucky).
					The badges and the 0% and 100% labels come only from there.
				</li>
				<li>
					<strong>Display.</strong> Chances are rounded to your chosen precision, but never to 0% or 100%:
					a chance that would round to 0% shows as "&lt; 0.01%", with the full figure (for example "1
					in 3.1 × 10¹⁹") in its tooltip.
				</li>
				<li>
					<strong>In your browser.</strong> The engine runs in a background thread on your device. The
					plan is saved in this browser only, and share links carry it in the link itself.
				</li>
			</ul>
		</section>

		<section id="starglitter" aria-labelledby="starglitter-title">
			<h2 id="starglitter-title">Starglitter mode</h2>
			<p>
				Every 4★ and 5★ refunds Masterless Starglitter, and Paimon's Bargains sells an Intertwined
				Fate for {STARGLITTER.perFate}, with no monthly limit. With "Count Starglitter from these
				pulls" on, the budget is the fates you start with, and the Starglitter your plan's own pulls
				refund buys more. Starglitter pays only for pulls after it arrives: a 5★'s own Starglitter
				never pays for that 5★. Starglitter left over from your currency (under {STARGLITTER.perFate})
				joins the first refunds.
			</p>
			<ScrollTable label="Starglitter per item">
				<table>
					<thead>
						<tr>
							<th scope="col">Item</th>
							<th scope="col">New</th>
							<th scope="col">Copy that adds C1–C6</th>
							<th scope="col">Copy beyond C6</th>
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
							<th scope="row">5★ weapon</th><td colspan="3">{STARGLITTER.weapon5}, always</td>
						</tr>
						<tr>
							<th scope="row">4★ weapon</th><td colspan="3">{STARGLITTER.weapon4}, always</td>
						</tr>
					</tbody>
				</table>
			</ScrollTable>
			<h3>Who you already own</h3>
			<p>
				Your targets' copies are known from the cards. For everyone else, the slider "Other
				characters already at C6" sets a share t: in each group (the {eventPool.standard5} standard 5★s,
				the banner's {FEATURED_4} featured 4★s and the {offBanner} other 4★s), that share of the characters
				start at C6 and the rest start unowned. Copies pulled during the plan count as they arrive: a
				character's first copy pays 0 and the next {COPIES_TO_C6 - 1} pay the C1–C6 rate, so at a low
				t refunds grow over a long plan. Each character objective has its own banner, with a new featured
				trio. The weapon banner gives every 4★ character, so its 4★ characters come from all
				{eventPool.characters4}: the other {offBanner} and the character banner's current featured three,
				whose copies from that banner count there too. Ownership is shared between the two banners.
			</p>
			<p>
				These counts are version {EVENT_POOL.asOf}'s: {eventPool.characters4} 4★ characters on a Character
				Event Wish, the featured three included, on Valeriy's debut banner and from 7.3. A new 4★ is featured
				on its debut banner and joins the others from the next version; Amber, Kaeya and Lisa are on no
				Event Wish. New characters raise the counts, and Starglitter mode takes newer ones under Advanced.
				They matter little: one more 4★ character moves the chances by under 0.1 percentage points. One
				more standard 5★ can move them by over half a point at a middling slider, mostly because the share
				of a small group rounds to a different number of characters.
			</p>
			<p>
				A Chronicled Wish has its own characters, which its card asks for: the other 5★ characters a
				miss gives on a character path, and the 4★ characters its 4★s give (by default
				{chronPool.characters5 - 1} and {chronPool.characters4}, as on Dewlit Tranquility). The
				slider applies to each of these groups too. A weapon path's misses are weapons, which always
				pay
				{STARGLITTER.weapon5}.
			</p>
			<h3>4★s</h3>
			<ScrollTable label="4★ rates and mix">
				<table>
					<thead>
						<tr>
							<th scope="col">Banner</th>
							<th scope="col">4★ rate</th>
							<th scope="col">Featured 4★ chance</th>
							<th scope="col">4★s per pull</th>
							<th scope="col">Mix: featured / other characters / other weapons</th>
						</tr>
					</thead>
					<tbody>
						{#each BANNERS as b (b.id)}
							{@const f = four[b.id]}
							{@const off = f.perPull.all - f.perPull.featured}
							<tr>
								<th scope="row">{b.label}</th>
								<td>
									{pct(f.params.base)}; {pct(f.params.soft)} on the {f.params.softAt}th pull since
									the last; certain on the {f.params.hard}th
								</td>
								<td>
									{f.params.featured
										? `${pct(f.params.featured, 0)}, guaranteed after a loss`
										: 'none'}
								</td>
								<td>{pct(f.perPull.all, 2)}</td>
								<td>
									{pct(f.perPull.featured / f.perPull.all)} / {pct(
										f.perPull.offCharacter / f.perPull.all
									)}
									/ {pct((off - f.perPull.offCharacter) / f.perPull.all)}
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
				The featured 4★s are characters on the character banner and weapons on the weapon banner. A
				5★ takes priority over a 4★ that is due, which moves to the next pull. The split of other
				4★s into characters and weapons is Paimon.moe's measured mix over the last 12 banners of
				each type. The Chronicled Wish has no featured 4★s: each is one of the wish's 4★ characters
				or a 4★ weapon, evenly by its details. Paimon.moe's 4.2 million 4★s from five Chronicled
				Wishes are
				{pct(four.chronicled.measured.offCharacters, 2)} characters, spread evenly over each wish's list.
			</p>
			<p>
				Over 90 pulls, 4★ Starglitter pays back on average
				{pct(four.character.refundShare[0])} of their cost on the character banner,
				{pct(four.weapon.refundShare[0])} on the weapon banner and
				{pct(four.chronicled.refundShare[0])} on a Chronicled Wish with {chronPool.characters4} 4★ characters
				when you own nothing, up to {pct(four.character.refundShare[2])},
				{pct(four.weapon.refundShare[2])} and {pct(four.chronicled.refundShare[2])} with everything at
				C6.
			</p>
			<h3>What is approximated</h3>
			<ul>
				<li>
					5★s are counted exactly: when each one arrives and what it refunds, including which
					standard 5★ a loss gives and which other 5★ character a Chronicled miss gives.
				</li>
				<li>
					4★ refunds are random, with their distribution given the number of pulls. The featured
					trio and a Chronicled Wish's 4★ characters are tracked exactly, copy by copy; the other {offBanner}
					4★ characters of the Event banners pay by their expected ownership after the 4★s so far. Each
					objective's 4★s start from the long-run 4★ pity state, and a 5★ pull costs about
					{four.character.fiveStarPullLoss.toFixed(2)} (character banner),
					{four.weapon.fiveStarPullLoss.toFixed(2)} (weapon banner) or
					{four.chronicled.fiveStarPullLoss.toFixed(2)} (Chronicled Wish) pulls' worth of 4★s.
				</li>
				<li>
					Each Chronicled card's wish starts afresh, apart from the standard 5★s and the Event
					banners' 4★s, and copies pulled elsewhere never count toward its characters.
				</li>
				<li>
					<strong>Objectives that share characters are left out.</strong> The curves assume each character
					objective features its own three 4★s, each Chronicled card is on its own wish, and none of your
					targets is a standard 5★ or on another card's wish. The plan doesn't say which phase or wish
					an objective is on, and real plans often overlap: the two Character Event Wishes of a phase
					feature the same three 4★s. With an overlap the curves can be off by several points, either
					way. Measured by the simulation with the overlap in place: two C6 objectives on one phase's
					banners, 4.7 points low (slider at 0%); two C6 cards on one Chronicled Wish, 7.2 low; two C0
					cards on Dewlit Tranquility, 2.7 high at 75% or 100% and 1.3 low at 50%, and 11 high on a wish
					of 2 characters at 100%; a weapon objective, then a character one on the same phase, 0.3 low;
					a C0, then a Chronicled card for a standard 5★ like Keqing, 1.4 high at 100%.
				</li>
				<li>
					When Starglitter arrives between 5★s is modeled one step back: a refund can pay for the
					next stretch of pulls, not two stretches later.
				</li>
				<li>
					Chances closer than {sci(FFT_FLOOR * 100, 1)}&#8239;% to 0% or 100% are not resolved; they
					show as the floor, with a note.
				</li>
			</ul>
			<p>
				<strong>Impossible and Guaranteed stay certain.</strong> They allow for what the curves leave
				out: any of your other targets may be among the standard 5★s (Keqing was featured on a Character
				Event Wish) or on a Chronicled Wish, with the slider's share covering the other members. "Impossible"
				uses the luckiest pulls and refunds: a lost 50/50 or a Chronicled miss may also be a character
				the plan already owns, another objective's target among them, and one that gives a later target
				makes that target's own copies pay as duplicates. "Guaranteed" uses the least Starglitter the
				game allows: the fewest 4★s (each at its hard pity, pushed back by 5★s), the cheapest ones the
				4★ guarantee and the ownership limits allow, and the cheapest standard 5★s and Chronicled misses,
				each of your other targets among them as a new character. It ignores the game's balancing of 4★
				characters against weapons, so it can appear a little later than the true point, never earlier.
				Since both hold whichever wishes and banners your targets share, "Possible from" is the earliest
				any of them allows: with your targets kept out of the pools, as the curves keep them, a milestone
				can still be at 0% there.
			</p>
			<h3>Checked against a simulation</h3>
			<p>
				A pull-by-pull simulation plays the real mechanics: every 4★ and 5★ drop with its owner, the
				Starglitter balance, and fates bought only once the Starglitter has arrived. Each scenario
				runs {STARGLITTER_VALIDATION.scale} to {2 * STARGLITTER_VALIDATION.scale} million times, and the
				curves stay within {worstGap.toFixed(2)} percentage points of it; the budget is 0.2 points beyond
				twice the simulation's noise. Targets start unowned unless the plan says otherwise, and a Chronicled
				Wish has {chronPool.characters5} 5★ and {chronPool.characters4} 4★ characters. All of this is
				for objectives that share no characters beyond what the model follows (the weapon banner giving
				the featured three of the character objective before it, as in C6, then R5); overlapping ones
				are the exception above.
			</p>
			<ScrollTable label="Starglitter mode against the simulation">
				<table>
					<thead>
						<tr>
							<th scope="col">Plan</th>
							<th scope="col">Others at C6</th>
							<th scope="col">Largest gap</th>
							<th scope="col">Simulation noise (1σ)</th>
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
		</section>

		<section id="four-star" aria-labelledby="four-star-title">
			<h2 id="four-star-title">4★ copies</h2>
			<p>
				Under "Also count a 4★", name a 4★ character or weapon and say where it can drop on each
				objective. The results' "4★ copies" tab then shows what your plan's own pulls give of it,
				within the pulls you read the results at and by the plan's end: the chance of each
				constellation, C0 to C6, or refinement, R1 to R5, with its own curves, pulls needed and
				table like the 5★ milestones'; where its copies end up; and the expected copies, with a
				breakdown by objective. The expected copies are raw, past C6 or R5 too. The pulls are the
				plan's: they stop when its last objective completes, so a 4★'s chances level off there,
				below 100%. With Starglitter counted the budget is in fates, so only the plan-end values
				show.
			</p>
			<h3>Where it can drop</h3>
			<ul>
				<li>
					<strong>Featured:</strong> one of the {FEATURED_4} featured characters on a Character Event
					Wish, or of the {FEATURED_4W} featured weapons on a Weapon Event Wish. A 4★ is featured by the
					4★ 50/50 ({pct(FOUR_STAR.character.featured, 0)}, or {pct(FOUR_STAR.weapon.featured, 0)} on
					the weapon banner) and always after a loss, then each featured one is equally likely.
				</li>
				<li>
					<strong>Off-banner:</strong> any other 4★ of an Event Wish. It is a character or a weapon
					by the measured mix above, then equally likely among the pool: {offBanner} off-banner characters
					or {eventPool.weapons4} standard 4★ weapons on the character banner; all {eventPool.characters4}
					characters, or the {weaponPool4} standard weapons it doesn't feature, on the weapon banner.
					The pools are an advanced setting.
				</li>
				<li>
					<strong>In this wish:</strong> half a Chronicled Wish's 4★s are characters from its list and
					half are 4★ weapons, each equally likely; the card asks how many it has.
				</li>
			</ul>
			<p>
				A new 4★ character is featured on its debut banner and drops off-banner only from the next
				version; 4★ weapons exclusive to the weapon banner drop only when featured. "Only when
				featured" sets every other objective to None.
			</p>
			<h3>How it is computed</h3>
			<p>
				An expectation is a sum over pulls of the chance that each pull gives the item, so it is
				computed exactly without the full distribution of copies. Each banner has its own 5★ pity,
				4★ pity and 4★ guarantee, and which 5★ drops never changes when they come. One pass over a
				banner's pulls tracks the 5★s so far, both pities and the 4★ guarantee, and gives each
				pull's chance of a featured and of an off-banner 4★. The outcome chains give the chance an
				objective is still running after each number of 5★s, and the other banners' pulls before it
				place its pulls in the plan. It runs after the 5★ odds, which never wait for it.
			</p>
			<p>
				The chance of each constellation or refinement needs the copies themselves, so a second pass
				over each banner's pulls also counts the item's copies, up to 7 for a character and 5 for a
				weapon. When the item's chance differs between a banner's objectives it also follows which
				objective is running, by the chance that each 5★ ends it. The banners' passes are then
				combined in plan order. Like the 5★ odds, every step adds up chances without dropping any,
				so tiny chances keep their precision. It can take a few seconds on long plans; the expected
				copies show first.
			</p>
			<h3>4★ pity</h3>
			<p>
				With a 4★ counted, each banner's starting state can take its 4★ pity and 4★ guarantee. Left
				unknown, the planner uses the long-run 4★ state given the banner's 5★ pity: just after a 5★
				a 4★ is often due, since the 5★ took its pull.
			</p>
			<p>
				From pity 0 with the 4★ state unknown, one featured 4★ gives {copies.C0.copies.toFixed(2)}
				copies by the end of a C0, {copies.C6.copies.toFixed(2)} by C6,
				{copies.R1.copies.toFixed(2)} by an R1 on the weapon banner and {copies.R5.copies.toFixed(
					2
				)}
				by R5: its long-run rate of {pct(copies.C0.perPull, 3)} per pull ({pct(
					copies.R1.perPull,
					3
				)} on the weapon banner, 5★s taking priority) times the expected pulls. Within fewer pulls, or
				from a known 4★ state, that shortcut is off: a C0 started with a 4★ due and guaranteed featured
				gives {copies.C0due.copies.toFixed(2)}, and one started just after a featured 4★
				{copies.C0fresh.copies.toFixed(2)}.
			</p>
			<p>
				By the end of that C0 the featured 4★ is at least C0 with {pct(copies.C0.atLeast[0], 2)} and C6
				with {pct(copies.C0.atLeast[6], 2)}; over a C6 it reaches C6 with {pct(
					copies.C6.atLeast[6],
					2
				)}. A featured 4★ weapon reaches R1 with {pct(copies.R1.atLeast[0], 2)} by the end of an R1, and
				R5 with {pct(copies.R5.atLeast[4], 2)} by the end of an R5.
			</p>
		</section>

		<section id="checks" aria-labelledby="checks-title">
			<h2 id="checks-title">How the engine is checked</h2>
			<ul>
				<li>
					A separate pull-by-pull calculation, with no shortcuts, agrees with the engine to 1 part
					in 10¹² on small plans, for both the chance and its complement.
				</li>
				<li>
					Exact fractions confirm the smallest tails, for example the 2.19 × 10⁻¹⁸ chance of C6
					within 7 pulls.
				</li>
				<li>
					Hand-derived thresholds: a C0 from pity 0 without a guarantee is certain by 180 pulls at
					counter 1 and by 90 at counter 3; an R1 without a Fate Point is certain by 154 pulls; a
					Chronicled Wish copy is certain by 180, or 90 with a Fate Point.
				</li>
				<li>
					A Monte Carlo simulation of the real mechanics agrees within 5 standard errors with
					Starglitter off; no simulated run ever falls outside the Impossible and Guaranteed points.
				</li>
				<li>
					The weapon policy is checked against brute-force searches, and its gap to the per-pull
					optimum is measured on every tested case.
				</li>
				<li>
					4★ copies agree with a pull-by-pull calculation of every banner's 5★ and 4★ pity to 1 part
					in 10¹² on small plans, both the expected copies and the chance of each number of copies,
					and with the simulation: within 3 standard errors for the expected copies, and 4 for the
					chances of each constellation or refinement.
				</li>
			</ul>
		</section>

		<section id="limits" aria-labelledby="limits-title">
			<h2 id="limits-title">Limits and sources</h2>
			<p>
				Not modeled: a 4★ as an objective of its own (the pulls are the 5★ plan's), and its copies
				at a budget in fates; which objectives share a phase or a wish (Starglitter mode); a lost
				50/50 or a Chronicled miss that gives another item you want (each card counts only its own
				banner's copies); the standard banner; and future rule changes.
			</p>
			<p>Sources:</p>
			<ul>
				<li>
					The in-game wish details: base and consolidated rates, guarantees, Capturing Radiance.
				</li>
				<li>
					The community statistical model of soft pity (genshin-wishes and HoYoLAB) and the Fandom
					wiki's <a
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
					</a>
					and
					<a
						class="link"
						href="https://genshin-impact.fandom.com/wiki/Masterless_Starglitter"
						rel="external noopener"
					>
						Masterless Starglitter
					</a> pages.
				</li>
				<li>
					OneBST's Capturing Radiance counter model (Reddit, December 2024;
					<a class="link" href="https://github.com/OneBST" rel="external noopener">GitHub</a>).
				</li>
				<li>
					<a class="link" href="https://paimon.moe" rel="external noopener">Paimon.moe</a>'s 4★ mix
					and 50/50 counts.
				</li>
			</ul>
		</section>
	</main>

	<SiteFooter />
</div>
