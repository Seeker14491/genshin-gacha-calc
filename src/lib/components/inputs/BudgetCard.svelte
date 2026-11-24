<script lang="ts">
	// One budget card (PLAN.md §1.6, §4.2): total pulls, or computed from currency with per-source
	// toggles. Alone it is the budget, under the panel's heading. With two or more, each has a name
	// and a switch that counts it in the total, and can be removed.
	import { CURRENCY_SOURCES, type CurrencySource } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { budgetPartName, MAX_BUDGET_AMOUNT, MAX_NAME_LENGTH } from '#lib/state/schema.js';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';

	let {
		index,
		onremove
	}: {
		index: number;
		/** Removes the card, and puts the focus somewhere that stays (BudgetPanel). */
		onremove?: () => void;
	} = $props();

	const uid = $props.id();
	const p = $derived(store.plan.budget.parts[index]);
	const view = $derived(store.budget.parts[index]);
	const multi = $derived(store.plan.budget.parts.length > 1);
	const title = $derived(budgetPartName(p, index));
	const path = $derived(`budget.parts.${index}`);
	const LABEL: Record<CurrencySource, string> = {
		fates: 'Intertwined Fates',
		primogems: 'Primogems',
		crystals: 'Genesis Crystals',
		starglitter: 'Masterless Starglitter'
	};
	const sg = $derived(store.plan.budget.starglitter.on);
	const unit = $derived(sg ? 'fates' : 'pulls');
	const tabs = $derived([
		{ mode: 'pulls', label: sg ? 'Total fates' : 'Total pulls' },
		{ mode: 'currency', label: 'From currency' }
	] as const);
	/** What this card would hold for the count on the charts to be the budget. */
	const fromCharts = $derived(store.exploreFor(index));
	const fmt = (n: number) => n.toLocaleString('en-US');

	let tablistEl: HTMLDivElement | undefined = $state();
	/** Arrow keys, Home and End move between the tabs (the ARIA tabs pattern). */
	function onTabKey(e: KeyboardEvent) {
		const i = tabs.findIndex((t) => t.mode === p.mode);
		const next =
			e.key === 'ArrowRight'
				? (i + 1) % tabs.length
				: e.key === 'ArrowLeft'
					? (i + tabs.length - 1) % tabs.length
					: e.key === 'Home'
						? 0
						: e.key === 'End'
							? tabs.length - 1
							: null;
		if (next === null) return;
		e.preventDefault();
		p.mode = tabs[next].mode;
		tablistEl?.querySelectorAll<HTMLElement>('[role="tab"]')[next]?.focus();
	}

	let grid: HTMLDivElement | undefined = $state();
	// Empty fields count as 0. Focus goes to the first one, ready for new amounts.
	function clearAmounts() {
		for (const s of CURRENCY_SOURCES) p.currency.amounts[s] = null;
		grid?.querySelector('input')?.focus();
	}
</script>

{#snippet tablist()}
	<div
		bind:this={tablistEl}
		role="tablist"
		aria-label={multi ? `How ${title} is entered` : 'Budget input'}
		class="segments"
	>
		{#each tabs as t (t.mode)}
			<button
				type="button"
				role="tab"
				id="budget-tab-{uid}-{t.mode}"
				aria-selected={p.mode === t.mode}
				aria-controls="budget-panel-{uid}"
				tabindex={p.mode === t.mode ? 0 : -1}
				class="segment px-2.5 py-1 text-sm"
				onclick={() => (p.mode = t.mode)}
				onkeydown={onTabKey}
			>
				{t.label}
			</button>
		{/each}
	</div>
{/snippet}

<div class="space-y-3" role={multi ? 'group' : undefined} aria-label={multi ? title : undefined}>
	{#if multi}
		<div class="flex items-center gap-2">
			<Toggle label="Count {title}" labelHidden bind:checked={p.on} />
			<input
				class="min-w-0 flex-1 field"
				aria-label="Name of budget {index + 1}"
				data-name
				bind:value={p.label}
				maxlength={MAX_NAME_LENGTH}
				placeholder={budgetPartName({ ...p, label: '' }, index)}
				autocomplete="off"
			/>
			<button
				type="button"
				class="btn-icon hover:text-danger"
				aria-label="Remove {title}"
				data-remove
				onclick={() => (onremove ? onremove() : store.removeBudget(index))}
			>
				✕
			</button>
		</div>
		<div>{@render tablist()}</div>
	{:else}
		<div class="flex flex-wrap items-center justify-between gap-2">
			<h2 id="budget-title" class="text-base font-semibold">Budget</h2>
			{@render tablist()}
		</div>
	{/if}

	<div
		id="budget-panel-{uid}"
		role="tabpanel"
		aria-labelledby="budget-tab-{uid}-{p.mode}"
		class="space-y-3"
	>
		{#if p.mode === 'pulls'}
			<NumberField
				label={sg ? 'Total fates' : 'Total pulls'}
				bind:value={p.pulls}
				min={0}
				max={MAX_BUDGET_AMOUNT}
				inputClass="w-24"
				issues={store.issuesAt(`${path}.pulls`)}
			>
				{#snippet after()}
					{#if fromCharts !== null && store.at !== null}
						<button
							type="button"
							class="ml-1 btn px-2 py-1 text-xs"
							title={fromCharts === store.at
								? `Make the ${unit} shown on the charts your budget`
								: `Set ${title} to ${fmt(fromCharts)}, for ${fmt(store.at)} ${unit} in all`}
							onclick={() => store.exploreAsBudget(index)}
						>
							Use {fmt(store.at)} from the charts
						</button>
					{/if}
				{/snippet}
			</NumberField>
		{:else}
			<div class="grid gap-3 sm:grid-cols-2" bind:this={grid}>
				{#each CURRENCY_SOURCES as s (s)}
					<div class="space-y-1">
						<NumberField
							label={LABEL[s]}
							bind:value={p.currency.amounts[s]}
							min={0}
							max={MAX_BUDGET_AMOUNT}
							stepper={false}
							inputClass="w-full"
							placeholder="0"
							issues={store.issuesAt(`${path}.currency.amounts.${s}`)}
						/>
						<label class="flex items-center gap-1.5 text-xs text-muted">
							<input
								type="checkbox"
								class="accent-accent-ink"
								bind:checked={p.currency.include[s]}
							/>
							Include
						</label>
					</div>
				{/each}
			</div>
			<button
				type="button"
				class="btn px-2 py-1 text-xs"
				disabled={CURRENCY_SOURCES.every((s) => p.currency.amounts[s] === null)}
				onclick={clearAmounts}
			>
				Clear all amounts
			</button>
			{#if view.breakdown}
				{@const d = view.breakdown}
				<div class="rounded-md bg-sunken px-3 py-2 text-sm" aria-live="polite">
					<p>
						<strong class="tabular-nums">{fmt(d.pulls)}</strong>
						{unit} =
						<span class="tabular-nums">{fmt(d.fromFates)}</span> Fates +
						<span class="tabular-nums">{fmt(d.fromGems)}</span> from Primogems{p.currency.include
							.crystals
							? ' and Genesis Crystals'
							: ''} + <span class="tabular-nums">{fmt(d.fromStarglitter)}</span> from Starglitter
					</p>
					<p class="mt-1 text-xs text-muted">
						{fmt(d.gemsLeft)} Primogems left ({fmt(d.gemsShort)} short of the next pull) ·
						<!-- With two counted currency cards, what joins the refunds is their leftovers together,
						     shown with the total. -->
						{#if sg && p.currency.include.starglitter && view.counted && !store.budget.pooled}
							{d.starglitterLeft} Starglitter left, counted with the refunds
						{:else}
							{d.starglitterLeft} Starglitter left ({d.starglitterShort} short)
						{/if}
					</p>
				</div>
			{/if}
		{/if}
	</div>
</div>
