<script lang="ts">
	let {
		label,
		checked = $bindable(),
		disabled = false,
		labelHidden = false,
		title
	}: {
		label: string;
		checked: boolean;
		disabled?: boolean;
		labelHidden?: boolean;
		title?: string;
	} = $props();
</script>

<label
	{title}
	class="inline-flex cursor-pointer items-center gap-2 text-sm select-none has-disabled:cursor-not-allowed has-disabled:opacity-50"
>
	<input type="checkbox" role="switch" class="peer sr-only" bind:checked {disabled} />
	<span
		aria-hidden="true"
		class="relative h-5 w-9 shrink-0 rounded-full bg-line transition-colors peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent-ink after:absolute after:top-0.5 after:left-0.5 after:size-4 after:rounded-full after:bg-surface after:shadow-sm after:transition-transform peer-checked:after:translate-x-4"
	></span>
	{#if labelHidden}<span class="sr-only">{label}</span>{:else}{label}{/if}
</label>
