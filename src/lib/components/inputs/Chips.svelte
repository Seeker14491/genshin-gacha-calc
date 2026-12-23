<script lang="ts">
	// An objective's milestones as chips, which take part in the results' shared highlight.
	import { fourStarColors, milestoneColors } from '../charts/palette';
	import { store } from '#lib/state/plan.svelte.js';
	import { goalsOn, milestoneChips, type UiObjective } from '#lib/state/schema.js';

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

	const goals = $derived(goalsOn(store.plan.fourStars, o.id));
	const chips = $derived(milestoneChips(o, goals));
	/** A 4★ target's copies take its own hue, the rest the card's, as in the results (`seriesOf`). */
	const colors = $derived.by(() => {
		const own = milestoneColors(index, chips.filter((c) => !c.fourStar).length);
		let next = 0;
		return chips.map(({ fourStar }) => {
			if (!fourStar) return own[next++];
			const n = chips.filter((c) => c.fourStar?.id === fourStar.id).length;
			return fourStarColors(fourStar.j, n)[fourStar.copy - 1];
		});
	});
	const label = (c: (typeof chips)[number]) =>
		typeof c.group === 'number' ? `${names?.[c.group]} ${c.label}` : c.label;
	/** The engine's id for the i-th milestone. Its 5★s' come first, in the chips' order. */
	const idOf = (i: number) => {
		const { fourStar, group } = chips[i];
		if (fourStar) return `${o.id}#${fourStar.id}#${fourStar.copy}`;
		return group === 'all' && goals.length ? `${o.id}#done` : `${o.id}#${i + 1}`;
	};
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
