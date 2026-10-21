<script lang="ts">
	// Phone-width sticky budget bar (PLAN.md §4.1): the budget and a slider stay one tap away while
	// the results scroll. The slider previews while dragging and commits on release.
	import { store } from '#lib/state/plan.svelte.js';
	import { xMax } from '#lib/state/results.js';

	const result = $derived(store.engine?.result ?? null);
	const max = $derived(
		Math.max(100, store.budget.pulls ?? 0, result ? xMax(result, store.budget.pulls, false) : 0)
	);
	const shown = $derived(store.shownBudget);
</script>

<div
	class="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-4 py-2 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] backdrop-blur lg:hidden"
	role="region"
	aria-label="Quick budget"
>
	<div class="mx-auto flex max-w-xl items-center gap-3">
		<span class="text-sm font-semibold whitespace-nowrap tabular-nums"
			>{shown === null ? '—' : shown.toLocaleString('en-US')} pulls</span
		>
		{#if store.canSetBudget}
			<input
				type="range"
				class="min-w-0 flex-1 accent-accent-ink"
				min="0"
				{max}
				step="1"
				value={shown ?? 0}
				aria-label="Budget in pulls"
				oninput={(e) => (store.preview = e.currentTarget.valueAsNumber)}
				onchange={(e) => store.commitBudget(e.currentTarget.valueAsNumber)}
			/>
		{:else}
			<span class="text-xs text-muted">from your currency</span>
		{/if}
	</div>
</div>
