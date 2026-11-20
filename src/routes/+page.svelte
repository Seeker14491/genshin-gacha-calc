<script lang="ts">
	import { onMount } from 'svelte';
	import { resolve } from '$app/paths';
	import AdvancedSettings from '#lib/components/AdvancedSettings.svelte';
	import BudgetPanel from '#lib/components/inputs/BudgetPanel.svelte';
	import FourStarList from '#lib/components/inputs/FourStarList.svelte';
	import ObjectiveList from '#lib/components/inputs/ObjectiveList.svelte';
	import StartState from '#lib/components/inputs/StartState.svelte';
	import BudgetBar from '#lib/components/inputs/BudgetBar.svelte';
	import Results from '#lib/components/results/Results.svelte';
	import PlanNotices from '#lib/components/PlanNotices.svelte';
	import SharePanel from '#lib/components/SharePanel.svelte';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
	import ThemeSwitch from '#lib/components/ThemeSwitch.svelte';
	import { store } from '#lib/state/plan.svelte.js';

	onMount(() => store.start());
</script>

<svelte:head>
	<title>Genshin Gacha Calc</title>
	<meta
		name="description"
		content="Exact odds of reaching each character and weapon milestone on Genshin Impact's event banners and Chronicled Wish."
	/>
</svelte:head>

<!-- Wide screens: the page widens and the results split in two (Results.svelte); ultrawide: the
     inputs split too (starting state and budget, then the objectives), so everything fits. -->
<div class="mx-auto max-w-7xl px-4 pt-6 pb-20 sm:pt-10 lg:pb-10 3xl:max-w-[220rem] 3xl:px-6">
	{#if store.ready}
		<!-- The results column exists only once the plan has loaded. -->
		<a
			href="#results"
			class="sr-only rounded-md bg-surface px-3 py-2 text-sm font-medium shadow-lg focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50"
			>Skip to the results</a
		>
	{/if}
	<header class="mb-6 flex flex-wrap items-end justify-between gap-4">
		<div>
			<h1 class="text-2xl font-semibold tracking-tight">
				Genshin Gacha Calc <span class="text-accent" aria-hidden="true">★</span>
			</h1>
			<p class="mt-1 text-sm text-muted">
				Exact odds of reaching every milestone of your wish plan, on the Character and Weapon Event
				banners and the Chronicled Wish. <a class="link" href={resolve('/methodology')}
					>How it works</a
				>
			</p>
		</div>
		<div class="flex flex-wrap items-center justify-end gap-2">
			{#if store.ready}<SharePanel />{/if}
			<ThemeSwitch />
			{#if store.ready}<AdvancedSettings />{/if}
		</div>
	</header>

	<main id="main">
		{#if store.ready}
			<PlanNotices />
			<div
				class="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] 4xl:grid-cols-[minmax(0,53.5rem)_minmax(0,1fr)]"
			>
				<div
					class="flex min-w-0 flex-col gap-6 4xl:grid 4xl:grid-cols-2 4xl:grid-rows-[auto_1fr] 4xl:items-start"
				>
					<StartState />
					<div class="min-w-0 space-y-6 4xl:col-start-2 4xl:row-span-2 4xl:row-start-1">
						<ObjectiveList />
						<FourStarList />
					</div>
					<BudgetPanel />
				</div>
				<div id="results" class="@container min-w-0 scroll-mt-4" tabindex="-1">
					<Results />
				</div>
			</div>
			<BudgetBar />
		{:else}
			<p class="text-sm text-muted">Loading your plan…</p>
			<noscript><p class="mt-2 text-sm">This calculator needs JavaScript.</p></noscript>
		{/if}
	</main>

	<SiteFooter />
</div>
