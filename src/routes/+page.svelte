<script lang="ts">
	import { onMount } from 'svelte';
	import BudgetPanel from '#lib/components/inputs/BudgetPanel.svelte';
	import ObjectiveList from '#lib/components/inputs/ObjectiveList.svelte';
	import StartState from '#lib/components/inputs/StartState.svelte';
	import BudgetBar from '#lib/components/inputs/BudgetBar.svelte';
	import Results from '#lib/components/results/Results.svelte';
	import SharedNotice from '#lib/components/SharedNotice.svelte';
	import SharePanel from '#lib/components/SharePanel.svelte';
	import { store } from '#lib/state/plan.svelte.js';

	onMount(() => store.start());
</script>

<svelte:head>
	<title>Genshin Gacha Calc</title>
	<meta
		name="description"
		content="Exact odds of reaching each character and weapon milestone on Genshin Impact's event banners."
	/>
</svelte:head>

<div class="mx-auto max-w-7xl px-4 pt-6 pb-20 sm:pt-10 lg:pb-10">
	<header class="mb-6 flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">
				Genshin Gacha Calc <span class="text-accent" aria-hidden="true">★</span>
			</h1>
			<p class="mt-1 text-sm text-muted">
				Exact odds of reaching every milestone of your wish plan, on the Character and Weapon Event
				banners.
			</p>
		</div>
		{#if store.ready}<SharePanel />{/if}
	</header>

	{#if store.ready}
		<div class="mb-4"><SharedNotice /></div>
		<div class="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
			<div class="min-w-0 space-y-6">
				<StartState />
				<ObjectiveList />
				<BudgetPanel />
			</div>
			<div class="min-w-0">
				<Results />
			</div>
		</div>
		<BudgetBar />
	{:else}
		<p class="text-sm text-muted">Loading your plan…</p>
		<noscript><p class="mt-2 text-sm">This calculator needs JavaScript.</p></noscript>
	{/if}
</div>
