<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { Issue } from '#lib/engine/index.js';
	import FieldIssues from './FieldIssues.svelte';

	let {
		label,
		value = $bindable(),
		min,
		max,
		step = 1,
		issues = [],
		hint,
		stepper = true,
		labelHidden = false,
		inputClass = 'w-20',
		placeholder,
		after
	}: {
		label: string;
		value: number | null;
		min?: number;
		max?: number;
		step?: number;
		issues?: Issue[];
		hint?: string;
		stepper?: boolean;
		labelHidden?: boolean;
		inputClass?: string;
		placeholder?: string;
		/** Extra controls after the field, on its line. */
		after?: Snippet;
	} = $props();

	const uid = $props.id();
	const invalid = $derived(issues.some((i) => i.severity === 'error'));

	function bump(d: number) {
		const v = Math.round((value ?? 0) + d);
		value = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
	}
</script>

<div>
	<label for="n-{uid}" class={labelHidden ? 'sr-only' : 'block text-sm font-medium'}>{label}</label>
	<div class="flex items-center gap-1" class:mt-1={!labelHidden}>
		{#if stepper}
			<button
				type="button"
				class="btn-icon"
				aria-label="Decrease {label.toLowerCase()}"
				disabled={value !== null && min !== undefined && value <= min}
				onclick={() => bump(-step)}
			>
				−
			</button>
		{/if}
		<input
			id="n-{uid}"
			type="number"
			inputmode="numeric"
			class="field {inputClass}"
			bind:value
			{min}
			{max}
			{step}
			{placeholder}
			aria-invalid={invalid || undefined}
			aria-describedby={issues.length || hint ? `d-${uid}` : undefined}
		/>
		{#if stepper}
			<button
				type="button"
				class="btn-icon"
				aria-label="Increase {label.toLowerCase()}"
				disabled={value !== null && max !== undefined && value >= max}
				onclick={() => bump(step)}
			>
				+
			</button>
		{/if}
		{@render after?.()}
	</div>
	<div id="d-{uid}">
		{#if hint}<p class="mt-1 text-xs text-muted">{hint}</p>{/if}
		<FieldIssues {issues} />
	</div>
</div>
