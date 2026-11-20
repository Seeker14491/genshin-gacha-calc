<script lang="ts" generics="T extends string | number">
	import type { Snippet } from 'svelte';

	let {
		legend,
		value = $bindable(),
		options,
		legendHidden = false,
		size = 'md',
		icon
	}: {
		legend: string;
		value: T;
		options: { value: T; label: string; disabled?: boolean; title?: string }[];
		legendHidden?: boolean;
		size?: 'sm' | 'md';
		/** Shows each option as an icon, its label kept for screen readers and the tooltip. */
		icon?: Snippet<[T]>;
	} = $props();

	const name = $props.id();
</script>

<fieldset>
	<legend class={legendHidden ? 'sr-only' : 'mb-1 text-sm font-medium'}>{legend}</legend>
	<!-- Top-aligned: icons have no text baseline, so on the line's baseline the track would sit
	     above a descender's space, off center beside other controls. -->
	<div class="segments flex-wrap align-top">
		{#each options as o (o.value)}
			<label
				title={o.title ?? (icon ? o.label : undefined)}
				class="cursor-pointer segment has-focus-visible:outline-2 has-focus-visible:outline-accent-ink has-disabled:cursor-not-allowed has-disabled:opacity-40 {icon
					? 'p-1.5'
					: size === 'sm'
						? 'px-2 py-0.5 text-xs'
						: 'px-2.5 py-1 text-sm'}"
			>
				<input
					type="radio"
					class="sr-only"
					{name}
					value={o.value}
					bind:group={value}
					disabled={o.disabled}
				/>
				{#if icon}
					{@render icon(o.value)}
					<span class="sr-only">{o.label}</span>
				{:else}
					{o.label}
				{/if}
			</label>
		{/each}
	</div>
</fieldset>
