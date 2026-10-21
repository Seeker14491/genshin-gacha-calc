<script lang="ts" generics="T extends string | number">
	let {
		legend,
		value = $bindable(),
		options,
		legendHidden = false,
		size = 'md'
	}: {
		legend: string;
		value: T;
		options: { value: T; label: string; disabled?: boolean; title?: string }[];
		legendHidden?: boolean;
		size?: 'sm' | 'md';
	} = $props();

	const name = $props.id();
</script>

<fieldset>
	<legend class={legendHidden ? 'sr-only' : 'mb-1 text-sm font-medium'}>{legend}</legend>
	<div class="inline-flex flex-wrap rounded-md border border-line bg-sunken p-0.5">
		{#each options as o (o.value)}
			<label
				title={o.title}
				class="cursor-pointer rounded-[5px] font-medium text-muted select-none has-checked:bg-surface has-checked:text-ink has-checked:shadow-xs has-focus-visible:outline-2 has-focus-visible:outline-accent-ink has-disabled:cursor-not-allowed has-disabled:opacity-40 {size ===
				'sm'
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
				{o.label}
			</label>
		{/each}
	</div>
</fieldset>
