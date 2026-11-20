<script lang="ts">
	// Light, dark, or the system's scheme (lib/state/theme.ts).
	import { onMount } from 'svelte';
	import Segmented from './inputs/Segmented.svelte';
	import { applyTheme, currentTheme, type Theme } from '#lib/state/theme.js';

	const OPTIONS: { value: Theme; label: string; title: string }[] = [
		{ value: 'light', label: 'Light', title: 'Light theme' },
		{ value: 'dark', label: 'Dark', title: 'Dark theme' },
		{ value: 'system', label: 'System', title: 'Follow the system’s theme' }
	];

	// The prerendered page shows "System"; the stored choice is read once it runs in the browser.
	let theme = $state<Theme>('system');
	onMount(() => (theme = currentTheme()));
</script>

<Segmented
	legend="Theme"
	legendHidden
	options={OPTIONS}
	bind:value={
		() => theme,
		(t) => {
			theme = t;
			applyTheme(t);
		}
	}
>
	{#snippet icon(t: Theme)}
		<svg
			class="size-4"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			stroke-width="2"
			stroke-linecap="round"
			stroke-linejoin="round"
			aria-hidden="true"
		>
			{#if t === 'light'}
				<circle cx="12" cy="12" r="4" />
				<path
					d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"
				/>
			{:else if t === 'dark'}
				<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
			{:else}
				<rect x="3" y="4" width="18" height="12" rx="2" />
				<path d="M8 20h8M12 16v4" />
			{/if}
		</svg>
	{/snippet}
</Segmented>
