<script lang="ts">
	// "Furthest milestone reached" (PLAN.md §4.3, item 2): a distribution over outcomes, as one
	// stacked bar with a value list below it (so nothing is hover-only), read down its columns. For
	// the objectives, the furthest milestone reached; for a tracked 4★, its copies.
	import { formatProb, type Precision, type Prob } from '#lib/engine/index.js';
	import type { ModeColor } from './palette';

	let {
		steps: raw,
		title,
		precision,
		highlight = $bindable(null)
	}: {
		/** The outcomes in order; `id` matches a milestone's for the highlight. */
		steps: { id: string; label: string; color: ModeColor; prob: Prob }[];
		title: string;
		precision: Precision;
		/** The milestone pointed at anywhere in the results. */
		highlight?: string | null;
	} = $props();

	const uid = $props.id();
	const steps = $derived(raw.map((s) => ({ ...s, text: formatProb(s.prob, precision).text })));
	let width = $state(400);
	/** Milestones without a step (a two-weapon objective's copies before the last) fade nothing. */
	const faded = (id: string) =>
		highlight !== null && highlight !== id && steps.some((s) => s.id === highlight);

	// Segments under 0.05% are left out of the bar (they would be all gap); the list keeps them.
	const shown = $derived(steps.map((s, i) => ({ ...s, i })).filter((s) => s.prob.p >= 0.0005));
</script>

<figure class="@container space-y-2" aria-labelledby="outcome-{uid}">
	<figcaption id="outcome-{uid}" class="text-sm font-semibold">{title}</figcaption>
	<div class="flex h-6 gap-0.5 overflow-hidden rounded" bind:clientWidth={width} aria-hidden="true">
		{#each shown as s (s.i)}
			{@const w = s.prob.p * width}
			<div
				class="series relative flex min-w-0 items-center justify-center text-[11px] font-semibold tabular-nums first:rounded-l last:rounded-r"
				style:flex-grow={s.prob.p}
				style:flex-basis="0"
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
				onpointerenter={() => (highlight = s.id)}
				onpointerleave={() => (highlight = null)}
				role="presentation"
			>
				<!-- Only the fill fades: its value stays readable. -->
				<span
					class="absolute inset-0 rounded-[inherit] bg-(--s) transition-opacity"
					class:opacity-50={faded(s.id)}
				></span>
				<!-- Values wear text colors on a surface chip, never the series color. -->
				{#if w >= s.text.length * 7 + 18}
					<span class="relative rounded-sm bg-surface/90 px-1 leading-4 text-ink">{s.text}</span>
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
