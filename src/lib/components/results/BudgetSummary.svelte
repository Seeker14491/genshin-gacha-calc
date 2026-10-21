<script lang="ts">
	// "At your budget" (PLAN.md §4.3, item 2), minimal until phase 4 adds the charts and the outcome
	// bar: every milestone's chance within the budget, with exact Impossible / Guaranteed flags.
	import { DEFAULT_COUNTER2_WIN, probAt, type MilestoneResult } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { objectiveHue } from '../colors';
	import Segmented from '../inputs/Segmented.svelte';
	import ProbText from './ProbText.svelte';

	const result = $derived(store.engine?.result ?? null);
	const pulls = $derived(store.budget.pulls);
	const errors = $derived(store.issues.filter((i) => i.severity === 'error'));
	const stale = $derived(store.computing && !!result);
	const custom = $derived(store.plan.settings.counter2Win);
	const groups = $derived.by(() => {
		const out: { index: number; milestones: MilestoneResult[] }[] = [];
		for (const m of result?.milestones ?? []) {
			const last = out.at(-1);
			if (last && last.index === m.objectiveIndex) last.milestones.push(m);
			else out.push({ index: m.objectiveIndex, milestones: [m] });
		}
		return out;
	});
	const fmt = (n: number) => n.toLocaleString('en-US');
</script>

<section class="space-y-4 card" aria-labelledby="results-title" aria-busy={store.computing}>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="results-title" class="text-base font-semibold">
			At your budget{#if pulls !== null}: <span class="tabular-nums">{fmt(pulls)}</span> pulls{/if}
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

	{#if errors.length}
		<div class="rounded-md bg-danger-soft px-3 py-2 text-sm" role="alert">
			<p class="font-medium text-danger">Fix the highlighted inputs to see the odds:</p>
			<ul class="mt-1 list-disc pl-5 text-xs">
				{#each errors as e (e.path + e.code)}<li>{e.message}</li>{/each}
			</ul>
		</div>
	{:else if store.engine?.error}
		<p class="text-sm text-danger" role="alert">The calculation failed: {store.engine.error}</p>
	{:else if !result}
		<p class="text-sm text-muted">Computing…</p>
	{:else if !groups.length}
		<p class="text-sm text-muted">Add an objective to see its odds.</p>
	{:else}
		<div class="space-y-4 transition-opacity" class:opacity-60={stale} aria-live="polite">
			{#each groups as g (g.index)}
				<table class="w-full text-sm" style:--hue={objectiveHue(g.index)}>
					<thead class="sr-only">
						<tr><th>Milestone</th><th>Chance within budget</th><th>Range</th></tr>
					</thead>
					<tbody>
						{#each g.milestones as m (m.id)}
							<tr class="border-b border-line last:border-0" data-milestone={m.id}>
								<th scope="row" class="py-1.5 pr-2 text-left font-medium">
									<span
										class="mr-1.5 inline-block size-2.5 rounded-full bg-[oklch(0.65_0.13_var(--hue))]"
										aria-hidden="true"
									></span>{m.label}
								</th>
								<td class="py-1.5 pr-2 text-right font-semibold">
									{#if pulls !== null}
										<ProbText
											prob={probAt(m, pulls)}
											precision={store.plan.settings.precision}
											support={m}
										/>
									{:else}—{/if}
								</td>
								<td class="hidden py-1.5 text-right text-xs text-muted tabular-nums sm:table-cell">
									possible from {fmt(m.possibleFrom)} · guaranteed from {fmt(m.guaranteedFrom)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/each}
			{#if pulls === null}
				<p class="text-sm text-muted">Enter a budget to see the odds.</p>
			{/if}
		</div>
	{/if}
	{#if result && !errors.length}
		<p class="text-xs text-muted">
			Charts and the outcome breakdown come next. Computed in {store.engine?.ms.toFixed(0)} ms.
		</p>
	{/if}
</section>
