<script lang="ts">
	// Settings few plans ever change, kept out of the planner's flow (PLAN.md §4.2): a gear in the
	// header opens them in a dialog, as does the results' "Custom Radiance" chip. Changes apply at
	// once, like the rest of the plan, so the dialog only closes.
	import { store } from '#lib/state/plan.svelte.js';
	import RadianceSetting from './inputs/RadianceSetting.svelte';

	let dialog: HTMLDialogElement | undefined = $state();
	let gear: HTMLButtonElement | undefined = $state();
	/** What had focus when it opened, which the dialog gives it back to on closing. */
	let opener: Element | null = null;
	const custom = $derived(store.plan.settings.counter2Win !== null);

	$effect(() => {
		if (!dialog) return;
		if (store.settingsOpen && !dialog.open) {
			opener = document.activeElement;
			dialog.showModal();
		} else if (!store.settingsOpen && dialog.open) dialog.close();
	});

	// The "Custom Radiance" chip that opened it is gone once the setting is reset: focus goes to the
	// gear rather than the page.
	function onclose() {
		store.settingsOpen = false;
		if (!opener?.isConnected) gear?.focus();
		opener = null;
	}
</script>

<button
	bind:this={gear}
	type="button"
	class="relative btn p-2"
	aria-label={custom ? 'Advanced settings (custom Radiance)' : 'Advanced settings'}
	title="Advanced settings"
	onclick={() => (store.settingsOpen = true)}
>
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
		<path
			d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"
		/>
		<circle cx="12" cy="12" r="3" />
	</svg>
	{#if custom}
		<!-- A setting differs from the default. -->
		<span
			class="absolute -top-1 -right-1 size-2.5 rounded-full border-2 border-surface bg-accent-ink"
			aria-hidden="true"
		></span>
	{/if}
</button>

<dialog
	bind:this={dialog}
	{onclose}
	aria-labelledby="advanced-settings-title"
	class="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
>
	<div class="space-y-4 p-5">
		<div>
			<h2 id="advanced-settings-title" class="text-lg font-semibold">Advanced settings</h2>
			<p class="mt-1 text-sm text-muted">
				Rarely needed: the defaults follow the official rates. Changes apply at once and are kept
				with your plan and its share links.
			</p>
		</div>
		<section class="space-y-2 border-t border-line pt-4" aria-labelledby="advanced-radiance">
			<h3 id="advanced-radiance" class="text-sm font-semibold text-muted">Capturing Radiance</h3>
			<RadianceSetting />
		</section>
		<div class="flex justify-end border-t border-line pt-4">
			<button type="button" class="btn" onclick={() => (store.settingsOpen = false)}>Done</button>
		</div>
	</div>
</dialog>
