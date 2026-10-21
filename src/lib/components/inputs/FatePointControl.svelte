<script lang="ts">
	// "Give up the Fate Point toward A: Never · Now · If no 5★ by pity [k]" (PLAN.md §2.4, §4.2).
	import { type WeaponSlot, type WeaponStrategyResult } from '#lib/engine/index.js';
	import { choiceFor, describeOption, fatePointView, type RowKind } from '#lib/state/fatepoint.js';
	import { store } from '#lib/state/plan.svelte.js';
	import type { UiWeapon } from '#lib/state/schema.js';
	import ProbText from '../results/ProbText.svelte';

	let {
		o,
		info,
		names
	}: { o: UiWeapon; info: WeaponStrategyResult; names: Record<WeaponSlot, string> } = $props();

	const uid = $props.id();
	let kDraft = $state<number | null>(null);
	const view = $derived(fatePointView(info, o.fatePoint, kDraft));
	const otherSlot = $derived<WeaponSlot>(view.hold === 'primary' ? 'secondary' : 'primary');
	const precision = $derived(store.plan.settings.precision);
	const hasBudget = $derived(store.budget.pulls !== null);
	const inFates = $derived(store.engine?.result?.unit === 'fates');
	const title = $derived(
		view.fatePoint
			? `Give up the Fate Point toward ${names[view.hold]}`
			: `Chart ${names[view.hold]}, switch to ${names[otherSlot]}`
	);
	const rows = $derived(
		(['never', 'now', 'k'] as RowKind[]).filter((k) => k !== 'k' || view.index.k >= 0)
	);
	const selectedOption = $derived(info.options[info.selected]);
	const recommendedOption = $derived(info.options[info.recommended]);

	function pick(kind: RowKind, k?: number) {
		o.fatePoint = choiceFor(view, kind, k);
	}
	function setK(e: Event & { currentTarget: HTMLInputElement }) {
		const v = e.currentTarget.valueAsNumber;
		if (!Number.isFinite(v)) return;
		kDraft = Math.min(view.kMax, Math.max(view.kMin, Math.round(v)));
		pick('k', kDraft);
	}
	function useRecommendation() {
		o.fatePoint = null;
		kDraft = null;
	}
</script>

<fieldset class="space-y-2 rounded-lg border border-line bg-sunken p-3">
	<legend class="sr-only">{title}</legend>
	<p class="text-sm font-semibold" aria-hidden="true">{title}</p>
	<div class="space-y-1">
		{#each rows as kind (kind)}
			<label
				class="flex cursor-pointer flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-1.5 text-sm has-checked:bg-surface has-checked:shadow-xs"
			>
				<input
					type="radio"
					name="fp-{uid}"
					class="accent-accent-ink"
					checked={view.selected === kind}
					onchange={() => pick(kind)}
				/>
				<span class="font-medium">
					{#if kind === 'never'}Never{:else if kind === 'now'}Now{:else}If no 5★ by pity{/if}
				</span>
				{#if kind === 'k'}
					<input
						type="number"
						class="w-16 field py-0.5"
						min={view.kMin}
						max={view.kMax}
						value={view.kValue}
						aria-label="Switch pity"
						onchange={setK}
					/>
				{/if}
				{#if view.recommended === kind}
					<span class="rounded bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-ink"
						>Recommended for your budget</span
					>
				{/if}
				{#if hasBudget && view.prob[kind]}
					<span class="ml-auto text-muted"
						><ProbText prob={view.prob[kind]!} {precision} badges={false} /></span
					>
				{/if}
			</label>
		{/each}
	</div>
	<p class="text-xs text-muted">
		{describeOption(selectedOption, info, names)}{hasBudget && selectedOption.atBudget
			? ' at your budget.'
			: '.'}
		Afterwards, the plan follows the fewest-expected-5★ policy.
	</p>
	{#if view.explicit}
		<p class="text-xs">
			{#if info.selected !== info.recommended}
				Recommended for your budget: {describeOption(
					recommendedOption,
					info,
					names
				)}{#if hasBudget && recommendedOption.atBudget}
					(<ProbText prob={recommendedOption.atBudget} {precision} badges={false} />){/if}.
			{/if}
			<button type="button" class="link" onclick={useRecommendation}>Use recommendation</button>
		</p>
	{:else if view.recommended === null}
		<p class="text-xs">
			Recommended for your budget: {describeOption(recommendedOption, info, names)}.
		</p>
	{/if}
	{#if info.keepWhileRemaining !== null}
		<p class="text-xs text-muted">
			Rule of thumb: {view.fatePoint ? 'keep the Fate Point' : `keep ${names[view.hold]} charted`}
			while at least ~{info.keepWhileRemaining} pulls remain.
		</p>
	{/if}
	{#if !hasBudget}
		<p class="text-xs text-muted">Enter a budget to compare the options.</p>
	{:else if inFates && info.comparedAt !== null}
		<p class="text-xs text-muted">
			With Starglitter counted, the options are compared without it, at about
			<span class="tabular-nums">{info.comparedAt.toLocaleString('en-US')}</span> pulls: your budget plus
			its average refunds.
		</p>
	{/if}
</fieldset>
