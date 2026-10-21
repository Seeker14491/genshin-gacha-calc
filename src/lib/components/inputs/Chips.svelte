<script lang="ts">
	import { milestoneColors } from '../charts/palette';
	import { milestoneChips, type UiObjective } from '#lib/state/schema.js';

	let {
		o,
		index,
		names
	}: { o: UiObjective; index: number; names?: Record<'primary' | 'secondary', string> } = $props();

	const chips = $derived(milestoneChips(o));
	const colors = $derived(milestoneColors(index, chips.length));
	const label = (c: (typeof chips)[number]) =>
		c.group === 'primary' || c.group === 'secondary' ? `${names?.[c.group]} ${c.label}` : c.label;
</script>

{#if chips.length}
	<ul class="flex flex-wrap gap-1" aria-label="Milestones">
		{#each chips as c, i (i)}
			<li
				class="series inline-flex items-center gap-1.5 rounded-full border border-line bg-sunken px-2 py-0.5 text-xs font-medium"
				style:--sl={colors[i].light}
				style:--sd={colors[i].dark}
				title={label(c)}
			>
				<span class="size-2 shrink-0 rounded-full bg-(--s)" aria-hidden="true"></span>
				<span class="inline-block max-w-40 truncate">{label(c)}</span>
			</li>
		{/each}
	</ul>
{/if}
