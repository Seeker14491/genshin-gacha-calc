<script lang="ts">
	// Notices about where the plan came from and whether it is kept: a share link that replaced the
	// saved plan, one that couldn't be read, and storage this browser refuses.
	import { store } from '#lib/state/plan.svelte.js';
</script>

{#if store.sharedOverSaved || store.shareInvalid || store.storageBlocked}
	<div class="mb-4 space-y-2">
		{#if store.sharedOverSaved}
			<div class="notice border-accent bg-accent-soft" role="status">
				<p class="flex-1">You opened a shared plan. Your own plan was set aside.</p>
				<div class="flex gap-3">
					<button type="button" class="link" onclick={() => store.restoreBackup()}>
						Restore my plan
					</button>
					<button type="button" class="link" onclick={() => store.keepShared()}>
						Keep the shared one
					</button>
				</div>
			</div>
		{/if}
		{#if store.shareInvalid}
			<div class="notice border-warn bg-warn-soft" role="status">
				<p class="flex-1">
					This share link couldn't be read; it may have been cut short when it was copied. The plan
					below is unchanged.
				</p>
				<button type="button" class="link" onclick={() => (store.shareInvalid = false)}>
					Dismiss
				</button>
			</div>
		{/if}
		{#if store.storageBlocked}
			<div class="notice border-warn bg-warn-soft" role="status">
				<p class="flex-1">
					This browser isn't keeping your plan (storage is blocked or full, as in some private
					windows). Copy a share link to keep it. The link leaves out the starting state of banners
					you have no objective on, so note that down separately.
				</p>
				<button type="button" class="link" onclick={() => (store.storageBlocked = false)}>
					Dismiss
				</button>
			</div>
		{/if}
	</div>
{/if}
