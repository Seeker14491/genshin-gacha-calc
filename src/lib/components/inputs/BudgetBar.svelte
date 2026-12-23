<script lang="ts">
	// Phone-width sticky bar (PLAN.md §4.1): the pull count the results read at, a slider to move it
	// (like the chart's gold line) and the Starglitter toggle stay one tap away while the results
	// scroll. The budget itself is set in its panel.
	import { store } from '#lib/state/plan.svelte.js';
	import { xMax } from '#lib/state/results.js';
	import Toggle from './Toggle.svelte';

	const result = $derived(store.engine?.result ?? null);
	/** The slider's range, like the charts': held while it is dragged, since it includes the count. */
	let held = $state<number | null>(null);
	const max = $derived(
		held ?? Math.max(100, store.budget.pulls ?? 0, store.at ?? 0, result ? xMax(result) : 0)
	);
	const at = $derived(store.at);
	const unit = $derived(store.plan.budget.starglitter.on ? 'fates' : 'pulls');
	const fmt = (n: number) => n.toLocaleString('en-US');
</script>

<svelte:window onpointerup={() => (held = null)} onpointercancel={() => (held = null)} />

<div
	class="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-4 py-2 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] backdrop-blur lg:hidden"
	role="region"
	aria-label="Quick budget"
>
	<div class="mx-auto flex max-w-xl items-center gap-3">
		<!-- As wide as the largest count, so the slider doesn't move as the digits change. -->
		<span class="inline-grid text-right text-sm font-semibold whitespace-nowrap tabular-nums">
			<span class="invisible col-start-1 row-start-1">{fmt(max)} {unit}</span>
			<span class="col-start-1 row-start-1">{at === null ? '—' : fmt(at)} {unit}</span>
		</span>
		{#if at === null}
			<span class="flex-1 text-xs text-muted">
				{store.budgetOff
					? 'Turn on a budget'
					: store.budgetInvalid
						? 'Fix the budget'
						: 'Enter a budget'}
			</span>
		{:else}
			<input
				type="range"
				class="min-w-0 flex-1 accent-accent-ink"
				min="0"
				{max}
				step="1"
				value={at}
				aria-label="Show the results at a number of {unit}"
				onpointerdown={() => (held = max)}
				oninput={(e) => store.setExplore(e.currentTarget.valueAsNumber)}
			/>
		{/if}
		<!-- Always laid out, so the slider keeps its width when sliding starts. -->
		<button
			type="button"
			class="btn px-2 py-1 text-xs"
			class:invisible={!store.exploring}
			aria-label="Reset to your budget"
			onclick={() => (store.explore = null)}
		>
			Reset
		</button>
		<Toggle
			label="Starglitter"
			bind:checked={store.plan.budget.starglitter.on}
			disabled={store.starglitterLocked}
			title={store.starglitterLocked ? 'Not with a 4★ target' : undefined}
		/>
	</div>
</div>
