<script lang="ts">
	// A banner's 4★ state at the start (PLAN.md §1.8, §4.2), shown only with a 4★ tracked: Unknown by
	// default, or the 4★ pity and, on the Event Wishes, the 4★ guarantee.
	import { FOUR_STAR } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import type { UiFourStarStart } from '#lib/state/schema.js';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';

	let { banner }: { banner: 'character' | 'weapon' | 'chronicled' } = $props();

	const s = $derived(store.plan.start[banner].fourStar);
	/** The Event Wishes' 4★ state has a guarantee; the Chronicled Wish's has none. */
	const event = $derived(banner === 'chronicled' ? null : (s as UiFourStarStart));
</script>

<div class="space-y-2">
	<Toggle label="Enter my 4★ pity" bind:checked={s.known} />
	{#if s.known}
		<div class="flex flex-wrap items-start gap-x-6 gap-y-3">
			<NumberField
				label="4★ pity"
				bind:value={s.pity}
				min={0}
				max={FOUR_STAR[banner].hard}
				hint="Pulls since your last 4★"
				issues={store.issuesAt(`start.${banner}.fourStar.pity`)}
			/>
			{#if event}
				<div class="sm:pt-7">
					<Toggle label="Next 4★ guaranteed featured" bind:checked={event.guaranteed} />
				</div>
			{/if}
		</div>
	{:else}
		<p class="text-xs text-muted">
			Unknown uses the long-run odds of each 4★ pity{banner === 'chronicled'
				? ''
				: ' and 4★ guarantee'}, given the 5★ pity above.
		</p>
	{/if}
</div>
