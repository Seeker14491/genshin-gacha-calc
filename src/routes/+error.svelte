<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import SiteFooter from '#lib/components/SiteFooter.svelte';
</script>

<svelte:head>
	<title>{page.status === 404 ? 'Page not found' : 'Error'} · Genshin Gacha Calc</title>
</svelte:head>

<div class="mx-auto max-w-3xl px-4 pt-10 pb-10">
	<main id="main" class="space-y-3">
		<h1 class="text-2xl font-semibold tracking-tight">
			{page.status === 404 ? 'Page not found' : 'Something went wrong'}
		</h1>
		<p class="text-sm text-muted">
			{page.status === 404
				? 'There is no page at this address.'
				: (page.error?.message ?? 'The page could not be shown.')}
		</p>
		<p class="text-sm"><a class="link" href={resolve('/')}>Go to the planner</a></p>
	</main>
	<SiteFooter />
</div>
