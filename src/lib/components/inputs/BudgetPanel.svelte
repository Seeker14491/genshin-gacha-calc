<script lang="ts">
	// Budget (PLAN.md §1.6, §4.2): total pulls, or computed from currency with per-source toggles,
	// and whether Starglitter from the plan's pulls counts. With it on, the budget is in fates.
	import { CURRENCY_SOURCES, type CurrencySource } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import NumberField from './NumberField.svelte';
	import StarglitterControl from './StarglitterControl.svelte';

	const b = $derived(store.plan.budget);
	const view = $derived(store.budget);
	const LABEL: Record<CurrencySource, string> = {
		fates: 'Intertwined Fates',
		primogems: 'Primogems',
		crystals: 'Genesis Crystals',
		starglitter: 'Masterless Starglitter'
	};
	const sg = $derived(b.starglitter.on);
	const unit = $derived(sg ? 'fates' : 'pulls');
	const tabs = $derived([
		{ mode: 'pulls', label: sg ? 'Total fates' : 'Total pulls' },
		{ mode: 'currency', label: 'From currency' }
	] as const);
	const fmt = (n: number) => n.toLocaleString('en-US');

	let grid: HTMLDivElement | undefined = $state();
	// Empty fields count as 0. Focus goes to the first one, ready for new amounts.
	function clearAmounts() {
		for (const s of CURRENCY_SOURCES) b.currency.amounts[s] = null;
		grid?.querySelector('input')?.focus();
	}
</script>

<section class="space-y-4 card" aria-labelledby="budget-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="budget-title" class="text-base font-semibold">Budget</h2>
		<div
			role="tablist"
			aria-label="Budget input"
			class="inline-flex rounded-md border border-line bg-sunken p-0.5"
		>
			{#each tabs as t (t.mode)}
				<button
					type="button"
					role="tab"
					aria-selected={b.mode === t.mode}
					aria-controls="budget-panel"
					class="rounded-[5px] px-2.5 py-1 text-sm font-medium {b.mode === t.mode
						? 'bg-surface text-ink shadow-xs'
						: 'text-muted'}"
					onclick={() => (b.mode = t.mode)}>{t.label}</button
				>
			{/each}
		</div>
	</div>

	<div id="budget-panel" role="tabpanel" class="space-y-3">
		{#if b.mode === 'pulls'}
			<NumberField
				label={sg ? 'Total fates' : 'Total pulls'}
				bind:value={b.pulls}
				min={0}
				inputClass="w-24"
				hint={sg
					? 'Intertwined Fates you have or will have; Starglitter from their pulls buys more'
					: 'Intertwined Fates you have or will have, for the whole plan'}
				issues={store.issuesAt('budget')}
			>
				{#snippet after()}
					{#if store.exploring && store.at !== null}
						<button
							type="button"
							class="ml-1 btn px-2 py-1 text-xs"
							title="Make the {unit} shown on the charts your budget"
							onclick={() => store.exploreAsBudget()}>Use {fmt(store.at)} from the charts</button
						>
					{/if}
				{/snippet}
			</NumberField>
		{:else}
			<div class="grid gap-3 sm:grid-cols-2" bind:this={grid}>
				{#each CURRENCY_SOURCES as s (s)}
					<div class="space-y-1">
						<NumberField
							label={LABEL[s]}
							bind:value={b.currency.amounts[s]}
							min={0}
							stepper={false}
							inputClass="w-full"
							placeholder="0"
							issues={store.issuesAt(`budget.currency.amounts.${s}`)}
						/>
						<label class="flex items-center gap-1.5 text-xs text-muted">
							<input
								type="checkbox"
								class="accent-accent-ink"
								bind:checked={b.currency.include[s]}
							/>
							Include
						</label>
					</div>
				{/each}
			</div>
			<button
				type="button"
				class="btn px-2 py-1 text-xs"
				disabled={CURRENCY_SOURCES.every((s) => b.currency.amounts[s] === null)}
				onclick={clearAmounts}>Clear all amounts</button
			>
			{#if view.breakdown}
				{@const d = view.breakdown}
				<div class="rounded-md bg-sunken px-3 py-2 text-sm" aria-live="polite">
					<p>
						<strong class="tabular-nums">{fmt(d.pulls)}</strong>
						{unit} =
						<span class="tabular-nums">{fmt(d.fromFates)}</span> Fates +
						<span class="tabular-nums">{fmt(d.fromGems)}</span> from Primogems{b.currency.include
							.crystals
							? ' and Genesis Crystals'
							: ''} + <span class="tabular-nums">{fmt(d.fromStarglitter)}</span> from Starglitter
					</p>
					<p class="mt-1 text-xs text-muted">
						{fmt(d.gemsLeft)} Primogems left ({fmt(d.gemsShort)} short of the next pull) ·
						{#if sg && b.currency.include.starglitter}
							{d.starglitterLeft} Starglitter left, counted with the refunds
						{:else}
							{d.starglitterLeft} Starglitter left ({d.starglitterShort} short)
						{/if}
					</p>
				</div>
			{/if}
		{/if}
	</div>
	<div class="border-t border-line pt-3"><StarglitterControl /></div>
</section>
