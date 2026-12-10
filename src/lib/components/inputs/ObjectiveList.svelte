<script lang="ts">
	// The ordered objectives (PLAN.md §4.2): reorder by drag handle (pointer events, so touch works
	// too) or with the ↑/↓ buttons. While dragging, the card follows the pointer and the cards it
	// passes slide out of its way; the list itself only reorders on release, so the handle keeps its
	// pointer capture throughout.
	import { untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		firstChronicledIndex,
		firstWeaponIndex,
		MAX_OBJECTIVES,
		objectiveTitle,
		sameBannerHints
	} from '#lib/state/schema.js';
	import { objectiveColor } from '../charts/palette';
	import CharacterCard from './CharacterCard.svelte';
	import ChronicledCard from './ChronicledCard.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import { focusAfterRemove } from './removal';
	import WeaponCard from './WeaponCard.svelte';

	let list: HTMLOListElement | undefined = $state();
	let addCharacter: HTMLButtonElement | undefined = $state();
	const reduceMotion =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const SLIDE_MS = reduceMotion ? 0 : 150;
	/** Auto-scroll when the pointer is this close to the top or bottom of the window. */
	const EDGE_PX = 56;

	interface Drag {
		id: string;
		pointer: number;
		from: number;
		/** Where the card would land on release. */
		to: number;
		/** Card tops and bottoms at the start, in page coordinates. */
		tops: number[];
		bottoms: number[];
		/** How far the cards it passes slide: its height plus the gap. */
		shift: number;
		/** Pointer at the start and now, in page coordinates. */
		startY: number;
		y: number;
		clientY: number;
	}
	let drag = $state<Drag | null>(null);
	/**
	 * The card just released, kept above the others while it lands. `slide`: it was dropped where it
	 * started, so a CSS transition takes it back (a moved card lands through `flip` instead).
	 */
	let landing = $state<{ id: string; slide: boolean } | null>(null);
	let landTimer: ReturnType<typeof setTimeout> | undefined;
	let scrollFrame = 0;

	const objectives = $derived(store.plan.objectives);
	const firstWeapon = $derived(firstWeaponIndex(store.plan));
	const firstChronicled = $derived(firstChronicledIndex(store.plan));
	const hints = $derived(sameBannerHints(store.plan));
	/** Each card's previous character card, or −1. */
	const previousCharacter = $derived.by(() => {
		let last = -1;
		return objectives.map((o, i) => {
			const prev = last;
			if (o.kind === 'character') last = i;
			return prev;
		});
	});
	const WISH = {
		character: 'Character Event',
		weapon: 'Weapon Event',
		chronicled: 'Chronicled Wish'
	};

	const title = (i: number) => objectiveTitle(objectives[i], i);

	/** The dragged card's offset, kept within the list. */
	function dragOffset(d: Drag): number {
		const n = d.tops.length;
		const dy = d.y - d.startY;
		return Math.min(d.bottoms[n - 1] - d.bottoms[d.from], Math.max(d.tops[0] - d.tops[d.from], dy));
	}

	function offsetOf(i: number, id: string): number {
		const d = drag;
		if (!d) return 0;
		if (id === d.id) return dragOffset(d);
		if (d.from < i && i <= d.to) return -d.shift;
		if (d.to <= i && i < d.from) return d.shift;
		return 0;
	}

	/** A card moves past a neighbor once its leading edge crosses the neighbor's middle. */
	function update(d: Drag) {
		const dy = dragOffset(d);
		const mid = (j: number) => (d.tops[j] + d.bottoms[j]) / 2;
		let to = d.from;
		for (let j = d.from + 1; j < d.tops.length && d.bottoms[d.from] + dy > mid(j); j++) to = j;
		for (let j = d.from - 1; j >= 0 && d.tops[d.from] + dy < mid(j); j--) to = j;
		d.to = to;
	}

	function onDown(e: PointerEvent, id: string) {
		if (e.button !== 0 || drag || !list) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const rects = [...list.querySelectorAll<HTMLElement>(':scope > li')].map((el) =>
			el.getBoundingClientRect()
		);
		const from = objectives.findIndex((o) => o.id === id);
		const gap = rects.length > 1 ? rects[1].top - rects[0].bottom : 0;
		const y = e.clientY + scrollY;
		clearTimeout(landTimer);
		landing = null;
		drag = {
			id,
			pointer: e.pointerId,
			from,
			to: from,
			tops: rects.map((r) => r.top + scrollY),
			bottoms: rects.map((r) => r.bottom + scrollY),
			shift: rects[from].height + gap,
			startY: y,
			y,
			clientY: e.clientY
		};
		addEventListener('scroll', onScroll, { passive: true });
		addEventListener('keydown', onKey);
		scrollFrame = requestAnimationFrame(autoScroll);
	}

	function onMove(e: PointerEvent) {
		if (!drag || e.pointerId !== drag.pointer) return;
		drag.clientY = e.clientY;
		drag.y = e.clientY + scrollY;
		update(drag);
	}

	// The page can scroll under a still pointer (wheel, or the auto-scroll below).
	function onScroll() {
		if (!drag) return;
		drag.y = drag.clientY + scrollY;
		update(drag);
	}

	function autoScroll() {
		if (!drag) return;
		const { clientY } = drag;
		const v =
			clientY < EDGE_PX
				? -(EDGE_PX - clientY)
				: clientY > innerHeight - EDGE_PX
					? clientY - (innerHeight - EDGE_PX)
					: 0;
		if (v) scrollBy(0, Math.round(v / 3));
		scrollFrame = requestAnimationFrame(autoScroll);
	}

	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			e.preventDefault();
			end(false);
		}
	}

	/**
	 * Ends the drag, moving the card when `drop`. The new order and the cleared offsets land in one
	 * update, so the `flip` animation takes the dropped card from under the pointer to its place and
	 * leaves the others where they already slid to.
	 */
	function end(drop: boolean) {
		const d = drag;
		if (!d) return;
		stopListening();
		drag = null;
		const moved = drop && d.to !== d.from;
		if (moved) store.move(d.from, d.to);
		landing = { id: d.id, slide: !moved };
		landTimer = setTimeout(() => (landing = null), SLIDE_MS);
	}

	function stopListening() {
		removeEventListener('scroll', onScroll);
		removeEventListener('keydown', onKey);
		cancelAnimationFrame(scrollFrame);
	}

	$effect(() => () => {
		stopListening();
		clearTimeout(landTimer);
	});

	// The list can change under a drag (a card removed or moved from the keyboard, a plan restored),
	// which leaves its indices behind: put the card back.
	const order = $derived(objectives.map((o) => o.id).join(' '));
	$effect(() => {
		void order;
		untrack(() => end(false));
	});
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

	/** The focus stays in the list: on the remove button in the card's place, or "+ Character". */
	function remove(i: number) {
		store.remove(i);
		focusAfterRemove(
			() => list,
			i,
			() => addCharacter
		);
	}
</script>

<section class="space-y-3" aria-labelledby="objectives-title">
	<h2 id="objectives-title" class="text-base font-semibold">Objectives</h2>

	<ol bind:this={list} class="space-y-3">
		{#each objectives as o, i (o.id)}
			{@const offset = offsetOf(i, o.id)}
			{@const held = drag?.id === o.id}
			<li
				animate:flip={{ duration: SLIDE_MS }}
				class={[
					'series card border-l-4 border-l-(--s) p-0',
					held && 'shadow-lg ring-2 ring-accent',
					(held || landing?.id === o.id) && 'relative z-10',
					((drag && !held) || (landing?.id === o.id && landing.slide)) &&
						'transition-transform duration-150 motion-reduce:transition-none'
				]}
				style:transform={offset ? `translateY(${offset}px)` : undefined}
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
						onpointerup={(e) => e.pointerId === drag?.pointer && end(true)}
						onpointercancel={(e) => e.pointerId === drag?.pointer && end(false)}
						onlostpointercapture={(e) => e.pointerId === drag?.pointer && end(false)}
					>
						<svg viewBox="0 0 16 16" class="size-4" fill="currentColor" aria-hidden="true">
							<circle cx="5.5" cy="4" r="1.3" /><circle cx="10.5" cy="4" r="1.3" /><circle
								cx="5.5"
								cy="8"
								r="1.3"
							/><circle cx="10.5" cy="8" r="1.3" /><circle cx="5.5" cy="12" r="1.3" /><circle
								cx="10.5"
								cy="12"
								r="1.3"
							/>
						</svg>
					</button>
					<span class="text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
					<span class="min-w-0 flex-1 truncate text-sm font-medium">
						<span class="sr-only">{`Objective ${i + 1}: `}</span>{title(i)}
						<span class="ml-1 text-xs font-normal text-muted">{WISH[o.kind]}</span>
					</span>
					<button
						type="button"
						class="btn-icon"
						data-dir="up"
						aria-label="Move {title(i)} up"
						disabled={i === 0}
						onclick={() => moveBy(i, -1)}
					>
						↑
					</button>
					<button
						type="button"
						class="btn-icon"
						data-dir="down"
						aria-label="Move {title(i)} down"
						disabled={i === objectives.length - 1}
						onclick={() => moveBy(i, 1)}
					>
						↓
					</button>
					<button
						type="button"
						class="btn-icon hover:text-danger"
						aria-label="Remove {title(i)}"
						data-remove
						onclick={() => remove(i)}
					>
						✕
					</button>
				</div>
				<div class="p-4">
					{#if o.kind === 'character'}
						<CharacterCard index={i} previous={previousCharacter[i]} />
					{:else if o.kind === 'chronicled'}
						<ChronicledCard index={i} firstChronicled={i === firstChronicled} />
					{:else}
						<WeaponCard index={i} firstWeapon={i === firstWeapon} sameBanner={hints.has(i)} />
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
			bind:this={addCharacter}
			type="button"
			class="btn"
			disabled={!store.canAdd}
			onclick={() => store.add('character')}
		>
			+ Character
		</button>
		<button type="button" class="btn" disabled={!store.canAdd} onclick={() => store.add('weapon')}>
			+ Weapon
		</button>
		<button
			type="button"
			class="btn"
			disabled={!store.canAdd}
			onclick={() => store.add('chronicled')}
		>
			+ Chronicled
		</button>
		{#if !store.canAdd}<span class="text-xs text-muted">
				Up to {MAX_OBJECTIVES} objectives.
			</span>{/if}
	</div>
</section>
