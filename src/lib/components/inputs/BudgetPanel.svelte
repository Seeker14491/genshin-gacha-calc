<script lang="ts">
	// Budget (PLAN.md §1.6, §4.2): one card, or several added together, such as the pulls on hand and
	// a coming version's, each counted while switched on; and whether Starglitter from the plan's
	// pulls counts. With it on, the budget is in fates.
	import { tick } from 'svelte';
	import { store } from '#lib/state/plan.svelte.js';
	import { budgetPartName, MAX_BUDGET_PARTS } from '#lib/state/schema.js';
	import BudgetCard from './BudgetCard.svelte';
	import StarglitterControl from './StarglitterControl.svelte';

	const parts = $derived(store.plan.budget.parts);
	const view = $derived(store.budget);
	const sg = $derived(store.plan.budget.starglitter.on);
	const unit = $derived(sg ? 'fates' : 'pulls');
	const fmt = (n: number) => n.toLocaleString('en-US');
	/** The counted cards that give a number, and any pull their leftovers give together, as summed. */
	const terms = $derived([
		...parts.flatMap((p, i) => {
			const v = view.parts[i];
			return v.counted && v.pulls !== null ? [{ name: budgetPartName(p, i), pulls: v.pulls }] : [];
		}),
		...(view.combined ? [{ name: 'leftover currency combined', pulls: view.combined }] : [])
	]);
	/** In Starglitter mode, the counted currency's Starglitter left over joins the refunds. */
	const sgRefunds = $derived(
		sg &&
			parts.some(
				(p, i) => view.parts[i].counted && p.mode === 'currency' && p.currency.include.starglitter
			)
	);

	let list: HTMLUListElement | undefined = $state();
	/** The new card's name gets the focus, ready to tell it apart. */
	async function add() {
		store.addBudget();
		await tick();
		list?.querySelector<HTMLInputElement>(':scope > li:last-child [data-name]')?.focus();
	}
	let addButton: HTMLButtonElement | undefined = $state();
	/**
	 * The focus goes to the remove button that takes the removed one's place, or the one before it;
	 * with one card left, which has none, to "+ Budget".
	 */
	async function remove(i: number) {
		store.removeBudget(i);
		await tick();
		const buttons = list?.querySelectorAll<HTMLButtonElement>(':scope > li [data-remove]') ?? [];
		(buttons[Math.min(i, buttons.length - 1)] ?? addButton)?.focus();
	}
</script>

<section class="space-y-4 card" aria-labelledby="budget-title">
	{#if parts.length > 1}
		<h2 id="budget-title" class="text-base font-semibold">Budget</h2>
		<ul bind:this={list} class="space-y-3">
			{#each parts as p, i (p.id)}
				<!-- A card not counted has a dashed border. -->
				<li
					class={['rounded-md border border-line p-3', !view.parts[i].counted && 'border-dashed']}
				>
					<BudgetCard index={i} onremove={() => remove(i)} />
				</li>
			{/each}
		</ul>
		<div class="rounded-md bg-sunken px-3 py-2 text-sm" aria-live="polite">
			{#if view.pulls === null}
				<p>Total: —</p>
				{#if store.budgetOff}
					<p class="mt-1 text-xs text-muted">Turn on a budget to count it.</p>
				{/if}
			{:else}
				<p>Total: <strong class="tabular-nums">{fmt(view.pulls)}</strong> {unit}</p>
				<p class="mt-1 text-xs text-muted">
					{#each terms as t, k (k)}{k ? ' + ' : ''}<span class="tabular-nums">{fmt(t.pulls)}</span>
						({t.name}){/each}
				</p>
				{#if view.pooled}
					{@const d = view.pooled}
					<p class="mt-1 text-xs text-muted">
						Together: {fmt(d.gemsLeft)} Primogems left ({fmt(d.gemsShort)} short of the next pull) ·
						{#if sgRefunds}
							{d.starglitterLeft} Starglitter left, counted with the refunds
						{:else}
							{d.starglitterLeft} Starglitter left ({d.starglitterShort} short)
						{/if}
					</p>
				{/if}
			{/if}
		</div>
	{:else}
		<BudgetCard index={0} />
	{/if}
	<div class="flex flex-wrap items-center gap-2">
		<button
			bind:this={addButton}
			type="button"
			class="btn"
			disabled={!store.canAddBudget}
			title="Add another source of pulls, such as a coming version's, to count in the total"
			onclick={add}
		>
			+ Budget
		</button>
		{#if !store.canAddBudget}<span class="text-xs text-muted">
				Up to {MAX_BUDGET_PARTS} budgets.
			</span>{/if}
	</div>
	<div class="border-t border-line pt-3"><StarglitterControl /></div>
</section>
