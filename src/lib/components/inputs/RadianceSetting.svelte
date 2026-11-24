<script lang="ts">
	// Advanced: the 50/50 win chance at Radiance counter 2 (PLAN.md §1.2). The only configurable part
	// of the Radiance model; its default reproduces the official 55% long-run rate.
	import {
		COUNTER2_WIN_RANGE,
		DEFAULT_COUNTER2_WIN,
		longRunFeaturedRate
	} from '#lib/engine/index.js';
	import { resolve } from '$app/paths';
	import { store } from '#lib/state/plan.svelte.js';
	import type { UiPlan } from '#lib/state/schema.js';
	import FieldIssues from './FieldIssues.svelte';

	const uid = $props.id();
	const custom = $derived(store.plan.settings.counter2Win);
	const w2 = $derived(custom ?? DEFAULT_COUNTER2_WIN);
	const [lo, hi] = COUNTER2_WIN_RANGE;
	const issues = $derived(store.issuesAt('model.radianceCounter2Win'));
	const inRange = $derived(w2 >= lo && w2 <= hi);
	const pct = (x: number) => `${(x * 100).toFixed(2)}%`;

	function set(e: Event & { currentTarget: HTMLInputElement }) {
		const v = e.currentTarget.valueAsNumber;
		if (Number.isFinite(v)) store.setCounter2(v / 100);
	}

	// The field shows the stored setting, in its 0.01% steps, except during an edit: rewriting it
	// there mangles the digits as they come ("9" became "9.00"). The edit ends on Enter or leaving
	// the field, which then shows what was stored, even when the steps left that unchanged (99.9999
	// on top of 100%). It belongs to the plan it began in, so a plan replaced meanwhile (a share
	// link, a restored backup) ends it too.
	let field: HTMLInputElement | undefined = $state();
	let editing: UiPlan | null = null;
	const shown = $derived((w2 * 100).toFixed(2));
	$effect(() => {
		// Read both first: skipped during an edit, the effect would stop tracking them.
		const [text, plan] = [shown, store.plan];
		if (field && editing !== plan) field.value = text;
	});
	function edit(e: Event & { currentTarget: HTMLInputElement }) {
		editing = store.plan;
		set(e);
	}
	function commit() {
		editing = null;
		if (field) field.value = shown;
	}
</script>

<div class="space-y-2">
	<label for="w2-{uid}" class="block text-sm font-medium">
		50/50 win chance at Radiance counter 2
	</label>
	<div class="flex items-center gap-3">
		<input
			type="range"
			class="w-full accent-accent-ink"
			min={lo * 100}
			max={hi * 100}
			step="0.01"
			value={shown}
			list="w2-marks-{uid}"
			aria-label="50/50 win chance at counter 2 (slider)"
			oninput={set}
		/>
		<div class="flex items-center gap-1">
			<input
				bind:this={field}
				id="w2-{uid}"
				type="number"
				class="w-24 field"
				min={lo * 100}
				max={hi * 100}
				step="0.01"
				aria-invalid={issues.length > 0 || undefined}
				oninput={edit}
				onkeydown={(e) => e.key === 'Enter' && commit()}
				onchange={commit}
				onblur={commit}
			/>
			<span class="text-sm text-muted">%</span>
		</div>
	</div>
	<datalist id="w2-marks-{uid}">
		<option value={(DEFAULT_COUNTER2_WIN * 100).toFixed(2)} label="Official 55%"></option>
		<option value="50" label="No boost"></option>
	</datalist>
	<FieldIssues {issues} />
	<p class="text-sm">
		{#if inRange}
			→ long-run featured rate <strong class="tabular-nums">{pct(longRunFeaturedRate(w2))}</strong>
		{/if}
		{#if custom !== null}
			· <button type="button" class="link" onclick={() => (store.plan.settings.counter2Win = null)}>
				Reset to default ({pct(DEFAULT_COUNTER2_WIN)})
			</button>
		{/if}
	</p>
	<div class="flex flex-wrap gap-2 text-xs">
		<button
			type="button"
			class="btn px-2 py-0.5 text-xs"
			onclick={() => (store.plan.settings.counter2Win = null)}
		>
			{pct(DEFAULT_COUNTER2_WIN)}: official 55% long run (default)
		</button>
		<button type="button" class="btn px-2 py-0.5 text-xs" onclick={() => store.setCounter2(0.5)}>
			50%: no counter-2 boost
		</button>
	</div>
	<p class="text-xs text-muted">
		HoYoverse publishes the 0.018% base rate, the 55% long-run rate and the guarantee at counter 3,
		but not this value. The default is the one that reproduces the official 55%. Everything else in
		the Radiance model is fixed.
		<a class="link" href="{resolve('/methodology')}#radiance">The model and the evidence</a>
	</p>
</div>
