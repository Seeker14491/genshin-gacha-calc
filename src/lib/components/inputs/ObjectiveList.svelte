<script lang="ts">
	// The ordered objectives (PLAN.md §4.2): reorder by drag handle (pointer events, so touch works
	// too) or with the ↑/↓ buttons. While dragging, the card follows the pointer and the cards it
	// passes slide out of its way; the list itself only reorders on release, so the handle keeps its
	// pointer capture throughout.
	//
	// While anything reads them (PLAN.md §1.7), the cards show their phases. A card alone is a phase
	// of its own, unframed; cards on one phase sit in one frame, close together, under a header with
	// the phase's number (counting every phase) and its own drag handle and ↑/↓, which move the whole
	// phase past the phases around it.
	// Between phases a wider gap holds "Same phase"; between two cards of a phase a button on the
	// narrow gap splits it there. The list stays one flat list of cards, so a frame is drawn in
	// pieces (each card's part of it, and the gap above a card joined to the one before), and a
	// dragged phase is its cards moving together.
	import { tick, untrack } from 'svelte';
	import { flip } from 'svelte/animate';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		firstChronicledIndex,
		firstWeaponIndex,
		MAX_OBJECTIVES,
		objectiveTitle,
		phaseRuns,
		phasesRead,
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

	/**
	 * A drag moves one unit among the others: a card among the cards, or a phase among the phases.
	 * Units are counted by their place, and each card's unit is `unitOf`.
	 */
	interface Drag {
		/** A phase and its cards, not one card. */
		phase: boolean;
		/** Only the inner cards move when their rows also draw the phase frames. */
		cardsOnly: boolean;
		pointer: number;
		unitOf: number[];
		from: number;
		/** Where the unit would land on release. */
		to: number;
		/** Unit tops and bottoms at the start, in page coordinates. */
		tops: number[];
		bottoms: number[];
		/** Pointer at the start and now, in page coordinates. */
		startY: number;
		y: number;
		clientY: number;
	}
	let drag = $state<Drag | null>(null);
	/**
	 * The cards just released, kept above the others while they land. `slide`: dropped where they
	 * started, so a CSS transition takes them back.
	 */
	let landing = $state<{ ids: string[]; slide: boolean; cardsOnly: boolean } | null>(null);
	const cardsOnly = $derived(drag?.cardsOnly ?? landing?.cardsOnly ?? false);
	const SLIDE = 'transition-transform duration-150 motion-reduce:transition-none';
	let landTimer: ReturnType<typeof setTimeout> | undefined;
	let scrollFrame = 0;

	const objectives = $derived(store.plan.objectives);
	const firstWeapon = $derived(firstWeaponIndex(store.plan));
	const firstChronicled = $derived(firstChronicledIndex(store.plan));
	const hints = $derived(sameBannerHints(store.plan));
	const showPhases = $derived(phasesRead(store.plan));
	const runs = $derived(phaseRuns(objectives));
	/**
	 * Each card's place in its phase's frame, while shown: `joined` to the card above, the frame's
	 * `first` and `last` card, and its phase's place in `runs`. A card alone on its phase has no frame.
	 */
	const frames = $derived(
		runs.flatMap(({ start, end }, phase) => {
			const framed = showPhases && end > start;
			return Array.from({ length: end - start + 1 }, (_, k) => ({
				joined: framed && k > 0,
				framed,
				first: framed && k === 0,
				last: framed && start + k === end,
				phase
			}));
		})
	);
	/** A phase's frame, outset so its cards line up with those on phases of their own. */
	const FRAME = '-mx-2.5 border-x border-muted/30 bg-sunken px-[9px]';
	const WISH = {
		character: 'Character Event',
		weapon: 'Weapon Event',
		chronicled: 'Chronicled Wish'
	};

	const title = (i: number) => objectiveTitle(objectives[i], i);

	/** The dragged unit's offset, kept within the list. */
	function dragOffset(d: Drag): number {
		const n = d.tops.length;
		const dy = d.y - d.startY;
		return Math.min(d.bottoms[n - 1] - d.bottoms[d.from], Math.max(d.tops[0] - d.tops[d.from], dy));
	}

	/** Card `i`'s offset while dragging: with its unit, or out of the dragged one's way. */
	function offsetOf(i: number): number {
		const d = drag;
		if (!d) return 0;
		const u = d.unitOf[i];
		if (u === d.from) return dragOffset(d);
		const height = d.bottoms[d.from] - d.tops[d.from];
		// The gap crossed might be a narrow join or include a whole phase header.
		if (d.from < u && u <= d.to) return -(height + d.tops[u] - d.bottoms[u - 1]);
		if (d.to <= u && u < d.from) return height + d.tops[u + 1] - d.bottoms[u];
		return 0;
	}

	/**
	 * When unequal cards trade places, the gap before i moves by the difference in height.
	 * Opposite margins on the cards either side move just the frame boundary, leaving the
	 * cards at their measured positions for the transforms above. Each frame section is a
	 * flow-root so these margins cannot collapse through it.
	 */
	function gapOffset(i: number): number {
		const d = drag;
		if (!d?.cardsOnly) return 0;
		const height = (j: number) => d.bottoms[j] - d.tops[j];
		if (d.from < i && i <= d.to) return height(i) - height(d.from);
		if (d.to < i && i <= d.from) return height(d.from) - height(i - 1);
		return 0;
	}

	const px = (n: number) => (n ? `${n}px` : undefined);

	/** A unit moves past a neighbor once its leading edge crosses the neighbor's middle. */
	function update(d: Drag) {
		const dy = dragOffset(d);
		const mid = (j: number) => (d.tops[j] + d.bottoms[j]) / 2;
		let to = d.from;
		for (let j = d.from + 1; j < d.tops.length && d.bottoms[d.from] + dy > mid(j); j++) to = j;
		for (let j = d.from - 1; j >= 0 && d.tops[d.from] + dy < mid(j); j--) to = j;
		d.to = to;
	}

	/** Starts dragging card `index`, or with `phase` the phase that card starts. */
	function onDown(e: PointerEvent, index: number, phase: boolean) {
		if (e.button !== 0 || drag || !list) return;
		e.preventDefault();
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		const cardsOnly = !phase && showPhases;
		const elements = list.querySelectorAll<HTMLElement>(cardsOnly ? '[data-card]' : ':scope > li');
		const rects = Array.from(elements, (el) => el.getBoundingClientRect());
		const units = phase ? runs : objectives.map((_, i) => ({ start: i, end: i }));
		const unitOf = units.flatMap(({ start, end }, u) => Array(end - start + 1).fill(u));
		const tops = units.map((u) => rects[u.start].top + scrollY);
		const bottoms = units.map((u) => rects[u.end].bottom + scrollY);
		const from = unitOf[index];
		const y = e.clientY + scrollY;
		clearTimeout(landTimer);
		landing = null;
		drag = {
			phase,
			cardsOnly,
			pointer: e.pointerId,
			unitOf,
			from,
			to: from,
			tops,
			bottoms,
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

	// Svelte's flip measures the whole row. When only the inner cards moved, animate those
	// from their actual positions at release, keeping the new phase frames in place.
	async function landCards() {
		if (!list || !SLIDE_MS) return;
		const cards = Array.from(list.querySelectorAll<HTMLElement>('[data-card]'));
		const tops = cards.map((el) => el.getBoundingClientRect().top);
		await tick();
		const offsets = cards.map((el, i) => tops[i] - el.getBoundingClientRect().top);
		cards.forEach((el, i) => {
			if (offsets[i])
				el.animate([{ transform: `translateY(${offsets[i]}px)` }, { transform: 'none' }], {
					duration: SLIDE_MS,
					easing: 'ease-out'
				});
		});
	}

	/** Ends the drag, moving the unit when `drop`. */
	function end(drop: boolean) {
		const d = drag;
		if (!d) return;
		stopListening();
		drag = null;
		const ids = objectives.filter((_, i) => d.unitOf[i] === d.from).map((o) => o.id);
		const moved = drop && d.to !== d.from;
		if (moved) {
			if (d.cardsOnly) void landCards();
			if (d.phase) store.movePhase(d.from, d.to);
			else store.move(d.from, d.to);
		}
		landing = { ids, slide: !moved, cardsOnly: d.cardsOnly };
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

	/**
	 * Moving a card's DOM node drops focus, and a button can change for another: once the list has
	 * updated, focus the first enabled one of `selectors` on card `id`.
	 */
	function refocus(id: string, selectors: string[]) {
		requestAnimationFrame(() => {
			const li = list?.querySelector(`:scope > li[data-objective="${CSS.escape(id)}"]`);
			for (const s of selectors) {
				const b = li?.querySelector<HTMLButtonElement>(s);
				if (b && !b.disabled) return b.focus();
			}
		});
	}

	/** The focus stays on the same button, or on the other one when the card reached the end. */
	function moveBy(i: number, d: number) {
		const id = objectives[i].id;
		store.move(i, i + d);
		const dirs = d < 0 ? ['up', 'down'] : ['down', 'up'];
		refocus(
			id,
			dirs.map((dir) => `[data-dir="${dir}"]`)
		);
	}

	/** As `moveBy`, for phase `phase`, whose header is on its first card. */
	function movePhaseBy(phase: number, d: number) {
		const id = objectives[runs[phase].start].id;
		store.movePhase(phase, phase + d);
		const dirs = d < 0 ? ['up', 'down'] : ['down', 'up'];
		refocus(
			id,
			dirs.map((dir) => `[data-phase-dir="${dir}"]`)
		);
	}

	/** Joined or split, the gap above the card has the other button: the focus goes to it. */
	function setJoined(i: number, joined: boolean) {
		const id = objectives[i].id;
		store.setPhaseJoined(i, joined);
		refocus(id, ['[data-gap]']);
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

{#snippet handle(label: string, index: number, phase: boolean)}
	<button
		type="button"
		class="btn-icon shrink-0 cursor-grab touch-none active:cursor-grabbing"
		aria-label={label}
		onpointerdown={(e) => onDown(e, index, phase)}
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
{/snippet}

{#snippet chain(broken: boolean, cls: string)}
	<svg
		viewBox="0 0 24 24"
		class={cls}
		fill="none"
		stroke="currentColor"
		stroke-width="2"
		stroke-linecap="round"
		aria-hidden="true"
	>
		{#if broken}
			<path d="M15 7h2a5 5 0 0 1 0 10h-2m-6 0H7A5 5 0 0 1 7 7h2" />
		{:else}
			<path d="M9 17H7A5 5 0 0 1 7 7h2m6 0h2a5 5 0 1 1 0 10h-2M8 12h8" />
		{/if}
	</svg>
{/snippet}

<section class="space-y-3" aria-labelledby="objectives-title">
	<h2 id="objectives-title" class="text-base font-semibold max-4xl:hidden">Objectives</h2>

	<ol bind:this={list} class={[!showPhases && 'space-y-3']}>
		{#each objectives as o, i (o.id)}
			{@const offset = offsetOf(i)}
			{@const held = drag !== null && drag.unitOf[i] === drag.from}
			{@const lands = landing?.ids.includes(o.id)}
			{@const frame = frames[i]}
			{@const slide = (drag && !held) || (lands && landing?.slide)}
			{@const raised = held || lands}
			{@const transform = offset ? `translateY(${offset}px)` : undefined}
			<li
				animate:flip={{ duration: cardsOnly ? 0 : SLIDE_MS }}
				class={[!cardsOnly && raised && 'relative z-10', !cardsOnly && slide && SLIDE]}
				style:transform={cardsOnly ? undefined : transform}
				style:--sl={objectiveColor(i).light}
				style:--sd={objectiveColor(i).dark}
				data-objective={o.id}
			>
				{#if frame.joined}
					<!-- Within a phase: a narrow gap with the split button across it. -->
					<div class={['relative h-2', FRAME]}>
						<button
							type="button"
							class="group absolute top-1/2 left-1/2 z-1 inline-flex size-6 -translate-1/2 items-center justify-center rounded-full border border-line bg-surface text-muted shadow-xs hover:text-ink"
							aria-label="Split phase between {title(i - 1)} and {title(i)}"
							title="Split phase"
							data-gap
							onclick={() => setJoined(i, false)}
						>
							{@render chain(false, 'size-3.5 group-hover:hidden group-focus-visible:hidden')}
							{@render chain(true, 'hidden size-3.5 group-hover:block group-focus-visible:block')}
						</button>
					</div>
				{:else if showPhases && i > 0}
					<!-- Between phases. -->
					<div
						class={['flex h-10 items-center justify-center', held && drag?.phase && 'invisible']}
					>
						<button
							type="button"
							class="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-muted hover:bg-line hover:text-ink"
							aria-label="Same phase: {title(i - 1)} and {title(i)}"
							data-gap
							onclick={() => setJoined(i, true)}
						>
							{@render chain(false, 'size-3.5')}
							Same phase
						</button>
					</div>
				{/if}
				<div
					class={[
						'flow-root',
						frame.framed && FRAME,
						frame.first && 'rounded-t-xl border-t',
						frame.last && 'rounded-b-xl border-b pb-2.5'
					]}
				>
					{#if frame.first}
						{@const { start, end } = runs[frame.phase]}
						<div class="flex items-center gap-1 py-1">
							{@render handle(`Drag to reorder phase ${frame.phase + 1}`, i, true)}
							<span class="min-w-0 flex-1 text-sm font-medium">
								{`Phase ${frame.phase + 1}`}<span class="sr-only">
									{`: objectives ${start + 1} to ${end + 1}`}
								</span>
							</span>
							<button
								type="button"
								class="btn-icon shrink-0"
								data-phase-dir="up"
								aria-label="Move phase {frame.phase + 1} up"
								disabled={frame.phase === 0}
								onclick={() => movePhaseBy(frame.phase, -1)}
							>
								↑
							</button>
							<button
								type="button"
								class="btn-icon shrink-0"
								data-phase-dir="down"
								aria-label="Move phase {frame.phase + 1} down"
								disabled={frame.phase === runs.length - 1}
								onclick={() => movePhaseBy(frame.phase, 1)}
							>
								↓
							</button>
						</div>
					{/if}
					<div
						class={[
							'series card border-l-4 border-l-(--s) p-0',
							held && !drag?.phase && 'shadow-lg ring-2 ring-accent',
							cardsOnly && raised && 'relative z-10',
							cardsOnly && slide && SLIDE
						]}
						data-card
						style:transform={cardsOnly ? transform : undefined}
						style:margin-top={px(-gapOffset(i))}
						style:margin-bottom={px(gapOffset(i + 1))}
					>
						<div class="flex items-center gap-1 border-b border-line px-2 py-1.5">
							{@render handle(`Drag to reorder ${title(i)}`, i, false)}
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
								<CharacterCard index={i} />
							{:else if o.kind === 'chronicled'}
								<ChronicledCard index={i} firstChronicled={i === firstChronicled} />
							{:else}
								<WeaponCard index={i} firstWeapon={i === firstWeapon} sameBanner={hints.has(i)} />
							{/if}
							<FieldIssues issues={store.issuesAt(`objectives.${i}.id`)} />
						</div>
					</div>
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
