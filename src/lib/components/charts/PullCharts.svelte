<script lang="ts">
	// The milestone curves above pulls needed (PLAN.md §4.3, items 1 and 3) on one x frame: the same
	// margins (frame.ts) and the same range, so their gold and budget lines stay aligned. The range
	// holds while any gold line is dragged, since it can follow the line and would run away. The 4★
	// tab's copy milestones (`copies`) end at the plan's last guarantee, which the range already
	// reaches, so both tabs share it.
	import type { PlanResult, Precision } from '#lib/engine/index.js';
	import { xMax, type Series } from '#lib/state/results.js';
	import type { DragHandlers } from './frame';
	import MilestoneCurves from './MilestoneCurves.svelte';
	import PullsNeeded from './PullsNeeded.svelte';

	let {
		result,
		variant = 'objectives',
		series,
		at,
		budget,
		precision,
		confidence = $bindable(),
		highlight = $bindable(null),
		stale = false,
		onexplore,
		onback,
		class: className = ''
	}: {
		result: PlanResult;
		variant?: 'objectives' | 'copies';
		series: Series[];
		at: number | null;
		budget: number | null;
		precision: Precision;
		confidence: number;
		highlight?: string | null;
		/** Newer results are on their way (the 4★ tab's own pending state). */
		stale?: boolean;
		onexplore: (n: number) => void;
		onback: () => void;
		class?: string;
	} = $props();

	let held = $state<number | null>(null);
	const xmax = $derived(held ?? xMax(result, budget, at));
	/** One drag at a time: `held` is set only while a gold line is being dragged. */
	const drag: DragHandlers = {
		start: () => {
			if (held !== null) return false;
			held = xmax;
			return true;
		},
		move: (n) => onexplore(n),
		end: () => (held = null)
	};
</script>

<div class="flex flex-col gap-6 {className}">
	<div class="flex grow flex-col card">
		<MilestoneCurves
			unit={result.unit}
			{variant}
			{series}
			{at}
			{budget}
			{xmax}
			{precision}
			{drag}
			{onback}
			{stale}
			bind:highlight
		/>
	</div>
	<div class="card">
		<PullsNeeded
			{series}
			unit={result.unit}
			{at}
			{budget}
			{xmax}
			{drag}
			{onback}
			{stale}
			bind:confidence
			bind:highlight
		/>
	</div>
</div>
