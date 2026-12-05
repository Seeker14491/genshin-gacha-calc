<script lang="ts">
	// The results column: states (errors, computing), then the budget panel, the charts and the table.
	// With room for two columns, the panel and the table go left and the charts, stacked on one x
	// frame, right. While a newer result is on its way the previous one stays, dimmed (no skeleton
	// flash); so do the 4★ results while their engine messages are on their way.
	// With tracked 4★s, tabs switch all three between the 5★ objectives and the 4★s' copy milestones
	// (PLAN.md §4.3); the panel's header, the pull count read at and the x range stay. In Starglitter
	// mode the 4★ tab has no charts: its copies are read at the plan's end.
	// With a milestone assumed reached (PLAN.md §2.12), the 5★ tab's views show the later milestones
	// given it: within the same count, or in pulls after it once those curves are in (until then,
	// dimmed, within the same count).
	import { store } from '#lib/state/plan.svelte.js';
	import { FFT_FLOOR, sci } from '#lib/engine/index.js';
	import {
		assumedIn,
		assumedSeries,
		fourStarItems,
		fourStarRows,
		fourStarStatus,
		sameRef,
		seriesOf,
		type Assumption
	} from '#lib/state/results.js';
	import PullCharts from '../charts/PullCharts.svelte';
	import AtBudget from './AtBudget.svelte';
	import ResultsTable from './ResultsTable.svelte';

	const result = $derived(store.engine?.result ?? null);
	const series = $derived(result ? seriesOf(result) : []);
	const errors = $derived(store.issues.filter((i) => i.severity === 'error'));
	const stale = $derived(store.computing && !!result);
	const fourStars = $derived(
		result ? fourStarRows(store.plan, store.engine?.fourStars ?? null, result.unit, store.at) : []
	);
	const items = $derived(fourStarItems(store.plan, store.engine?.fourStars ?? null));
	const copySeries = $derived(items.flatMap((i) => i.series ?? []));
	// The 4★ results are a previous request's from the edit on: during the debounce and the plan's
	// computation too, before the plan message says they are pending; an earlier failure is then
	// no longer this input's.
	const fourStarState = $derived(fourStarStatus(store.engine, store.computing));
	const fourStarsPending = $derived(fourStarState.pending);
	const fourStarsError = $derived(fourStarState.error);

	const TABS = [
		{ value: 'objectives', label: '5★ objectives' },
		{ value: 'copies', label: '4★ copies' }
	] as const;
	const tracked = $derived(store.plan.fourStars.length > 0);
	const tab = $derived(tracked ? store.resultsTab : 'objectives');
	const copiesTab = $derived(tab === 'copies');

	const assumption = $derived.by((): Assumption | null => {
		const k = result && store.assumed ? assumedIn(result, store.assumed) : null;
		if (!k || !result) return null;
		const e = store.engine;
		const rest =
			result.unit === 'pulls' &&
			store.assumeMode === 'after' &&
			e?.after &&
			e.afterRef &&
			sameRef(e.afterRef, store.assumed!)
				? e.after
				: null;
		return { k, mode: rest ? 'after' : 'same', rest };
	});
	const shown = $derived(result && assumption ? assumedSeries(result, series, assumption) : series);
	/** The milestones the charts and the table show: under an assumption, those after it. */
	const later = $derived(shown.filter((s) => !s.assumed));
	/** The result the charts' range and unit follow: in pulls after the milestone, its curves. */
	const shownResult = $derived(assumption?.rest ?? result);
	const charts = $derived(!copiesTab || (result?.unit === 'pulls' && copySeries.length > 0));

	let tablist: HTMLDivElement | undefined = $state();
	/** Arrow keys, Home and End move between the tabs (the ARIA tabs pattern). */
	function onTabKey(e: KeyboardEvent) {
		const i = TABS.findIndex((t) => t.value === tab);
		const next =
			e.key === 'ArrowRight'
				? (i + 1) % TABS.length
				: e.key === 'ArrowLeft'
					? (i + TABS.length - 1) % TABS.length
					: e.key === 'Home'
						? 0
						: e.key === 'End'
							? TABS.length - 1
							: null;
		if (next === null) return;
		e.preventDefault();
		store.resultsTab = TABS[next].value;
		tablist?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
	}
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
	{#if tracked}
		<div bind:this={tablist} role="tablist" aria-label="Results" class="mb-4 segments">
			{#each TABS as t (t.value)}
				<button
					type="button"
					role="tab"
					id="results-tab-{t.value}"
					aria-selected={tab === t.value}
					aria-controls="results-panel"
					tabindex={tab === t.value ? 0 : -1}
					class="segment px-3 py-1 text-sm"
					onclick={() => (store.resultsTab = t.value)}
					onkeydown={onTabKey}
				>
					{t.label}
				</button>
			{/each}
		</div>
	{/if}
	<div
		id="results-panel"
		role={tracked ? 'tabpanel' : undefined}
		aria-labelledby={tracked ? `results-tab-${tab}` : undefined}
		class="grid grid-cols-1 gap-6 transition-opacity @min-[68rem]:grid-cols-2 @min-[68rem]:grid-rows-[auto_1fr]"
		class:opacity-70={stale}
		aria-busy={store.computing}
	>
		<AtBudget
			{result}
			series={copiesTab ? series : shown}
			assumption={copiesTab ? null : assumption}
			variant={tab}
			{items}
			{fourStars}
			{fourStarsPending}
			{fourStarsError}
		/>
		{#if charts}
			<PullCharts
				class="@min-[68rem]:col-start-2 @min-[68rem]:row-span-2 @min-[68rem]:row-start-1"
				result={copiesTab ? result : shownResult!}
				variant={tab}
				series={copiesTab ? copySeries : later}
				assumption={copiesTab ? null : assumption}
				at={store.at}
				budget={store.budget.pulls}
				precision={store.plan.settings.precision}
				stale={copiesTab && fourStarsPending}
				bind:confidence={store.confidence}
				bind:highlight={store.highlight}
				onexplore={(n) => store.setExplore(n)}
				onback={() => (store.explore = null)}
			/>
		{:else if result.unit === 'pulls'}
			<!-- The 4★ charts before their first counts, without them, or with nothing to draw. -->
			<div
				class="card text-sm text-muted @min-[68rem]:col-start-2 @min-[68rem]:row-span-2 @min-[68rem]:row-start-1"
				aria-busy={fourStarsPending}
			>
				{fourStarsError
					? 'The copies couldn’t be counted, so there is nothing to chart.'
					: fourStarsPending
						? 'Counting copies…'
						: 'The plan’s pulls can’t give a tracked 4★ a copy, so there is nothing to chart.'}
			</div>
		{/if}
		<div class="self-start card">
			<ResultsTable
				variant={tab}
				series={copiesTab ? copySeries : later}
				assumption={copiesTab ? null : assumption}
				unit={result.unit}
				at={store.at}
				confidence={store.confidence}
				precision={store.plan.settings.precision}
				fourStars={copiesTab ? fourStars : []}
				pending={copiesTab && fourStarsPending}
				empty={fourStarsError
					? 'The copies couldn’t be counted.'
					: fourStarsPending
						? 'Counting copies…'
						: 'No copy milestones within the plan’s pulls.'}
				bind:highlight={store.highlight}
			/>
		</div>
		{#if result.unit === 'fates' && !copiesTab}
			<p class="text-xs text-muted @min-[68rem]:col-span-2">
				Starglitter mode is approximate: checked against a pull-by-pull simulation, its chances stay
				within 0.2 percentage points when the objectives share no characters (a phase's featured
				4★s, a Chronicled Wish), several points otherwise, and it does not resolve chances within
				{sci(FFT_FLOOR * 100, 1)}&#8239;% of 0% or 100%. Impossible and Guaranteed stay certain
				whichever wishes and banners your targets share, so a chance can still be 0% at "Possible
				from"; Guaranteed assumes the least Starglitter the pulls could give.
			</p>
		{/if}
		<p class="text-xs text-muted @min-[68rem]:col-span-2">
			Computed in {store.engine?.ms.toFixed(0)} ms · model {result.modelVersion}
		</p>
	</div>
{/if}
