<script lang="ts">
	import { objectiveHue } from '../colors';
	import { milestoneChips, type UiObjective } from '#lib/state/schema.js';

	let {
		o,
		index,
		names
	}: { o: UiObjective; index: number; names?: Record<'primary' | 'secondary', string> } = $props();

	const chips = $derived(milestoneChips(o));
	const label = (c: (typeof chips)[number]) =>
		c.group === 'primary' || c.group === 'secondary' ? `${names?.[c.group]} ${c.label}` : c.label;
</script>

{#if chips.length}
	<ul class="flex flex-wrap gap-1" style:--hue={objectiveHue(index)} aria-label="Milestones">
		{#each chips as c, i (i)}
			<li
				class="rounded-full bg-[oklch(0.94_0.04_var(--hue))] px-2 py-0.5 text-xs font-medium text-[oklch(0.42_0.12_var(--hue))] dark:bg-[oklch(0.32_0.06_var(--hue))] dark:text-[oklch(0.88_0.08_var(--hue))]"
				title={label(c)}
			>
				<span class="inline-block max-w-40 truncate align-bottom">{label(c)}</span>
			</li>
		{/each}
	</ul>
{/if}
