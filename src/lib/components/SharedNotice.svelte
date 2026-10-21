<script lang="ts">
	import { store } from '#lib/state/plan.svelte.js';
</script>

{#if store.sharedOverSaved}
	<div
		class="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-accent bg-accent-soft px-4 py-2 text-sm"
		role="status"
	>
		<p class="flex-1">You opened a shared plan. Your own plan was set aside.</p>
		<div class="flex gap-3">
			<button type="button" class="link" onclick={() => store.restoreBackup()}
				>Restore my plan</button
			>
			<button type="button" class="link" onclick={() => store.keepShared()}
				>Keep the shared one</button
			>
		</div>
	</div>
{/if}
