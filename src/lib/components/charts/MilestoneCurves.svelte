<script lang="ts">
	// Milestone curves (PLAN.md §4.3, item 1): P(reached within N pulls) per milestone, or per pull;
	// in Starglitter mode, within a budget of N fates.
	// Linear axes only; near-0 / near-100% precision lives in the tooltip and labels, which follow
	// the §3 display rules. The budget line can be dragged: views follow at once, the engine only
	// on release.
	import { scaleLinear } from 'd3-scale';
	import { line } from 'd3-shape';
	import { SvelteSet } from 'svelte/reactivity';
	import {
		formatProb,
		probAt,
		type PlanResult,
		type Precision,
		type Prob
	} from '#lib/engine/index.js';
	import { pmfAt, unitWords, xMax, type Series } from '#lib/state/results.js';
	import Segmented from '../inputs/Segmented.svelte';

	let {
		result,
		series,
		budget,
		canDrag,
		precision,
		stale = false,
		onpreview,
		oncommit
	}: {
		result: PlanResult;
		series: Series[];
		budget: number | null;
		canDrag: boolean;
		precision: Precision;
		stale?: boolean;
		onpreview: (n: number | null) => void;
		oncommit: (n: number) => void;
	} = $props();

	const u = $derived(unitWords(result.unit));
	let mode = $state<'cdf' | 'pmf'>('cdf');
	let range = $state<'likely' | 'full'>('likely');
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
	let emphasis = $state<string | null>(null);
	let width = $state(560);
	let hoverN = $state<number | null>(null);
	let dragging = $state(false);
	/** The x-range while the budget line is dragged: it would grow with the budget, and run away. */
	let dragMax = $state<number | null>(null);
	let plot: HTMLDivElement | undefined = $state();

	const H = 300;
	const M = { top: 14, right: 18, bottom: 34, left: 46 };
	const iw = $derived(Math.max(120, width - M.left - M.right));
	const ih = H - M.top - M.bottom;

	const visible = $derived(series.filter((s) => !hiddenIds.has(s.m.id)));
	const xmax = $derived(dragMax ?? xMax(result, budget, range === 'full'));
	const x = $derived(scaleLinear().domain([0, xmax]).range([0, iw]));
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

	/** Every integer N in view is a point: the curves are exact, not smoothed. */
	function path(s: Series): string {
		const m = s.m;
		const pts: [number, number][] = [];
		if (mode === 'cdf') {
			const last = Math.min(xmax, m.guaranteedFrom);
			for (let N = 0; N <= last; N++) pts.push([N, N >= m.guaranteedFrom ? 1 : m.cdf[N]]);
			if (last < xmax) pts.push([xmax, 1]);
		} else {
			const lo = Math.max(0, m.pmf.start - 1);
			const hi = Math.min(xmax, m.pmf.start + m.pmf.p.length);
			if (lo > 0) pts.push([0, 0]);
			for (let N = lo; N <= hi; N++) pts.push([N, pmfAt(m, N)]);
			if (hi < xmax) pts.push([xmax, 0]);
		}
		return line()(pts.map(([n, v]) => [x(n), y(v)])) ?? '';
	}

	function valueAt(s: Series, N: number): Prob {
		if (mode === 'cdf') return probAt(s.m, N);
		const p = pmfAt(s.m, N);
		const outside = N < s.m.possibleFrom || N > s.m.guaranteedFrom;
		return { p, q: 1 - p, exact: outside ? 'zero' : null, ...(s.m.floor && { floor: s.m.floor }) };
	}
	const plotValue = (s: Series, N: number) => (mode === 'cdf' ? valueAt(s, N).p : pmfAt(s.m, N));

	// Direct labels: at most four series, at their 50% crossing (else 75% / 25%), skipping any that
	// would collide. The legend and tooltip carry the rest.
	const labels = $derived.by(() => {
		if (mode !== 'cdf' || visible.length > 4 || visible.length < 1) return [];
		const placed: { x0: number; x1: number; y: number }[] = [];
		const out: { s: Series; x: number; y: number }[] = [];
		for (const s of visible) {
			for (const level of [0.5, 0.75, 0.25]) {
				let N = s.m.possibleFrom;
				while (N < s.m.guaranteedFrom && s.m.cdf[N] < level) N++;
				if (N > xmax) continue;
				const lx = x(N) + 7;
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

	function nAt(clientX: number): number {
		const r = plot!.getBoundingClientRect();
		return Math.round(Math.min(xmax, Math.max(0, x.invert(clientX - r.left - M.left))));
	}

	function onMove(e: PointerEvent) {
		if (dragging) {
			onpreview(nAt(e.clientX));
			return;
		}
		hoverN = nAt(e.clientX);
	}

	function startDrag(e: PointerEvent) {
		if (!canDrag || e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		plot!.setPointerCapture(e.pointerId);
		dragging = true;
		dragMax = xmax;
		hoverN = null;
		onpreview(nAt(e.clientX));
	}

	function endDrag(e: PointerEvent) {
		if (!dragging) return;
		const n = nAt(e.clientX);
		dragging = false;
		dragMax = null;
		oncommit(n);
	}

	function onPlotKey(e: KeyboardEvent) {
		const step = e.shiftKey ? 10 : 1;
		const N = hoverN ?? budget ?? 0;
		if (e.key === 'ArrowRight' || e.key === 'ArrowUp') hoverN = Math.min(xmax, N + step);
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') hoverN = Math.max(0, N - step);
		else if (e.key === 'Home') hoverN = 0;
		else if (e.key === 'End') hoverN = xmax;
		else if (e.key === 'Escape') hoverN = null;
		else return;
		e.preventDefault();
	}

	function onHandleKey(e: KeyboardEvent) {
		if (budget === null) return;
		const deltas: Record<string, number> = {
			ArrowRight: 1,
			ArrowUp: 1,
			ArrowLeft: -1,
			ArrowDown: -1,
			PageUp: 10,
			PageDown: -10
		};
		let next: number;
		if (e.key in deltas) next = budget + deltas[e.key];
		else if (e.key === 'Home') next = 0;
		else if (e.key === 'End') next = xmax;
		else return;
		e.preventDefault();
		oncommit(Math.max(0, next));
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
					visible
						.map((s) => `${s.m.label} ${formatProb(valueAt(s, hoverN!), precision).text}`)
						.join(', ')
	);
	const summary = $derived(
		`Chance of reaching each milestone by number of ${u.many}, ${series.length} milestones, 0 to ${xmax} ${u.many}.`
	);
</script>

<figure class="space-y-3" aria-labelledby="curves-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="curves-title" class="text-base font-semibold">
			{mode === 'cdf'
				? 'Chance of reaching each milestone'
				: result.unit === 'fates'
					? 'Chance it takes exactly this many fates'
					: 'Chance of reaching it on exactly this pull'}
		</h2>
		<div class="flex flex-wrap gap-2">
			<Segmented
				legend="Curve"
				legendHidden
				size="sm"
				bind:value={mode}
				options={[
					{ value: 'cdf', label: 'Cumulative' },
					{ value: 'pmf', label: `Per ${u.one}` }
				]}
			/>
			<Segmented
				legend="Range"
				legendHidden
				size="sm"
				bind:value={range}
				options={[
					{ value: 'likely', label: 'Likely range', title: 'To the 99.9th percentile' },
					{ value: 'full', label: 'Full range', title: 'To the last guarantee' }
				]}
			/>
		</div>
	</div>

	{#if series.length > 1}
		<ul class="flex flex-wrap gap-x-3 gap-y-1 text-xs" aria-label="Legend: click to show or hide">
			{#each series as s (s.m.id)}
				<li>
					<button
						type="button"
						class="series inline-flex items-center gap-1.5 rounded px-1 py-0.5 hover:bg-sunken"
						class:opacity-40={hiddenIds.has(s.m.id)}
						style:--sl={s.color.light}
						style:--sd={s.color.dark}
						aria-pressed={!hiddenIds.has(s.m.id)}
						onclick={() => toggle(s.m.id)}
						onpointerenter={() => (emphasis = s.m.id)}
						onpointerleave={() => (emphasis = null)}
						onfocus={() => (emphasis = s.m.id)}
						onblur={() => (emphasis = null)}
					>
						<span class="h-0.5 w-3.5 rounded-full bg-(--s)" aria-hidden="true"></span>
						{s.m.label}
					</button>
				</li>
			{/each}
		</ul>
	{/if}

	<!-- Pointer input on the whole plot; the keyboard readout and the budget handle are separate
	     sliders on top of it, so neither control contains the other. -->
	<div
		class="relative transition-opacity select-none"
		class:opacity-60={stale}
		bind:clientWidth={width}
		bind:this={plot}
		role="presentation"
		style:touch-action="pan-y"
		onpointermove={onMove}
		onpointerleave={() => !dragging && (hoverN = null)}
		onpointerup={endDrag}
		onpointercancel={endDrag}
	>
		<p id="curves-summary" class="sr-only">
			{summary} Use the arrow keys to move along the curves; the table below lists every value.
		</p>
		<svg {width} height={H} class="block overflow-visible" aria-hidden="true">
			<g transform="translate({M.left},{M.top})">
				{#each yTicks as t (t)}
					<line x1={0} x2={iw} y1={y(t)} y2={y(t)} class="stroke-grid" stroke-width="1" />
					<text
						x={-8}
						y={y(t)}
						dy="0.32em"
						text-anchor="end"
						class="fill-muted text-[11px] tabular-nums">{pct(t)}</text
					>
				{/each}
				{#each xTicks as t (t)}
					<text
						x={x(t)}
						y={ih + 18}
						text-anchor="middle"
						class="fill-muted text-[11px] tabular-nums">{t.toLocaleString('en-US')}</text
					>
				{/each}
				<line x1={0} x2={iw} y1={ih} y2={ih} class="stroke-axis" stroke-width="1" />
				<text x={iw} y={ih + 32} text-anchor="end" class="fill-muted text-[11px]">{u.many}</text>

				{#each visible as s (s.m.id)}
					<g
						class="series transition-opacity"
						style:--sl={s.color.light}
						style:--sd={s.color.dark}
						opacity={emphasis && emphasis !== s.m.id ? 0.2 : 1}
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
							<!-- Impossible below this many pulls: a tick under the baseline. -->
							{#if s.m.possibleFrom <= xmax}
								<line
									x1={x(s.m.possibleFrom)}
									x2={x(s.m.possibleFrom)}
									y1={ih + 2}
									y2={ih + 7}
									style:stroke="var(--s)"
									stroke-width="2"
								/>
							{/if}
							<!-- Guaranteed from here: a ringed dot on the 100% line. -->
							{#if s.m.guaranteedFrom <= xmax}
								<circle
									cx={x(s.m.guaranteedFrom)}
									cy={y(1)}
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
					<g class="series" style:--sl={l.s.color.light} style:--sd={l.s.color.dark}>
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
							paint-order="stroke">{l.s.m.label}</text
						>
					</g>
				{/each}

				{#if budget !== null && budget <= xmax}
					<line
						x1={x(budget)}
						x2={x(budget)}
						y1={0}
						y2={ih}
						class="stroke-accent-ink"
						stroke-width="2"
					/>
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
						<circle
							class="series stroke-surface"
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
							style:fill="var(--s)"
							cx={x(hoverN)}
							cy={y(plotValue(s, hoverN))}
							r="4"
							stroke-width="2"
						/>
					{/each}
				{/if}
			</g>
		</svg>

		<div
			class="absolute inset-0 rounded-md"
			role="slider"
			aria-label="Read the curves at a number of {u.many}"
			aria-describedby="curves-summary"
			aria-valuemin={0}
			aria-valuemax={xmax}
			aria-valuenow={hoverN ?? 0}
			aria-valuetext={readout || 'No position selected'}
			tabindex="0"
			onkeydown={onPlotKey}
			onblur={() => (hoverN = null)}
		></div>

		{#if budget !== null && budget <= xmax}
			<!-- The budget handle: a wide hit strip along the line plus a labelled, focusable pill. -->
			<div
				class="absolute w-5 -translate-x-1/2 {canDrag ? 'cursor-ew-resize' : ''}"
				style:left="{M.left + x(budget)}px"
				style:top="{M.top}px"
				style:height="{ih}px"
				style:touch-action="none"
				onpointerdown={startDrag}
				aria-hidden="true"
			></div>
			<div
				class="absolute -translate-x-1/2 -translate-y-full rounded-full bg-accent-ink px-2 py-1 text-xs font-semibold text-surface tabular-nums shadow-sm {canDrag
					? 'cursor-ew-resize'
					: ''}"
				style:left="{M.left + x(budget)}px"
				style:top="{M.top + 2}px"
				style:touch-action="none"
				role="slider"
				tabindex={canDrag ? 0 : -1}
				aria-label="Budget in {u.many}"
				aria-valuemin={0}
				aria-valuemax={xmax}
				aria-valuenow={budget}
				aria-valuetext="{budget} {u.many}"
				aria-disabled={!canDrag}
				title={canDrag ? 'Drag to change the budget' : 'The budget comes from your currency'}
				onpointerdown={startDrag}
				onkeydown={onHandleKey}
			>
				{budget.toLocaleString('en-US')}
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
							<strong class="tabular-nums">{formatProb(valueAt(s, hoverN), precision).text}</strong>
							<span class="text-muted">{s.m.label}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>
	<p class="text-xs text-muted">
		{#if mode === 'cdf'}
			Ticks under the axis: possible from there. Dots on the 100% line: guaranteed from there.
		{:else if result.unit === 'fates'}
			The spikes are soft pity, moved to fewer fates by the Starglitter that pays for some pulls.
		{:else}
			The spikes are soft pity: a 5★ is likeliest 75–79 pulls (characters) or 64–67 pulls (weapons)
			after the previous one.
		{/if}
		{#if canDrag}Drag the gold budget line to explore; it is committed when you let go.{/if}
	</p>
</figure>
