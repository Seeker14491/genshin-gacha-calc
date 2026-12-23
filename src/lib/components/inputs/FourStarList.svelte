<script lang="ts">
	// "Also count a 4★" (PLAN.md §1.8, §4.2): the tracked 4★s, below the objectives whose pulls give
	// their copies, and the Event pools they read while Starglitter mode doesn't show them.
	import { store } from '#lib/state/plan.svelte.js';
	import { MAX_FOUR_STARS } from '#lib/state/schema.js';
	import EventPools from './EventPools.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarCard from './FourStarCard.svelte';
	import { focusAfterRemove } from './removal';

	const fourStars = $derived(store.plan.fourStars);

	let list: HTMLUListElement | undefined = $state();
	let add: HTMLButtonElement | undefined = $state();
	/** The focus stays in the list: on the remove button in the card's place, or "+ 4★". */
	function remove(j: number) {
		store.removeFourStar(j);
		focusAfterRemove(
			() => list,
			j,
			() => add
		);
	}
</script>

<section class="space-y-3" aria-labelledby="four-stars-title">
	<h2 id="four-stars-title" class="text-base font-semibold">Also count a 4★</h2>
	{#if fourStars.length}
		<ul bind:this={list} class="space-y-3">
			{#each fourStars as f, j (f.id)}
				<li class="card p-0" data-four-star={f.id}>
					<FourStarCard index={j} onremove={() => remove(j)} />
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted">
			How many copies of a 4★ character or weapon will your pulls bring? Add it to see. To pull for
			one, add it on its wish's card above.
		</p>
	{/if}
	<FieldIssues issues={store.issuesAt('fourStars')} />
	<div class="flex flex-wrap items-center gap-2">
		<button
			bind:this={add}
			type="button"
			class="btn"
			disabled={!store.canAddFourStar}
			onclick={() => store.addFourStar()}
		>
			+ 4★
		</button>
		{#if !store.canAddFourStar}<span class="text-xs text-muted">
				Up to {MAX_FOUR_STARS} 4★s.
			</span>{/if}
	</div>
	{#if fourStars.length && !store.plan.budget.starglitter.on}
		<div class="rounded-md border border-line bg-sunken px-3 py-1"><EventPools /></div>
	{/if}
</section>
