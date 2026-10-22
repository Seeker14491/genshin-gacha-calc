<script lang="ts">
	// "Where you'll end up" (PLAN.md §4.3, item 2): the distribution of the furthest milestone reached
	// within the budget, as one stacked bar with a value list below it (so nothing is hover-only),
	// read down its columns.
	import { formatProb, type PlanResult, type Precision } from '#lib/engine/index.js';
	import { outcomesAt, type Series } from '#lib/state/results.js';
	import type { ModeColor } from './palette';

	let {
		result,
		series,
		at,
		precision,
		highlight = $bindable(null)
	}: {
		result: PlanResult;
		series: Series[];
		at: number;
		precision: Precision;
		/** The milestone pointed at anywhere in the results. */
		highlight?: string | null;
	} = $props();

	const NONE: ModeColor = { light: '#c3c2b7', dark: '#4a4945' };
	/** The "no milestone yet" step's highlight key (milestone ids are `objective#n`). */
	const NONE_ID = 'none';
	const colorOf = $derived(new Map(series.map((s) => [s.m.id, s.color])));
	const steps = $derived(
		outcomesAt(result, at).map((o) => ({
			...o,
			id: o.m ? o.m.id : NONE_ID,
			label: o.m ? o.m.label : 'No milestone yet',
			color: o.m ? colorOf.get(o.m.id)! : NONE,
			text: formatProb(o.prob, precision).text
		}))
	);
	let width = $state(400);
	/** Milestones off the chain (a two-weapon objective's copies) fade nothing. */
	const faded = (id: string) =>
		highlight !== null && highlight !== id && steps.some((s) => s.id === highlight);

	// Segments under 0.05% are left out of the bar (they would be all gap); the list keeps them.
	const shown = $derived(steps.map((s, i) => ({ ...s, i })).filter((s) => s.prob.p >= 0.0005));
</script>

<figure class="@container space-y-2" aria-labelledby="outcome-title">
	<figcaption id="outcome-title" class="text-sm font-semibold">
		Where you’ll end up: the furthest milestone reached
	</figcaption>
	<div class="flex h-6 gap-0.5 overflow-hidden rounded" bind:clientWidth={width} aria-hidden="true">
		{#each shown as s (s.i)}
			{@const w = s.prob.p * width}
			<div
				class="series relative flex min-w-0 items-center justify-center text-[11px] font-semibold tabular-nums transition-opacity first:rounded-l last:rounded-r"
				style:flex-grow={s.prob.p}
				style:flex-basis="0"
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
				style:background="var(--s)"
				class:opacity-50={faded(s.id)}
				onpointerenter={() => (highlight = s.id)}
				onpointerleave={() => (highlight = null)}
				role="presentation"
			>
				<!-- Values wear text colors on a surface chip, never the series color. -->
				{#if w >= s.text.length * 7 + 18}
					<span class="rounded-sm bg-surface/90 px-1 leading-4 text-ink">{s.text}</span>
				{/if}
			</div>
		{/each}
	</div>
	<ul
		class="grid gap-x-4 gap-y-0.5 text-xs @md:grid-flow-col @md:grid-cols-2"
		style:grid-template-rows="repeat({Math.ceil(steps.length / 2)}, auto)"
	>
		{#each steps as s, i (i)}
			<li
				class="series flex items-center gap-2 rounded px-1"
				class:bg-sunken={highlight === s.id}
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
				onpointerenter={() => (highlight = s.id)}
				onpointerleave={() => (highlight = null)}
			>
				<span class="size-2.5 shrink-0 rounded-sm bg-(--s)" aria-hidden="true"></span>
				<span class="min-w-0 flex-1 truncate">{s.label}</span>
				<strong class="tabular-nums">{s.text}</strong>
			</li>
		{/each}
	</ul>
</figure>
