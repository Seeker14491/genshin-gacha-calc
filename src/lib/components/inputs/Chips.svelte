<script lang="ts">
	// An objective's milestones as chips, which take part in the results' shared highlight.
	import { milestoneColors } from '../charts/palette';
	import { store } from '#lib/state/plan.svelte.js';
	import { milestoneChips, type UiObjective } from '#lib/state/schema.js';

	let {
		o,
		index,
		names
	}: {
		o: UiObjective;
		index: number;
		/** The targets' names, in order, on a card with several. */
		names?: string[];
	} = $props();

	const chips = $derived(milestoneChips(o));
	const colors = $derived(milestoneColors(index, chips.length));
	const label = (c: (typeof chips)[number]) =>
		typeof c.group === 'number' ? `${names?.[c.group]} ${c.label}` : c.label;
	/** The engine's id for the i-th milestone (chips list them in the same order). */
	const idOf = (i: number) => `${o.id}#${i + 1}`;
</script>

{#if chips.length}
	<ul class="flex flex-wrap gap-1" aria-label="Milestones">
		{#each chips as c, i (i)}
			<li
				class="series inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium {store.highlight ===
				idOf(i)
					? 'border-(--s) bg-surface'
					: 'border-line bg-sunken'}"
				style:--sl={colors[i].light}
				style:--sd={colors[i].dark}
				title={label(c)}
				onpointerenter={() => (store.highlight = idOf(i))}
				onpointerleave={() => (store.highlight = null)}
			>
				<span class="size-2 shrink-0 rounded-full bg-(--s)" aria-hidden="true"></span>
				<span class="inline-block max-w-40 truncate">{label(c)}</span>
			</li>
		{/each}
	</ul>
{/if}
