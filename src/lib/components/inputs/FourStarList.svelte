<script lang="ts">
	// "Also count a 4★" (PLAN.md §1.8, §4.2): the tracked 4★s, below the objectives whose pulls give
	// their copies, and the Event pools they read while Starglitter mode doesn't show them.
	import { store } from '#lib/state/plan.svelte.js';
	import { MAX_FOUR_STARS } from '#lib/state/schema.js';
	import EventPools from './EventPools.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarCard from './FourStarCard.svelte';

	const fourStars = $derived(store.plan.fourStars);
</script>

<section class="space-y-3" aria-labelledby="four-stars-title">
	<div class="flex items-baseline justify-between gap-2">
		<h2 id="four-stars-title" class="text-base font-semibold">Also count a 4★</h2>
		<span class="text-xs text-muted">Expected copies along the way</span>
	</div>
	{#if fourStars.length}
		<ul class="space-y-3">
			{#each fourStars as f, j (f.id)}
				<li class="card p-0" data-four-star={f.id}><FourStarCard index={j} /></li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted">
			How many copies of a 4★ character or weapon will your pulls bring? Add it to see.
		</p>
	{/if}
	<FieldIssues issues={store.issuesAt('fourStars')} />
	<div class="flex flex-wrap items-center gap-2">
		<button
			type="button"
			class="btn"
			disabled={!store.canAddFourStar}
			onclick={() => store.addFourStar()}>+ 4★</button
		>
		{#if !store.canAddFourStar}<span class="text-xs text-muted">Up to {MAX_FOUR_STARS} 4★s.</span
			>{/if}
	</div>
	{#if fourStars.length && !store.plan.budget.starglitter.on}
		<div class="rounded-md border border-line bg-sunken px-3 py-1"><EventPools /></div>
	{/if}
</section>
