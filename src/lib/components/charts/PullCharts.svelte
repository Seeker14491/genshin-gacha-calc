<script lang="ts">
	// The milestone curves above pulls needed (PLAN.md §4.3, items 1 and 3) on one x frame: the same
	// margins (frame.ts) and the same range, so their gold and budget lines stay aligned. The range
	// holds while any gold line is dragged, since it can follow the line and would run away. The 4★
	// tab's copy milestones (`copies`) end at the plan's last guarantee, which the range already
	// reaches, so both tabs share it.
	// With a milestone assumed reached within the same count (PLAN.md §2.12) the curves are chances
	// given it, which are no distribution: pulls needed gives way to a note.
	import type { PlanResult, Precision } from '#lib/engine/index.js';
	import { unitWords, xMax, type Assumption, type Series } from '#lib/state/results.js';
	import type { DragHandlers } from './frame';
	import MilestoneCurves from './MilestoneCurves.svelte';
	import PullsNeeded from './PullsNeeded.svelte';

	let {
		result,
		variant = 'objectives',
		series,
		assumption = null,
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
		/** The one shown: in pulls after an assumed milestone, its curves. */
		result: PlanResult;
		variant?: 'objectives' | 'copies';
		series: Series[];
		assumption?: Assumption | null;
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

	/** Where the curves' card stops growing beside a taller panel (MilestoneCurves.svelte). */
	let curvesMax = $state<number>();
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
	<!-- box-content: the maximum is the figure's, without the card's padding and border. -->
	<div
		class="box-content flex grow flex-col card"
		style:max-height={curvesMax === undefined ? undefined : `${curvesMax}px`}
	>
		<MilestoneCurves
			unit={result.unit}
			{variant}
			{series}
			{assumption}
			{at}
			{budget}
			{xmax}
			{precision}
			{drag}
			{onback}
			{stale}
			onmaxheight={(px) => (curvesMax = px)}
			bind:highlight
		/>
	</div>
	<div class="card">
		{#if assumption?.mode === 'same'}
			<h2 class="mb-2 text-base font-semibold">{unitWords(result.unit).title} needed</h2>
			<p class="text-sm text-muted">
				Given {assumption.k.label} within the same {unitWords(result.unit).many}, a chance is no
				distribution of the {unitWords(result.unit).many} needed{result.unit === 'pulls'
					? `: choose “Pulls after it” to see those each later milestone needs after ${assumption.k.label}`
					: ''}.
			</p>
		{:else}
			<PullsNeeded
				{series}
				unit={result.unit}
				after={assumption?.k.label ?? null}
				{at}
				{budget}
				{xmax}
				{drag}
				{onback}
				{stale}
				bind:confidence
				bind:highlight
			/>
		{/if}
	</div>
</div>
