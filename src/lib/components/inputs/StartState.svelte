<script lang="ts">
	import {
		counterPrior,
		DEFAULT_COUNTER2_WIN,
		MAX_PITY_INPUT,
		type Counter
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import CounterHelper from './CounterHelper.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import NumberField from './NumberField.svelte';
	import RadianceSetting from './RadianceSetting.svelte';
	import Segmented from './Segmented.svelte';
	import Toggle from './Toggle.svelte';

	const ch = $derived(store.plan.start.character);
	const wp = $derived(store.plan.start.weapon);
	const w2 = $derived(store.plan.settings.counter2Win ?? DEFAULT_COUNTER2_WIN);
	const prior = $derived(counterPrior(w2, ch.guaranteed));
	let helperOpen = $state(false);
	let bumped = $state(false);

	// A guarantee comes from a lost 50/50, which leaves the counter at 1 or more.
	function setGuaranteed(g: boolean) {
		ch.guaranteed = g;
		bumped = g && ch.counter === 0;
		if (bumped) ch.counter = 1;
	}

	const counterOptions = $derived(
		([0, 1, 2, 3, 'unknown'] as (Counter | 'unknown')[]).map((c) => ({
			value: c,
			label: c === 'unknown' ? 'Unknown' : String(c),
			disabled: c === 0 && ch.guaranteed,
			title: c === 0 && ch.guaranteed ? 'A guarantee needs counter 1 or more' : undefined
		}))
	);
	const priorText = $derived(
		prior
			.map((w, c) => (w > 0 ? `${c}: ${(w * 100).toFixed(1)}%` : null))
			.filter(Boolean)
			.join(' · ')
	);
</script>

<section class="space-y-5 card" aria-labelledby="start-title">
	<h2 id="start-title" class="text-base font-semibold">Starting state</h2>

	<div class="space-y-3">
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
				bind:value={ch.counter}
				options={counterOptions}
			/>
			<FieldIssues issues={store.issuesAt('start.character.counter')} />
			{#if bumped}
				<p class="mt-1 text-xs text-muted">
					Counter set to 1: a lost 50/50 raises it to at least 1.
				</p>
			{/if}
			<p class="mt-1 text-xs text-muted">
				{#if ch.counter === 'unknown'}
					Unknown uses the long-run mix of counters: {priorText}.
				{:else}
					0 after a recent win, higher after losses; Radiance is certain at 3.
				{/if}
				<button type="button" class="link" onclick={() => (helperOpen = true)}
					>Find my counter</button
				>
			</p>
		</div>
		<details class="group rounded-md border border-line bg-sunken px-3 py-2">
			<summary class="cursor-pointer text-sm font-medium select-none">
				Advanced
				{#if store.plan.settings.counter2Win !== null}
					<span class="ml-1 rounded bg-accent-soft px-1.5 py-0.5 text-xs">custom Radiance</span>
				{/if}
			</summary>
			<div class="pt-3"><RadianceSetting /></div>
		</details>
	</div>

	<div class="space-y-3 border-t border-line pt-4">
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
	</div>
</section>

<CounterHelper bind:open={helperOpen} />
