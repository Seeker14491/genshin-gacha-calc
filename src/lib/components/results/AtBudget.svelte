<script lang="ts">
	// "At your budget" (PLAN.md §4.3, item 2): every milestone's chance within the budget as a big
	// number with exact Impossible / Guaranteed badges, the Fate Point options for two-weapon
	// objectives, and where you'll end up.
	import { DEFAULT_COUNTER2_WIN, probAt, type PlanResult } from '#lib/engine/index.js';
	import { describeOption } from '#lib/state/fatepoint.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { unitWords, type Series } from '#lib/state/results.js';
	import { weaponNames } from '#lib/state/schema.js';
	import OutcomeBar from '../charts/OutcomeBar.svelte';
	import Segmented from '../inputs/Segmented.svelte';
	import ProbText from './ProbText.svelte';

	let { result, series }: { result: PlanResult; series: Series[] } = $props();

	const pulls = $derived(store.shownBudget);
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
		budget: 'best at this budget',
		dominant: 'best at every budget',
		'no-budget': 'recommended'
	} as const;

	function strategyLine(objectiveId: string, index: number) {
		const info = result.strategies.find((s) => s.objectiveId === objectiveId);
		const o = store.plan.objectives[index];
		if (!info || !info.showControl || store.preview !== null || o?.kind !== 'weapon') return null;
		return { info, names: weaponNames(o, index) };
	}
</script>

<section class="space-y-4 card" aria-labelledby="results-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="results-title" class="text-base font-semibold">
			At your budget{#if pulls !== null}: <span class="tabular-nums">{fmt(pulls)}</span>
				{unit.many}{/if}
			{#if store.preview !== null}<span class="ml-1 text-xs font-normal text-muted"
					>(previewing)</span
				>{/if}
		</h2>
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
		<div class="space-y-4" aria-live="polite">
			{#each groups as g (g.index)}
				{@const strategy = strategyLine(g.items[0].m.objectiveId, g.index)}
				<div>
					<table class="w-full">
						<thead class="sr-only">
							<tr><th>Milestone</th><th>Chance within budget</th></tr>
						</thead>
						<tbody>
							{#each g.items as s (s.m.id)}
								<tr
									class="series border-b border-line last:border-0"
									style:--sl={s.color.light}
									style:--sd={s.color.dark}
									data-milestone={s.m.id}
								>
									<th scope="row" class="py-1.5 pr-2 text-left text-sm font-medium">
										<span
											class="mr-1.5 inline-block size-2.5 rounded-full bg-(--s)"
											aria-hidden="true"
										></span>{s.m.label}
									</th>
									<td class="py-1.5 text-right text-xl font-semibold">
										<ProbText
											prob={probAt(s.m, pulls)}
											{precision}
											support={{ ...s.m, unit: result.unit }}
										/>
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
					{#if strategy}
						{@const { info, names } = strategy}
						{@const rec = info.options[info.recommended]}
						<p class="mt-1 text-xs text-muted">
							Assumes: {describeOption(info.options[info.selected], info, names)}
							({SOURCE[info.source]}).
							<!-- The options' own chances are in pulls; next to Starglitter-mode chances they mislead. -->
							{#if info.selected !== info.recommended && rec.atBudget && result.unit === 'pulls'}
								The recommended choice gives
								<ProbText prob={rec.atBudget} {precision} badges={false} /> for both weapons.
							{/if}
						</p>
					{/if}
				</div>
			{/each}
		</div>
		{#if series.length}
			<OutcomeBar {result} {series} budget={pulls} {precision} />
		{/if}
	{/if}
</section>
