<script lang="ts">
	// Milestone curves (PLAN.md §4.3, item 1): P(reached within N pulls) per milestone, or per pull;
	// in Starglitter mode, within a budget of N fates. The `copies` variant draws tracked 4★s' copy
	// milestones (§2.11), whose curves level off where the plan's pulls end.
	// Linear axes only; near-0 / near-100% precision lives in the tooltip and labels, which follow
	// the §3 display rules. The gold line is the pull count the results read at: it starts at the
	// budget and can be dragged anywhere; the budget stays, dashed, while it is elsewhere, and
	// clicking it goes back. The x frame is shared with pulls needed (frame.ts).
	// With a milestone assumed reached (PLAN.md §2.12) the curves are those after it: chances given
	// it within the same count, cumulative only and drawn where it is defined; or in pulls counted
	// from it.
	import { scaleLinear } from 'd3-scale';
	import { line } from 'd3-shape';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		curveEnd,
		formatProb,
		readAt,
		resolvedAt,
		type Precision,
		type Prob
	} from '#lib/engine/index.js';
	import {
		crossing,
		pmfAt,
		pmfProbAt,
		unitWords,
		type Assumption,
		type Series,
		type Unit
	} from '#lib/state/results.js';
	import Segmented from '../inputs/Segmented.svelte';
	import { axisDrag, FRAME, type DragHandlers } from './frame';

	let {
		unit,
		variant = 'objectives',
		series,
		assumption = null,
		at,
		budget,
		xmax,
		precision,
		highlight = $bindable(null),
		stale = false,
		drag,
		onback,
		onmaxheight
	}: {
		unit: Unit;
		variant?: 'objectives' | 'copies';
		series: Series[];
		/** A milestone assumed reached: the series are those after it. */
		assumption?: Assumption | null;
		/** The pull count the results read at (the gold line). */
		at: number | null;
		/** The plan's budget, drawn dashed while `at` is elsewhere. */
		budget: number | null;
		/** The end of the x range, shared with pulls needed. */
		xmax: number;
		precision: Precision;
		/** The milestone pointed at anywhere in the results. */
		highlight?: string | null;
		stale?: boolean;
		drag: DragHandlers;
		onback: () => void;
		/** The figure's height in px with the plot at its tallest, for its card to stop growing at. */
		onmaxheight: (px: number) => void;
	} = $props();

	const u = $derived(unitWords(unit));
	const uid = $props.id();
	let picked = $state<'cdf' | 'pmf'>('cdf');
	/** Chances given a milestone within the same count are no distribution: no per-pull view. */
	const givenMode = $derived(assumption?.mode === 'same');
	const mode = $derived(givenMode ? 'cdf' : picked);
	const after = $derived(assumption?.mode === 'after' ? assumption.k.label : null);
	const hidden = new SvelteSet<string>();
	/**
	 * The hidden milestones still in the plan, and never all of them: removing the one shown could
	 * otherwise leave a blank chart, with no legend left to bring the others back.
	 */
	const hiddenIds = $derived.by(() => {
		const ids = series.map((s) => s.m.id).filter((id) => hidden.has(id));
		return new Set(ids.length < series.length ? ids : []);
	});
	// Forget the rest, so they don't come back hidden.
	$effect(() => {
		if (hidden.size === hiddenIds.size) return;
		const keep = [...hiddenIds]; // before clearing what it derives from
		hidden.clear();
		for (const id of keep) hidden.add(id);
	});
	let width = $state(560);
	/**
	 * The plot fills its card's height (beside a taller panel), from a minimum set by its width up to
	 * as tall as it is wide: many milestones make that panel several screens tall.
	 */
	let H = $state(300);
	const minH = $derived(Math.round(Math.min(360, Math.max(300, width * 0.32))));
	const maxH = $derived(Math.max(minH, width));
	let hoverN = $state<number | null>(null);
	let overBudget = $state(false);
	let plot: HTMLDivElement | undefined = $state();
	let figure: HTMLElement | undefined = $state();
	let figureH = $state(0);
	// The title, legend and notes around the plot take the same height whatever the plot's, so this
	// settles at once. Unrounded heights: rounded ones could differ by a pixel as the plot resizes.
	$effect(() => {
		if (!figure || !plot || !figureH || !H) return; // read again when either height changes
		const rest = figure.getBoundingClientRect().height - plot.getBoundingClientRect().height;
		onmaxheight(rest + maxH);
	});

	const M = { top: 14, bottom: 34, ...FRAME };
	const iw = $derived(Math.max(120, width - M.left - M.right));
	const ih = $derived(H - M.top - M.bottom);

	const visible = $derived(series.filter((s) => !hiddenIds.has(s.m.id)));
	/** The highlighted milestone, when it is drawn: the others fade. */
	const focusId = $derived(visible.some((s) => s.m.id === highlight) ? highlight : null);
	const faded = (id: string) => focusId !== null && focusId !== id;
	const showBudget = $derived(budget !== null && budget !== at && budget <= xmax);
	const x = $derived(scaleLinear().domain([0, xmax]).range([0, iw]));
	/** The budget's label goes on the side away from the gold line, if it fits there. */
	const labelLeft = $derived.by(() => {
		if (!showBudget) return false;
		const bx = x(budget!);
		if (bx < 60) return false;
		return bx > iw - 60 || (at !== null && at > budget!);
	});
	const pmfMax = $derived.by(() => {
		let top = 0;
		for (const s of visible) {
			const { start, p } = s.m.pmf;
			for (let i = 0; i < p.length && start + i <= xmax; i++) top = Math.max(top, p[i]);
		}
		return top > 0 ? top * 1.08 : 0.01;
	});
	const y = $derived(
		scaleLinear()
			.domain([0, mode === 'cdf' ? 1 : pmfMax])
			.range([ih, 0])
	);
	const xTicks = $derived(x.ticks(Math.max(3, Math.floor(iw / 80))));
	const yTicks = $derived(mode === 'cdf' ? [0, 0.25, 0.5, 0.75, 1] : y.ticks(4));
	const pct = (v: number) =>
		mode === 'cdf' ? `${Math.round(v * 100)}%` : `${+(v * 100).toPrecision(2)}%`;

	/**
	 * Where a curve ends: 1 from its guarantee on, or a capped curve's plan-end chance, or how far one
	 * without a guarantee is worked out.
	 */
	const topOf = (s: Series) =>
		s.m.capped || s.m.guaranteedFrom === Infinity ? s.m.cdf[curveEnd(s.m)] : 1;
	/** The cumulative curve's drawn value at N. */
	const drawn = (s: Series, N: number) => (N >= curveEnd(s.m) ? topOf(s) : s.m.cdf[N]);

	/**
	 * Every integer N in view is a point: the curves are exact, not smoothed. A chance given a
	 * milestone breaks off where it is not defined (null).
	 */
	function path(s: Series): string {
		const m = s.m;
		const pts: [number, number | null][] = [];
		if (mode === 'cdf') {
			const last = Math.min(xmax, curveEnd(m));
			for (let N = 0; N <= last; N++) pts.push([N, resolvedAt(m, N) ? drawn(s, N) : null]);
			if (last < xmax) pts.push([xmax, topOf(s)]);
		} else {
			const lo = Math.max(0, m.pmf.start - 1);
			const hi = Math.min(xmax, m.pmf.start + m.pmf.p.length);
			if (lo > 0) pts.push([0, 0]);
			for (let N = lo; N <= hi; N++) pts.push([N, pmfAt(m, N)]);
			if (hi < xmax) pts.push([xmax, 0]);
		}
		return (
			line<[number, number | null]>()
				.defined(([, v]) => v !== null)
				.x(([n]) => x(n))
				.y(([, v]) => y(v!))(pts) ?? ''
		);
	}

	/** Null where a chance given a milestone is not defined. */
	const valueAt = (s: Series, N: number): Prob | null =>
		mode === 'cdf' ? readAt(s.m, N) : pmfProbAt(s.m, N);
	const plotValue = (s: Series, N: number) =>
		mode === 'cdf' ? (readAt(s.m, N)?.p ?? null) : pmfAt(s.m, N);
	const valueText = (s: Series, N: number) => {
		const v = valueAt(s, N);
		return v ? formatProb(v, precision).text : '—';
	};

	/** Curves without a guarantee: a 4★ target's, and those after it. */
	const never = $derived(series.some((s) => s.m.guaranteedFrom === Infinity));

	// Direct labels: at most four series, at their 50% crossing (else 75% / 25%), skipping any that
	// would collide. The legend and tooltip carry the rest.
	const labels = $derived.by(() => {
		if (mode !== 'cdf' || visible.length > 4 || visible.length < 1) return [];
		const placed: { x0: number; x1: number; y: number }[] = [];
		const out: { s: Series; x: number; y: number }[] = [];
		for (const s of visible) {
			for (const level of [0.5, 0.75, 0.25]) {
				if (level > topOf(s)) continue;
				// On the line where it crosses the level, not at the first pull past it.
				const cx = crossing((N) => drawn(s, N), s.m.possibleFrom, curveEnd(s.m), level);
				if (cx > xmax) continue;
				// Only on a drawn part of a chance given a milestone.
				if (!resolvedAt(s.m, Math.floor(cx)) || !resolvedAt(s.m, Math.ceil(cx))) continue;
				const lx = x(cx) + 7;
				const ly = y(level);
				const w = s.m.label.length * 6.4 + 4;
				if (lx + w > iw) continue;
				if (placed.some((b) => Math.abs(b.y - ly) < 14 && lx < b.x1 && lx + w > b.x0)) continue;
				placed.push({ x0: lx, x1: lx + w, y: ly });
				out.push({ s, x: lx, y: ly });
				break;
			}
		}
		return out;
	});

	const axis = axisDrag(() => ({ plot: plot!, x, xmax, on: drag }));

	function onMove(e: PointerEvent) {
		if (!axis.move(e)) hoverN = axis.nAt(e.clientX);
	}

	function startDrag(e: PointerEvent) {
		hoverN = null;
		axis.down(e);
	}

	function back(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		overBudget = false;
		onback();
	}

	function onPlotKey(e: KeyboardEvent) {
		const step = e.shiftKey ? 10 : 1;
		const N = hoverN ?? at ?? 0;
		if (e.key === 'ArrowRight' || e.key === 'ArrowUp') hoverN = Math.min(xmax, N + step);
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') hoverN = Math.max(0, N - step);
		else if (e.key === 'Home') hoverN = 0;
		else if (e.key === 'End') hoverN = xmax;
		else if (e.key === 'Escape') hoverN = null;
		else return;
		e.preventDefault();
	}

	function onHandleKey(e: KeyboardEvent) {
		if (at === null) return;
		const deltas: Record<string, number> = {
			ArrowRight: 1,
			ArrowUp: 1,
			ArrowLeft: -1,
			ArrowDown: -1,
			PageUp: 10,
			PageDown: -10
		};
		let next: number;
		if (e.key in deltas) next = at + deltas[e.key];
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = xmax;
		else return;
		e.preventDefault();
		drag.move(Math.min(xmax, Math.max(0, next)));
	}

	function toggle(id: string) {
		if (hidden.has(id)) hidden.delete(id);
		else if (hidden.size < series.length - 1) hidden.add(id);
	}

	const tipLeft = $derived(hoverN === null ? 0 : M.left + x(hoverN));
	const tipOnLeft = $derived(tipLeft > M.left + iw / 2);
	const readout = $derived(
		hoverN === null
			? ''
			: `${hoverN} ${u.many}: ` +
					visible.map((s) => `${s.m.label} ${valueText(s, hoverN!)}`).join(', ')
	);
	const summary = $derived(
		`Chance of reaching each ${variant === 'copies' ? '4★ ' : ''}milestone by number of ${u.many}, ${series.length} milestones, 0 to ${xmax} ${u.many}.`
	);
	const title = $derived(
		mode === 'cdf'
			? variant === 'copies'
				? 'Chance of reaching each 4★ milestone'
				: assumption
					? 'Chance of reaching each later milestone'
					: 'Chance of reaching each milestone'
			: unit === 'fates'
				? 'Chance it takes exactly this many fates'
				: 'Chance of reaching it on exactly this pull'
	);
</script>

<figure
	class="flex grow flex-col gap-3"
	aria-labelledby="curves-title-{uid}"
	bind:this={figure}
	bind:clientHeight={figureH}
>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="curves-title-{uid}" class="text-base font-semibold">
			{title}{#if assumption}<span class="font-normal text-muted">
					{` ${givenMode ? 'given' : 'after'} ${assumption.k.label}`}
				</span>{/if}
		</h2>
		{#if !givenMode}
			<Segmented
				legend="Curve"
				legendHidden
				size="sm"
				bind:value={picked}
				options={[
					{ value: 'cdf', label: 'Cumulative' },
					{ value: 'pmf', label: `Per ${u.one}` }
				]}
			/>
		{/if}
	</div>

	{#if series.length > 1}
		<ul class="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Legend: click to show or hide">
			{#each series as s (s.m.id)}
				<li>
					<button
						type="button"
						class="series inline-flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-sunken"
						class:opacity-40={hiddenIds.has(s.m.id)}
						class:bg-sunken={highlight === s.m.id}
						style:--sl={s.color.light}
						style:--sd={s.color.dark}
						aria-pressed={!hiddenIds.has(s.m.id)}
						onclick={() => toggle(s.m.id)}
						onpointerenter={() => (highlight = s.m.id)}
						onpointerleave={() => (highlight = null)}
						onfocus={() => (highlight = s.m.id)}
						onblur={() => (highlight = null)}
					>
						<span class="h-0.5 w-3.5 rounded-full bg-(--s)" aria-hidden="true"></span>
						{s.m.label}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<!-- Pointer input on the whole plot; the keyboard readout and the gold line's handle are
	     separate sliders on top of it, so neither control contains the other. The plot's own
	     content is all positioned, so its height comes from the card, never from the drawing. -->
	<div
		class="relative grow basis-0 transition-opacity select-none"
		class:opacity-60={stale}
		style:min-height="{minH}px"
		bind:clientWidth={width}
		bind:clientHeight={H}
		bind:this={plot}
		role="presentation"
		style:touch-action="pan-y"
		onpointermove={onMove}
		onpointerleave={() => !axis.active && (hoverN = null)}
		onpointerup={axis.up}
		onpointercancel={axis.up}
		onlostpointercapture={axis.up}
	>
		<p id="curves-summary-{uid}" class="sr-only">
			{summary} Use the arrow keys to move along the curves; the table below lists every value.
		</p>
		<svg {width} height={H} class="absolute top-0 left-0 overflow-visible" aria-hidden="true">
			<g transform="translate({M.left},{M.top})">
				{#each yTicks as t (t)}
					<line x1={0} x2={iw} y1={y(t)} y2={y(t)} class="stroke-grid" stroke-width="1" />
					<text
						x={-8}
						y={y(t)}
						dy="0.32em"
						text-anchor="end"
						class="fill-muted text-[11px] tabular-nums"
					>
						{pct(t)}
					</text>
				{/each}
				{#each xTicks as t (t)}
					<text
						x={x(t)}
						y={ih + 18}
						text-anchor="middle"
						class="fill-muted text-[11px] tabular-nums"
					>
						{t.toLocaleString('en-US')}
					</text>
				{/each}
				<line x1={0} x2={iw} y1={ih} y2={ih} class="stroke-axis" stroke-width="1" />
				<text x={iw} y={ih + 32} text-anchor="end" class="fill-muted text-[11px]">
					{u.many}{after ? ` after ${after}` : ''}
				</text>

				{#each visible as s (s.m.id)}
					<g
						class="series transition-opacity"
						style:--sl={s.color.light}
						style:--sd={s.color.dark}
						opacity={faded(s.m.id) ? 0.2 : 1}
					>
						<path
							d={path(s)}
							fill="none"
							style:stroke="var(--s)"
							stroke-width="2"
							stroke-linejoin="round"
							stroke-linecap="round"
						/>
						{#if mode === 'cdf'}
							<!-- Guaranteed from here, a ringed dot on the 100% line; or a capped
							     curve's end. A curve without a guarantee has none. -->
							{#if s.m.guaranteedFrom <= xmax}
								<circle
									cx={x(s.m.guaranteedFrom)}
									cy={y(topOf(s))}
									r="4"
									style:fill="var(--s)"
									class="stroke-surface"
									stroke-width="2"
								/>
							{/if}
						{/if}
					</g>
				{/each}

				{#each labels as l (l.s.m.id)}
					<g
						class="series transition-opacity"
						style:--sl={l.s.color.light}
						style:--sd={l.s.color.dark}
						opacity={faded(l.s.m.id) ? 0.2 : 1}
					>
						<circle
							cx={l.x - 7}
							cy={l.y}
							r="4"
							style:fill="var(--s)"
							class="stroke-surface"
							stroke-width="2"
						/>
						<text
							x={l.x}
							y={l.y}
							dy="0.32em"
							class="fill-ink stroke-surface text-[11px] font-medium"
							stroke-width="3"
							paint-order="stroke"
						>
							{l.s.m.label}
						</text>
					</g>
				{/each}

				{#if showBudget}
					<line
						x1={x(budget!)}
						x2={x(budget!)}
						y1={0}
						y2={ih}
						class="stroke-accent-ink"
						stroke-width={overBudget ? 2.5 : 1.5}
						stroke-dasharray="5 4"
					/>
				{/if}
				{#if at !== null && at <= xmax}
					<line x1={x(at)} x2={x(at)} y1={0} y2={ih} class="stroke-accent-ink" stroke-width="2" />
				{/if}

				{#if hoverN !== null}
					<line
						x1={x(hoverN)}
						x2={x(hoverN)}
						y1={0}
						y2={ih}
						class="stroke-muted"
						stroke-width="1"
					/>
					{#each visible as s (s.m.id)}
						{@const v = plotValue(s, hoverN)}
						{#if v !== null}
							<circle
								class="series stroke-surface"
								style:--sl={s.color.light}
								style:--sd={s.color.dark}
								style:fill="var(--s)"
								cx={x(hoverN)}
								cy={y(v)}
								r="4"
								stroke-width="2"
							/>
						{/if}
					{/each}
				{/if}
			</g>
		</svg>

		<div
			class="absolute inset-0 rounded-md"
			role="slider"
			aria-label="Read the curves at a number of {u.many}"
			aria-describedby="curves-summary-{uid}"
			aria-valuemin={0}
			aria-valuemax={xmax}
			aria-valuenow={hoverN ?? 0}
			aria-valuetext={readout || 'No position selected'}
			tabindex="0"
			onkeydown={onPlotKey}
			onblur={() => (hoverN = null)}
		></div>

		{#if showBudget}
			<!-- Clicking the budget line or its label goes back to it (the panel's button does too). -->
			<div
				class="absolute w-3 -translate-x-1/2 cursor-pointer"
				style:left="{M.left + x(budget!)}px"
				style:top="{M.top}px"
				style:height="{ih}px"
				title="Back to your budget ({budget!.toLocaleString('en-US')} {u.many})"
				onpointerdown={back}
				onpointerenter={() => (overBudget = true)}
				onpointerleave={() => (overBudget = false)}
				aria-hidden="true"
			>
				<span
					class="absolute bottom-1 rounded bg-surface/85 px-1 text-[11px] leading-4 font-medium whitespace-nowrap text-accent-ink {labelLeft
						? 'right-2'
						: 'left-2'}"
					class:underline={overBudget}
				>
					budget
				</span>
			</div>
		{/if}
		{#if at !== null && at <= xmax}
			<!-- The gold line's handle: a wide hit strip along the line plus a labelled, focusable pill. -->
			<div
				class="absolute w-5 -translate-x-1/2 cursor-ew-resize"
				style:left="{M.left + x(at)}px"
				style:top="{M.top}px"
				style:height="{ih}px"
				style:touch-action="none"
				onpointerdown={startDrag}
				aria-hidden="true"
			></div>
			<div
				class="absolute min-w-6 -translate-x-1/2 -translate-y-full cursor-ew-resize rounded-full bg-accent-ink px-2 py-1 text-center text-xs font-semibold text-surface tabular-nums shadow-sm"
				style:left="{M.left + x(at)}px"
				style:top="{M.top + 2}px"
				style:touch-action="none"
				role="slider"
				tabindex="0"
				aria-label="Show the results at a number of {u.many}"
				aria-valuemin={0}
				aria-valuemax={xmax}
				aria-valuenow={at}
				aria-valuetext="{at} {u.many}{at === budget ? ', your budget' : ''}"
				title="Drag to see the results at other numbers of {u.many}"
				onpointerdown={startDrag}
				onkeydown={onHandleKey}
			>
				{at.toLocaleString('en-US')}
			</div>
		{/if}

		{#if hoverN !== null}
			<div
				class="pointer-events-none absolute z-10 min-w-40 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
				style:left="{tipOnLeft ? tipLeft - 12 : tipLeft + 12}px"
				style:top="{M.top}px"
				style:transform={tipOnLeft ? 'translateX(-100%)' : undefined}
				aria-hidden="true"
			>
				<p class="mb-1 font-semibold tabular-nums">
					{hoverN.toLocaleString('en-US')}
					{u.many}
				</p>
				<ul class="space-y-0.5">
					{#each visible as s (s.m.id)}
						<li
							class="series flex items-center gap-2"
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
						>
							<span class="h-0.5 w-3 shrink-0 rounded-full bg-(--s)"></span>
							<strong class="tabular-nums">{valueText(s, hoverN)}</strong>
							<span class="text-muted">{s.m.label}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	<p class="text-xs text-muted">
		{#if givenMode}
			Each curve starts where {assumption!.k.label} becomes possible, and need not rise all the way: more
			{u.many} also count the ways of reaching {assumption!.k.label} late, with fewer left.{#if unit === 'fates'}
				It breaks off where the Starglitter model can’t resolve it.{/if} Dots at the top (100% line):
			guaranteed from there.
		{:else if mode === 'cdf'}
			{variant === 'copies'
				? never
					? 'Each curve levels off where the plan’s pulls end, which with a 4★ target is at no fixed number.'
					: 'Each curve levels off at its dot, where the plan’s pulls end.'
				: series.every((s) => s.m.guaranteedFrom === Infinity)
					? 'No curve reaches 100%: nothing guarantees one given 4★.'
					: `Dots at the top (100% line): guaranteed from there.${never ? ' A curve without one never is: nothing guarantees one given 4★.' : ''}`}
			{#if labels.length}
				The other dots just pin each label to its curve.
			{/if}
		{:else if variant === 'copies'}
			The chance each copy comes on exactly this pull, until the plan’s pulls end.
		{:else if unit === 'fates'}
			The spikes are soft pity, moved to fewer fates by the Starglitter that pays for some pulls.
		{:else}
			The spikes are soft pity: a 5★ is likeliest 75–79 pulls (characters) or 64–67 pulls (weapons)
			after the previous one.{#if series.some((s) => s.m.fourStar)}
				The small ripples are the 4★s’ own pity, about every 10 pulls.{/if}
		{/if}
		{#if at !== null}
			Drag the gold line to see results at other numbers of {u.many}; your budget then stays as a
			dashed line which you can click to go back to.
		{/if}
	</p>
</figure>
