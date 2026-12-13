<script lang="ts">
	import {
		counterOdds,
		counterProb,
		evidenceStart,
		formatCounters,
		formatProb,
		MAX_PITY_INPUT,
		type Counter
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { phasesRead, pullsOn } from '#lib/state/schema.js';
	import CounterHelper from './CounterHelper.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarStart from './FourStarStart.svelte';
	import NumberField from './NumberField.svelte';
	import Segmented from './Segmented.svelte';
	import Toggle from './Toggle.svelte';

	const ch = $derived(store.plan.start.character);
	const wp = $derived(store.plan.start.weapon);
	const rp = $derived(store.plan.start.chronicled);
	/** Every input, or only those the plan reads: its objectives' banners, and for Starglitter or a tracked 4★
	 * their 4★ states. */
	const all = $derived(store.plan.settings.allStarts);
	const shown = $derived({
		character: all || pullsOn(store.plan, 'character'),
		weapon: all || pullsOn(store.plan, 'weapon'),
		chronicled: all || pullsOn(store.plan, 'chronicled'),
		fourStar: all || phasesRead(store.plan)
	});
	const w2 = $derived(store.counter2Win);
	/** The odds of each counter given the helper's 5★s (null without them, or if invalid). */
	const odds = $derived.by(() => {
		const c = ch.counter;
		if (typeof c !== 'object') return null;
		const start = evidenceStart(c.recent, c);
		return start && counterOdds(c.recent, w2, ch.guaranteed, start);
	});
	let helperOpen = $state(false);
	let adjusted = $state<string | null>(null);

	// A guarantee comes from a lost 50/50, which leaves the counter at 1 or more. With odds from the
	// helper's 5★s, they decide the guarantee, so changing it leaves them behind.
	function setGuaranteed(g: boolean) {
		ch.guaranteed = g;
		adjusted = null;
		if (g && ch.counter === 0) {
			ch.counter = 1;
			adjusted = 'Counter set to 1: a lost 50/50 raises it to at least 1.';
		} else if (typeof ch.counter === 'object') {
			ch.counter = 'unknown';
			adjusted = `Counter set to Unknown: your 5★s said the next one ${g ? "wasn't" : 'was'} guaranteed.`;
		}
	}

	type Choice = Counter | 'unknown' | 'odds';
	const possible = $derived(([0, 1, 2, 3] as Counter[]).filter((c) => (odds?.[c] ?? 0) > 0));
	/** 5★s that settle the counter show as that counter; the plan keeps them, so it follows the
	 * counter-2 setting. */
	const choice = $derived<Choice>(
		typeof ch.counter !== 'object' ? ch.counter : possible.length === 1 ? possible[0] : 'odds'
	);
	function choose(c: Choice) {
		if (c !== 'odds') ch.counter = c;
	}
	const counterOptions = $derived(
		([0, 1, 2, 3, 'odds', 'unknown'] as Choice[])
			.filter((c) => c !== 'odds' || choice === 'odds')
			.map((c) => ({
				value: c,
				label:
					c === 'unknown'
						? 'Unknown'
						: c === 'odds'
							? odds
								? formatCounters(possible)
								: 'From 5★s'
							: String(c),
				disabled: c === 0 && ch.guaranteed,
				title: c === 0 && ch.guaranteed ? 'A guarantee needs counter 1 or more' : undefined
			}))
	);
	const oddsText = $derived(
		possible.map((c) => `${c}: ${formatProb(counterProb(odds!, c), 1).text}`).join(' · ')
	);
</script>

<section class="space-y-5 card" aria-labelledby="start-title">
	<div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
		<h2 id="start-title" class="text-base font-semibold max-4xl:hidden">Starting state</h2>
		<Toggle label="Show all inputs" bind:checked={store.plan.settings.allStarts} />
	</div>

	<div class="space-y-5">
		{#if shown.character}
			<div class="space-y-3 border-line not-first:border-t not-first:pt-4">
				<h3 class="text-sm font-semibold text-muted">Character Event Wish</h3>
				<div class="flex flex-wrap items-start gap-x-6 gap-y-3">
					<NumberField
						label="Pity"
						bind:value={ch.pity}
						min={0}
						max={MAX_PITY_INPUT.character}
						hint="Pulls since your last 5★"
						issues={store.issuesAt('start.character.pity')}
					/>
					<div class="sm:pt-7">
						<Toggle
							label="Next 5★ guaranteed featured"
							bind:checked={() => ch.guaranteed, setGuaranteed}
						/>
					</div>
				</div>
				<div>
					<Segmented
						legend="Capturing Radiance counter"
						bind:value={() => choice, choose}
						options={counterOptions}
					/>
					<FieldIssues issues={store.issuesAt('start.character.counter')} />
					{#if adjusted}
						<p class="mt-1 text-xs text-muted">{adjusted}</p>
					{/if}
					<p class="mt-1 text-xs text-muted">
						{#if typeof ch.counter === 'object'}
							{#if possible.length === 1}{ch.counter.sinceV5
									? 'Replayed from counter 1 at 5.0.'
									: 'Settled by your latest 5★s.'}
							{:else if odds}Odds given your latest 5★s: {oddsText}.{/if}
						{/if}
						<button type="button" class="link" onclick={() => (helperOpen = true)}>
							Calculate my counter
						</button>
					</p>
				</div>
				{#if shown.fourStar}<FourStarStart banner="character" />{/if}
			</div>
		{/if}

		{#if shown.weapon}
			<div class="space-y-3 border-line not-first:border-t not-first:pt-4">
				<h3 class="text-sm font-semibold text-muted">Weapon Event Wish</h3>
				<div class="flex flex-wrap items-start gap-x-6 gap-y-3">
					<NumberField
						label="Pity"
						bind:value={wp.pity}
						min={0}
						max={MAX_PITY_INPUT.weapon}
						hint="Pulls since your last 5★"
						issues={store.issuesAt('start.weapon.pity')}
					/>
					<div class="sm:pt-7">
						<Toggle label="Next 5★ guaranteed featured" bind:checked={wp.guaranteed} />
					</div>
				</div>
				<p class="text-xs text-muted">Fate Points are set on the first weapon objective.</p>
				{#if shown.fourStar}<FourStarStart banner="weapon" />{/if}
			</div>
		{/if}

		{#if shown.chronicled}
			<div class="space-y-3 border-line not-first:border-t not-first:pt-4">
				<h3 class="text-sm font-semibold text-muted">Chronicled Wish</h3>
				<NumberField
					label="Pity"
					bind:value={rp.pity}
					min={0}
					max={MAX_PITY_INPUT.chronicled}
					hint="Pulls since your last 5★ there or on a Lightrace Wish"
					issues={store.issuesAt('start.chronicled.pity')}
				/>
				<p class="text-xs text-muted">
					The Lightrace Wish shares this pity. Fate Points are set on the first Chronicled
					objective.
				</p>
				{#if shown.fourStar}<FourStarStart banner="chronicled" />{/if}
			</div>
		{/if}

		{#if !shown.character && !shown.weapon && !shown.chronicled}
			<p class="text-sm text-muted">Add an objective to enter its banner's pity.</p>
		{/if}
	</div>
</section>

<CounterHelper bind:open={helperOpen} />
