<script lang="ts">
	// The results column: states (errors, computing), then the budget panel, the charts and the table.
	// While a newer result is on its way the previous one stays, dimmed (no skeleton flash).
	import { store } from '#lib/state/plan.svelte.js';
	import { FFT_FLOOR, sci } from '#lib/engine/index.js';
	import { seriesOf } from '#lib/state/results.js';
	import MilestoneCurves from '../charts/MilestoneCurves.svelte';
	import PullsNeeded from '../charts/PullsNeeded.svelte';
	import AtBudget from './AtBudget.svelte';
	import ResultsTable from './ResultsTable.svelte';

	const result = $derived(store.engine?.result ?? null);
	const series = $derived(result ? seriesOf(result) : []);
	const errors = $derived(store.issues.filter((i) => i.severity === 'error'));
	const stale = $derived(store.computing && !!result);
</script>

{#if errors.length}
	<section class="card" aria-labelledby="results-title">
		<h2 id="results-title" class="mb-2 text-base font-semibold">At your budget</h2>
		<div class="rounded-md bg-danger-soft px-3 py-2 text-sm" role="alert">
			<p class="font-medium text-danger">Fix the highlighted inputs to see the odds:</p>
			<ul class="mt-1 list-disc pl-5 text-xs">
				{#each errors as e (e.path + e.code)}<li>{e.message}</li>{/each}
			</ul>
		</div>
	</section>
{:else if store.engine?.error}
	<section class="card" aria-labelledby="results-title">
		<h2 id="results-title" class="mb-2 text-base font-semibold">At your budget</h2>
		<div class="rounded-md bg-danger-soft px-3 py-2 text-sm" role="alert">
			<p class="font-medium text-danger">These odds couldn't be computed.</p>
			<p class="mt-1 text-xs">
				This is a bug in the calculator, not in your plan. Changing an input may get around it; a
				share link of this plan helps reproduce it.
			</p>
			<details class="mt-1 text-xs">
				<summary class="cursor-pointer">Technical details</summary>
				<p class="mt-1 font-mono break-all">{store.engine.error}</p>
			</details>
		</div>
	</section>
{:else if !result}
	<section class="card" aria-labelledby="results-title" aria-busy="true">
		<h2 id="results-title" class="mb-2 text-base font-semibold">At your budget</h2>
		<p class="text-sm text-muted">Computing…</p>
	</section>
{:else if !series.length}
	<section class="card" aria-labelledby="results-title">
		<h2 id="results-title" class="mb-2 text-base font-semibold">At your budget</h2>
		<p class="text-sm text-muted">Add an objective to see its odds.</p>
	</section>
{:else}
	<div class="space-y-6 transition-opacity" class:opacity-70={stale} aria-busy={store.computing}>
		<AtBudget {result} {series} />
		<div class="card">
			<MilestoneCurves
				{result}
				{series}
				budget={store.shownBudget}
				canDrag={store.canSetBudget}
				precision={store.plan.settings.precision}
				onpreview={(n) => (store.preview = n)}
				oncommit={(n) => store.commitBudget(n)}
			/>
		</div>
		<div class="card">
			<PullsNeeded
				{series}
				unit={result.unit}
				budget={store.shownBudget}
				bind:confidence={store.confidence}
			/>
		</div>
		<div class="card">
			<ResultsTable
				{series}
				unit={result.unit}
				budget={store.shownBudget}
				confidence={store.confidence}
				precision={store.plan.settings.precision}
			/>
		</div>
		{#if result.unit === 'fates'}
			<p class="text-xs text-muted">
				Starglitter mode is approximate: checked against a pull-by-pull simulation, its chances stay
				within 0.2 percentage points, and it does not resolve chances within
				{sci(FFT_FLOOR * 100, 1)}&#8239;% of 0% or 100%. Impossible and Guaranteed stay certain;
				Guaranteed assumes the least Starglitter the pulls could give.
			</p>
		{/if}
		<p class="text-xs text-muted">
			Computed in {store.engine?.ms.toFixed(0)} ms · model {result.modelVersion}
		</p>
	</div>
{/if}
