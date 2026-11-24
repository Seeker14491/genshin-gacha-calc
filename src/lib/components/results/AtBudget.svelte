<script lang="ts">
	// "At your budget" (PLAN.md §4.3, item 2): every milestone's chance within the budget as a big
	// number with exact Impossible / Guaranteed badges, and where you'll end up. Or at another pull
	// count picked on the charts, with a way back that takes the place of the "your budget" badge, so
	// nothing moves. Milestones run down two columns when the panel is wide enough. On the 4★ tab the
	// header stays and the tracked 4★s' copies take the body (FourStarPanel).
	import { DEFAULT_COUNTER2_WIN, probAt, type PlanResult } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		outcomeSteps,
		unitWords,
		type FourStarItem,
		type FourStarRow,
		type Series
	} from '#lib/state/results.js';
	import OutcomeBar from '../charts/OutcomeBar.svelte';
	import Segmented from '../inputs/Segmented.svelte';
	import FourStarPanel from './FourStarPanel.svelte';
	import ProbText from './ProbText.svelte';

	let {
		result,
		series,
		variant = 'objectives',
		items = [],
		fourStars = [],
		fourStarsPending = false,
		fourStarsError = null
	}: {
		result: PlanResult;
		series: Series[];
		variant?: 'objectives' | 'copies';
		items?: FourStarItem[];
		fourStars?: FourStarRow[];
		fourStarsPending?: boolean;
		/** Why the 4★ copies failed, or null. */
		fourStarsError?: string | null;
	} = $props();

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
						aria-hidden="true"
					>
						your budget
					</span>
					<button
						type="button"
						class="col-start-1 row-start-1 rounded-full bg-accent-ink px-2.5 py-0.5 text-xs font-semibold text-surface shadow-sm hover:bg-accent-ink/85"
						class:invisible={!store.exploring}
						onclick={() => (store.explore = null)}
					>
						← Back to budget{#if store.budget.pulls !== null}: <span class="tabular-nums">
								{fmt(store.budget.pulls)}
							</span>{/if}
					</button>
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
		<!-- Opens the Advanced settings it comes from, to change or reset it. -->
		<button
			type="button"
			class="block rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-ink hover:underline"
			title="Change it in Advanced settings"
			onclick={() => (store.settingsOpen = true)}
		>
			Custom Radiance: {(custom * 100).toFixed(2)}% at counter 2 (default {(
				DEFAULT_COUNTER2_WIN * 100
			).toFixed(2)}%)
		</button>
	{/if}

	<!-- Without a budget the copies, like the odds, wait for one; in Starglitter mode they are read
	     at the plan's end anyway. -->
	{#if variant === 'copies' && (pulls !== null || result.unit === 'fates')}
		<FourStarPanel
			{items}
			rows={fourStars}
			unit={result.unit}
			at={pulls}
			{precision}
			pending={fourStarsPending}
			error={fourStarsError}
			bind:highlight={store.highlight}
		/>
	{:else if pulls === null}
		<p class="text-sm text-muted">
			{store.budgetOff ? 'Turn on a budget' : 'Enter a budget'} to see the odds.
		</p>
	{:else}
		<!-- ARIA tables of divs, so their rows can flow down columns. -->
		<div class="gap-x-8 {series.length > 1 ? '@xl:columns-2' : ''}" aria-live="polite">
			{#each groups as g, gi (g.index)}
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
			{/each}
		</div>
		{#if series.length}
			<OutcomeBar
				steps={outcomeSteps(result, series, pulls)}
				title="Furthest milestone reached"
				{precision}
				bind:highlight={store.highlight}
			/>
		{/if}
	{/if}
</section>
