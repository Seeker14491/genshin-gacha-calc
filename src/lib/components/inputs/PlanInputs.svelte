<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import { store } from '#lib/state/plan.svelte.js';
	import { onTabKey } from '../tabKeys';
	import BudgetPanel from './BudgetPanel.svelte';
	import FourStarList from './FourStarList.svelte';
	import ObjectiveList from './ObjectiveList.svelte';
	import StartState from './StartState.svelte';

	// Match the 4xl breakpoint where the inputs have room for two columns.
	const tabbed = new MediaQuery('(width < 128rem)');
	const sections = [
		{ id: 'objectives', label: 'Objectives' },
		{ id: 'start', label: 'Starting state' },
		{ id: 'budget', label: 'Budget' }
	] as const;
	let active = $state<(typeof sections)[number]['id']>('objectives');

	// An error can block the results even when its input is on another tab.
	const errors = $derived(
		store.issues
			.filter((issue) => issue.severity === 'error')
			.map(({ path }) => {
				const group = path.split('.')[0];
				if (group === 'fourStars') return 'objectives';
				if (group === 'starglitter') return 'budget';
				if (group === 'pools') return store.plan.budget.starglitter.on ? 'budget' : 'objectives';
				return group;
			})
	);
</script>

<div
	class="flex min-w-0 flex-col gap-4 4xl:grid 4xl:grid-cols-2 4xl:grid-rows-[auto_1fr] 4xl:items-start 4xl:gap-6"
>
	{#if tabbed.current}
		<span id="input-errors" hidden>Contains errors</span>
		<div role="tablist" aria-label="Plan inputs" class="segments">
			{#each sections as { id, label } (id)}
				<button
					type="button"
					role="tab"
					id="input-tab-{id}"
					aria-controls="input-panel-{id}"
					aria-selected={active === id}
					aria-describedby={errors.includes(id) ? 'input-errors' : undefined}
					tabindex={active === id ? 0 : -1}
					class="min-h-10 flex-auto segment px-1 py-1.5 text-sm"
					onclick={() => (active = id)}
					onkeydown={onTabKey}
				>
					{label}
					{#if errors.includes(id)}
						<span aria-hidden="true" class="ml-1 font-bold text-danger"> ! </span>
					{/if}
				</button>
			{/each}
		</div>
	{/if}

	<!-- Keep each panel mounted so switching tabs or resizing preserves local form state. -->
	{#each sections as { id } (id)}
		<div
			id="input-panel-{id}"
			role={tabbed.current ? 'tabpanel' : undefined}
			aria-labelledby={tabbed.current ? `input-tab-${id}` : undefined}
			hidden={tabbed.current && active !== id}
			class={[
				'min-w-0',
				id === 'objectives' && 'space-y-6 4xl:col-start-1 4xl:row-span-2 4xl:row-start-1'
			]}
		>
			{#if id === 'objectives'}
				<ObjectiveList />
				<FourStarList />
			{:else if id === 'start'}
				<StartState />
			{:else}
				<BudgetPanel />
			{/if}
		</div>
	{/each}
</div>
