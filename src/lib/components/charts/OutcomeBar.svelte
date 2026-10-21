<script lang="ts">
	// "Where you'll end up" (PLAN.md §4.3, item 2): the distribution of the furthest milestone reached
	// within the budget, as one stacked bar with a value list beside it (so nothing is hover-only).
	import { formatProb, type PlanResult, type Precision } from '#lib/engine/index.js';
	import { outcomesAt, type Series } from '#lib/state/results.js';
	import type { ModeColor } from './palette';

	let {
		result,
		series,
		budget,
		precision
	}: { result: PlanResult; series: Series[]; budget: number; precision: Precision } = $props();

	const NONE: ModeColor = { light: '#c3c2b7', dark: '#4a4945' };
	const colorOf = $derived(new Map(series.map((s) => [s.m.id, s.color])));
	const steps = $derived(
		outcomesAt(result, budget).map((o) => ({
			...o,
			label: o.m ? o.m.label : 'No milestone yet',
			color: o.m ? colorOf.get(o.m.id)! : NONE,
			text: formatProb(o.prob, precision).text
		}))
	);
	let width = $state(400);
	let hover = $state<number | null>(null);

	/** White or ink text on a fill, by its luminance. */
	function inkOn(hex: string): string {
		const [r, g, b] = [1, 3, 5].map((i) => {
			const c = parseInt(hex.slice(i, i + 2), 16) / 255;
			return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#0b0b0b' : '#ffffff';
	}
	// Segments under 0.05% are left out of the bar (they would be all gap); the list keeps them.
	const shown = $derived(steps.map((s, i) => ({ ...s, i })).filter((s) => s.prob.p >= 0.0005));
</script>

<figure class="space-y-2" aria-labelledby="outcome-title">
	<figcaption id="outcome-title" class="text-sm font-semibold">
		Where you’ll end up: the furthest milestone reached
	</figcaption>
	<div class="flex h-6 gap-0.5 overflow-hidden rounded" bind:clientWidth={width} aria-hidden="true">
		{#each shown as s (s.i)}
			{@const w = s.prob.p * width}
			<div
				class="series relative flex min-w-0 items-center justify-center text-[11px] font-semibold tabular-nums first:rounded-l last:rounded-r"
				style:flex-grow={s.prob.p}
				style:flex-basis="0"
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
				style:background="var(--s)"
				style:--tl={inkOn(s.color.light)}
				style:--td={inkOn(s.color.dark)}
				class:opacity-50={hover !== null && hover !== s.i}
				onpointerenter={() => (hover = s.i)}
				onpointerleave={() => (hover = null)}
				role="presentation"
			>
				{#if w >= s.text.length * 7 + 12}
					<span class="text-(--tl) dark:text-(--td)">{s.text}</span>
				{/if}
			</div>
		{/each}
	</div>
	<ul class="grid gap-x-4 gap-y-0.5 text-xs sm:grid-cols-2">
		{#each steps as s, i (i)}
			<li
				class="series flex items-center gap-2 rounded px-1"
				class:bg-sunken={hover === i}
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
			>
				<span class="size-2.5 shrink-0 rounded-sm bg-(--s)" aria-hidden="true"></span>
				<span class="min-w-0 flex-1 truncate">{s.label}</span>
				<strong class="tabular-nums">{s.text}</strong>
			</li>
		{/each}
	</ul>
</figure>
