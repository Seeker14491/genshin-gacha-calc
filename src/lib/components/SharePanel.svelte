<script lang="ts">
	import { store } from '#lib/state/plan.svelte.js';

	let link = $state<string | null>(null);
	let status = $state<'copied' | 'manual' | null>(null);
	let input: HTMLInputElement | undefined = $state();

	async function copy() {
		link = store.shareLink();
		try {
			await navigator.clipboard.writeText(link);
			status = 'copied';
		} catch {
			status = 'manual';
			requestAnimationFrame(() => input?.select());
		}
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<button type="button" class="btn" onclick={copy}>Copy share link</button>
	{#if link}
		<input
			bind:this={input}
			class="w-56 min-w-0 flex-1 field text-xs"
			readonly
			value={link}
			aria-label="Share link"
			onfocus={(e) => e.currentTarget.select()}
		/>
		<span class="text-xs text-muted" aria-live="polite"
			>{status === 'copied' ? 'Copied' : 'Select and copy the link'}</span
		>
	{/if}
</div>
