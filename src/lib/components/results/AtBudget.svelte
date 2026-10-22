<script lang="ts">
	// "At your budget" (PLAN.md §4.3, item 2): every milestone's chance within the budget as a big
	// number with exact Impossible / Guaranteed badges, the Fate Point options for two-weapon
	// objectives, and where you'll end up. Or at another pull count picked on the charts, with a way
	// back that takes the place of the "your budget" badge, so nothing moves. Milestones run down two
	// columns when the panel is wide enough.
	import { DEFAULT_COUNTER2_WIN, probAt, type PlanResult } from '#lib/engine/index.js';
	import { describeOption } from '#lib/state/fatepoint.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { unitWords, type Series } from '#lib/state/results.js';
	import { weaponNames } from '#lib/state/schema.js';
	import OutcomeBar from '../charts/OutcomeBar.svelte';
	import Segmented from '../inputs/Segmented.svelte';
	import ProbText from './ProbText.svelte';

	let { result, series }: { result: PlanResult; series: Series[] } = $props();

	const pulls = $derived(store.at);
	const unit = $derived(unitWords(result.unit));
	const precision = $derived(store.plan.settings.precision);
	const custom = $derived(store.plan.settings.counter2Win);
	const groups = $derived.by(() => {
		const out: { index: number; items: Series[] }[] = [];
		for (const s of series) {
			const last = out.at(-1);
			if (last && last.index === s.m.objectiveIndex) last.items.push(s);
			else out.push({ index: s.m.objectiveIndex, items: [s] });
		}
		return out;
	});
	const fmt = (n: number) => n.toLocaleString('en-US');

	const SOURCE = {
		explicit: 'your choice',
		budget: 'best at your budget',
		dominant: 'best at every budget',
		'no-budget': 'recommended'
	} as const;

	function strategyLine(objectiveId: string, index: number) {
		const info = result.strategies.find((s) => s.objectiveId === objectiveId);
		const o = store.plan.objectives[index];
		if (!info || !info.showControl || o?.kind !== 'weapon') return null;
		return { info, names: weaponNames(o, index) };
	}
</script>

<section class="@container space-y-4 card" aria-labelledby="results-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
			<h2 id="results-title" class="text-base font-semibold">
				{#if pulls === null}At your budget{:else}At <span class="tabular-nums">{fmt(pulls)}</span>
					{unit.many}{#if !store.exploring}<span class="sr-only">, your budget</span>{/if}{/if}
			</h2>
			{#if pulls !== null}
				<!-- Badge and button share one cell, as wide as the wider, both always laid out. -->
				<span class="inline-grid">
					<span
						class="col-start-1 row-start-1 justify-self-start rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-ink"
						class:invisible={store.exploring}
						aria-hidden="true">your budget</span
					>
					<button
						type="button"
						class="col-start-1 row-start-1 rounded-full bg-accent-ink px-2.5 py-0.5 text-xs font-semibold text-surface shadow-sm hover:bg-accent-ink/85"
						class:invisible={!store.exploring}
						onclick={() => (store.explore = null)}
						>← Back to budget{#if store.budget.pulls !== null}: <span class="tabular-nums"
								>{fmt(store.budget.pulls)}</span
							>{/if}</button
					>
				</span>
			{/if}
		</div>
		<Segmented
			legend="Precision"
			legendHidden
			size="sm"
			bind:value={store.plan.settings.precision}
			options={[
				{ value: 0, label: '0', title: 'Whole percent' },
				{ value: 1, label: '0.0' },
				{ value: 2, label: '0.00' },
				{ value: 'full', label: 'Full', title: 'Significant figures' }
			]}
		/>
	</div>
	{#if custom !== null}
		<p
			class="inline-block rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-ink"
		>
			Custom Radiance: {(custom * 100).toFixed(2)}% at counter 2 (default {(
				DEFAULT_COUNTER2_WIN * 100
			).toFixed(2)}%)
		</p>
	{/if}

	{#if pulls === null}
		<p class="text-sm text-muted">Enter a budget to see the odds.</p>
	{:else}
		<!-- ARIA tables of divs, so their rows can flow down columns. -->
		<div class="gap-x-8 {series.length > 1 ? '@xl:columns-2' : ''}" aria-live="polite">
			{#each groups as g, gi (g.index)}
				{@const strategy = strategyLine(g.items[0].m.objectiveId, g.index)}
				<div role="table" class={gi > 0 ? 'mt-4' : ''}>
					<div role="row" class="sr-only">
						<span role="columnheader">Milestone</span>
						<span role="columnheader">Chance</span>
					</div>
					{#each g.items as s (s.m.id)}
						<!-- Hovering only marks the milestone in the other views; the row does nothing. -->
						<!-- svelte-ignore a11y_interactive_supports_focus -->
						<div
							role="row"
							class="series -mx-1.5 flex break-inside-avoid items-center justify-between gap-2 border-b border-line px-1.5 py-1.5 last:border-0"
							class:bg-sunken={store.highlight === s.m.id}
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
							data-milestone={s.m.id}
							onpointerenter={() => (store.highlight = s.m.id)}
							onpointerleave={() => (store.highlight = null)}
						>
							<span role="rowheader" class="text-sm font-medium">
								<span class="mr-1.5 inline-block size-2.5 rounded-full bg-(--s)" aria-hidden="true"
								></span>{s.m.label}
							</span>
							<span role="cell" class="text-right text-xl font-semibold">
								<ProbText
									prob={probAt(s.m, pulls)}
									{precision}
									support={{ ...s.m, unit: result.unit }}
								/>
							</span>
						</div>
					{/each}
				</div>
				{#if strategy}
					{@const { info, names } = strategy}
					{@const rec = info.options[info.recommended]}
					<p class="mt-1 break-before-avoid break-inside-avoid text-xs text-muted">
						Assumes: {describeOption(info.options[info.selected], info, names)}
						({SOURCE[info.source]}).
						<!-- The options' own chances are in pulls; next to Starglitter-mode chances they
						     mislead. They are at the budget, whatever the pull count shown. -->
						{#if info.selected !== info.recommended && rec.atBudget && result.unit === 'pulls'}
							The recommended choice gives
							<ProbText prob={rec.atBudget} {precision} badges={false} /> for both weapons at your budget.
						{/if}
					</p>
				{/if}
			{/each}
		</div>
		{#if series.length}
			<OutcomeBar {result} {series} at={pulls} {precision} bind:highlight={store.highlight} />
		{/if}
	{/if}
</section>
