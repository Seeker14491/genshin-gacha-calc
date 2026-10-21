<script lang="ts">
	// The ordered objectives (PLAN.md §4.2): reorder by drag handle (pointer events, so touch works
	// too) or with the ↑/↓ buttons.
	import { flip } from 'svelte/animate';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		characterName,
		firstWeaponIndex,
		MAX_OBJECTIVES,
		sameBannerHints,
		weaponNames
	} from '#lib/state/schema.js';
	import { objectiveColor } from '../charts/palette';
	import CharacterCard from './CharacterCard.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import WeaponCard from './WeaponCard.svelte';

	let list: HTMLOListElement | undefined = $state();
	const reduceMotion =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	let dragId = $state<string | null>(null);

	const objectives = $derived(store.plan.objectives);
	const live = $derived(firstWeaponIndex(store.plan));
	const hints = $derived(sameBannerHints(store.plan));

	function title(i: number): string {
		const o = objectives[i];
		if (o.kind === 'character') return characterName(o, i);
		const n = weaponNames(o, i);
		return o.secondary ? `${n.primary} + ${n.secondary}` : n.primary;
	}

	function onDown(e: PointerEvent, id: string) {
		if (e.button !== 0) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		dragId = id;
	}
	function onMove(e: PointerEvent) {
		if (!dragId || !list) return;
		const from = objectives.findIndex((o) => o.id === dragId);
		const items = [...list.querySelectorAll<HTMLElement>(':scope > li')];
		let to = from;
		items.forEach((el, j) => {
			const r = el.getBoundingClientRect();
			const mid = r.top + r.height / 2;
			if (j < from && e.clientY < mid && to === from) to = j;
			if (j > from && e.clientY > mid) to = j;
		});
		store.move(from, to);
	}
	function onUp() {
		dragId = null;
	}
	function moveBy(i: number, d: number) {
		store.move(i, i + d);
		// Moving the card's DOM node drops focus: put it back on the same button, or on the other
		// one when the card reached the end of the list.
		const dirs = d < 0 ? ['up', 'down'] : ['down', 'up'];
		requestAnimationFrame(() => {
			const card = list?.querySelectorAll<HTMLElement>(':scope > li')[i + d];
			for (const dir of dirs) {
				const b = card?.querySelector<HTMLButtonElement>(`[data-dir="${dir}"]`);
				if (b && !b.disabled) return b.focus();
			}
		});
	}
</script>

<section class="space-y-3" aria-labelledby="objectives-title">
	<div class="flex items-baseline justify-between">
		<h2 id="objectives-title" class="text-base font-semibold">Objectives</h2>
		<span class="text-xs text-muted">In wishing order, one shared budget</span>
	</div>

	<ol bind:this={list} class="space-y-3">
		{#each objectives as o, i (o.id)}
			<li
				animate:flip={{ duration: reduceMotion ? 0 : 150 }}
				class="series card border-l-4 border-l-(--s) p-0 {dragId === o.id
					? 'shadow-lg ring-2 ring-accent'
					: ''}"
				style:--sl={objectiveColor(i).light}
				style:--sd={objectiveColor(i).dark}
				data-objective={o.id}
			>
				<div class="flex items-center gap-1 border-b border-line px-2 py-1.5">
					<button
						type="button"
						class="btn-icon cursor-grab touch-none active:cursor-grabbing"
						aria-label="Drag to reorder {title(i)}"
						onpointerdown={(e) => onDown(e, o.id)}
						onpointermove={onMove}
						onpointerup={onUp}
						onpointercancel={onUp}
					>
						<svg viewBox="0 0 16 16" class="size-4" fill="currentColor" aria-hidden="true"
							><circle cx="5.5" cy="4" r="1.3" /><circle cx="10.5" cy="4" r="1.3" /><circle
								cx="5.5"
								cy="8"
								r="1.3"
							/><circle cx="10.5" cy="8" r="1.3" /><circle cx="5.5" cy="12" r="1.3" /><circle
								cx="10.5"
								cy="12"
								r="1.3"
							/></svg
						>
					</button>
					<span class="text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
					<span class="min-w-0 flex-1 truncate text-sm font-medium">
						<span class="sr-only">{`Objective ${i + 1}: `}</span>{title(i)}
						<span class="ml-1 text-xs font-normal text-muted"
							>{o.kind === 'character' ? 'Character Event' : 'Weapon Event'}</span
						>
					</span>
					<button
						type="button"
						class="btn-icon"
						data-dir="up"
						aria-label="Move {title(i)} up"
						disabled={i === 0}
						onclick={() => moveBy(i, -1)}>↑</button
					>
					<button
						type="button"
						class="btn-icon"
						data-dir="down"
						aria-label="Move {title(i)} down"
						disabled={i === objectives.length - 1}
						onclick={() => moveBy(i, 1)}>↓</button
					>
					<button
						type="button"
						class="btn-icon hover:text-danger"
						aria-label="Remove {title(i)}"
						onclick={() => store.remove(i)}>✕</button
					>
				</div>
				<div class="p-4">
					{#if o.kind === 'character'}
						<CharacterCard index={i} />
					{:else}
						<WeaponCard index={i} liveBanner={i === live} sameBanner={hints.has(i)} />
					{/if}
					<FieldIssues issues={store.issuesAt(`objectives.${i}.id`)} />
				</div>
			</li>
		{/each}
	</ol>
	{#if !objectives.length}
		<p class="rounded-lg border border-dashed border-line px-4 py-6 text-center text-sm text-muted">
			Add a character or weapon you want to pull for.
		</p>
	{/if}
	<FieldIssues issues={store.issuesAt('objectives')} />

	<div class="flex flex-wrap items-center gap-2">
		<button
			type="button"
			class="btn"
			disabled={!store.canAdd}
			onclick={() => store.add('character')}>+ Character</button
		>
		<button type="button" class="btn" disabled={!store.canAdd} onclick={() => store.add('weapon')}
			>+ Weapon</button
		>
		{#if !store.canAdd}<span class="text-xs text-muted">Up to {MAX_OBJECTIVES} objectives.</span
			>{/if}
	</div>
</section>
