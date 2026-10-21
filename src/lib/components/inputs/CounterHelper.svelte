<script lang="ts">
	// "Find my counter" (PLAN.md §1.2): enter Character Event 5★ results since 5.0 and replay them.
	import { replayHistory, type FiveStarResult } from '#lib/engine/index.js';
	import { MAX_HISTORY } from '#lib/state/schema.js';
	import { store } from '#lib/state/plan.svelte.js';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let seq = $state<FiveStarResult[]>([]);
	const replay = $derived(replayHistory(seq));

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			seq = [...store.plan.history];
			dialog.showModal();
		} else if (!open && dialog.open) dialog.close();
	});

	const LABEL: Record<FiveStarResult, string> = {
		won: 'Won 50/50',
		lost: 'Lost 50/50',
		guaranteed: 'Guaranteed',
		radiance: 'Capturing Radiance'
	};
	const KINDS: FiveStarResult[] = ['won', 'lost', 'guaranteed', 'radiance'];

	function apply() {
		store.applyHistory([...seq], replay.counter, replay.guaranteed);
		open = false;
	}
</script>

<dialog
	bind:this={dialog}
	onclose={() => (open = false)}
	aria-labelledby="counter-helper-title"
	class="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
>
	<div class="space-y-4 p-5">
		<div>
			<h2 id="counter-helper-title" class="text-lg font-semibold">Find my Radiance counter</h2>
			<p class="mt-1 text-sm text-muted">
				Enter every Character Event Wish 5★ since version 5.0 (2024-08-28), oldest first. Both
				character event wishes share the counter, which started at 1.
			</p>
		</div>

		<div class="flex flex-wrap gap-2">
			{#each KINDS as k (k)}
				<button
					type="button"
					class="btn"
					class:border-accent={k === 'guaranteed' && replay.guaranteed}
					disabled={seq.length >= MAX_HISTORY}
					onclick={() => seq.push(k)}>+ {LABEL[k]}</button
				>
			{/each}
		</div>
		{#if replay.guaranteed}
			<p class="text-xs text-muted">After a lost 50/50 the next 5★ is guaranteed featured.</p>
		{/if}

		<ol class="max-h-64 space-y-1 overflow-y-auto text-sm" aria-label="Your 5★ results">
			{#each replay.steps as s, i (i)}
				<li class="rounded-md px-2 py-1 {s.warning ? 'bg-warn-soft' : 'bg-sunken'}">
					<div class="flex items-baseline justify-between gap-2">
						<span><span class="text-muted tabular-nums">{i + 1}.</span> {LABEL[s.result]}</span>
						<span class="text-xs text-muted tabular-nums"
							>→ counter {s.counter}{s.guaranteed ? ', guaranteed' : ''}</span
						>
					</div>
					{#if s.warning}<p class="mt-0.5 text-xs text-warn">{s.warning}</p>{/if}
				</li>
			{:else}
				<li class="text-muted">No 5★s yet: your counter is 1.</li>
			{/each}
		</ol>

		<div class="flex flex-wrap gap-2 text-sm">
			<button type="button" class="link" disabled={!seq.length} onclick={() => seq.pop()}
				>Undo last</button
			>
			<button type="button" class="link" disabled={!seq.length} onclick={() => (seq = [])}
				>Clear</button
			>
		</div>

		<div
			class="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"
			aria-live="polite"
		>
			<p class="text-sm">
				Counter <strong class="tabular-nums">{replay.counter}</strong>{replay.guaranteed
					? ', next 5★ guaranteed featured'
					: ''}
				{#if replay.warnings}<span class="text-warn"
						>· {replay.warnings} impossible {replay.warnings === 1 ? 'step' : 'steps'}</span
					>{/if}
			</p>
			<div class="flex gap-2">
				<button type="button" class="btn" onclick={() => (open = false)}>Cancel</button>
				<button type="button" class="btn border-accent bg-accent-soft" onclick={apply}
					>Use counter {replay.counter}</button
				>
			</div>
		</div>
	</div>
</dialog>
