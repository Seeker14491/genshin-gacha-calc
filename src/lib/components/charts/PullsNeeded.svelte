<script lang="ts">
	// Pulls needed (PLAN.md §4.3, item 3): per milestone, the range from possible to guaranteed, a
	// 25–75% box, 5–95% whiskers, the median (dot) and mean (tick), and the pulls for a chosen
	// confidence. Linear axis. In Starglitter mode, fates needed.
	// It shares its x frame with the curves above it (frame.ts), so each milestone's name and pulls
	// sit on a line above its row rather than in side columns. The gold line drags like the curves'
	// one, and clicking the dashed budget line goes back to the budget.
	// A tracked 4★'s copy milestone (a capped curve) may never reach a quantile within the plan's
	// pulls: that part runs, dashed, to the plan's end, and it has no mean.
	// A curve without a guarantee (a 4★ target's, §2.13) runs, dashed past 95%, to 99.9%, without the
	// tick that ends the others.
	// After a milestone assumed reached (PLAN.md §2.12, `after`), the pulls count from it.
	import { scaleLinear } from 'd3-scale';
	import {
		guaranteedText,
		neededText,
		neverReaches,
		pullsNeeded,
		quantileOf,
		unitWords,
		CONFIDENCE,
		type Series,
		type Unit
	} from '#lib/state/results.js';
	import Segmented from '../inputs/Segmented.svelte';
	import { axisDrag, FRAME, type DragHandlers } from './frame';

	let {
		series,
		unit,
		after = null,
		at,
		budget,
		xmax,
		confidence = $bindable(),
		highlight = $bindable(null),
		stale = false,
		drag,
		onback
	}: {
		series: Series[];
		unit: Unit;
		/** The milestone the pulls count from, assumed reached; null from the plan's start. */
		after?: string | null;
		/** The pull count the results read at (gold); the budget is dashed while it differs. */
		at: number | null;
		budget: number | null;
		/** The end of the x range, shared with the curves. */
		xmax: number;
		confidence: number;
		highlight?: string | null;
		stale?: boolean;
		drag: DragHandlers;
		onback: () => void;
	} = $props();
	const u = $derived(unitWords(unit));
	const uid = $props.id();

	let width = $state(560);
	let plot: HTMLDivElement | undefined = $state();
	let overBudget = $state(false);
	/** The row under the pointer here, which gets the tooltip; `highlight` fades the others. */
	let hover = $state<number | null>(null);
	const faded = (id: string) => highlight !== null && highlight !== id && rowIds.has(highlight);
	function point(i: number | null) {
		hover = i;
		highlight = i === null ? null : rows[i].s.m.id;
	}
	/** A row: its name and pulls on a line, then the plot band. */
	const ROW = 38;
	const LINE = 15;
	const M = { top: 0, bottom: 30, ...FRAME };
	const rows = $derived(
		series.map((s) => ({ s, n: pullsNeeded(s.m), c: quantileOf(s.m, confidence) }))
	);
	const rowIds = $derived(new Set(series.map((s) => s.m.id)));
	const iw = $derived(Math.max(120, width - M.left - M.right));
	const ih = $derived(rows.length * ROW);
	const x = $derived(scaleLinear().domain([0, xmax]).range([0, iw]));
	const ticks = $derived(x.ticks(Math.max(3, Math.floor(iw / 80))));
	const showBudget = $derived(budget !== null && budget !== at && budget <= xmax);
	const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-US'));
	const capped = $derived(series.some((s) => s.m.capped));
	const never = $derived(series.some((s) => s.m.guaranteedFrom === Infinity));
	/** The open-ended parts: from the last quantile reached to the plan's end. */
	const openFrom = (lo: number | null, hi: number | null) =>
		lo !== null && hi === null ? lo : null;
	const pctLabel = (c: number) => `${Math.round(c * 100)}%`;

	const axis = axisDrag(() => ({ plot: plot!, x, xmax, on: drag }));

	function back(e: PointerEvent) {
		if (e.button !== 0) return;
		e.preventDefault();
		e.stopPropagation();
		overBudget = false;
		onback();
	}
</script>

<figure class="space-y-3" aria-labelledby="needed-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="needed-title" class="text-base font-semibold">
			{u.title} needed{#if after}<span class="font-normal text-muted">
					{` after ${after}`}
				</span>{/if}
		</h2>
		<!-- At the right even when it wraps under the title: the caption says where it is. -->
		<div class="ml-auto">
			<Segmented
				legend="Confidence"
				size="sm"
				bind:value={confidence}
				options={CONFIDENCE.map((c) => ({ value: c, label: pctLabel(c) }))}
			/>
		</div>
	</div>
	<ul class="sr-only" aria-label="{u.title} for {pctLabel(confidence)} confidence">
		{#each rows as r (r.s.m.id)}
			<li>
				{r.s.m.label}:
				<strong>
					{r.c === null && neverReaches(r.s.m, confidence)
						? 'not within the plan’s pulls'
						: neededText(r.s.m, confidence, r.c)}
				</strong>
			</li>
		{/each}
	</ul>
	<div
		class="relative transition-opacity select-none"
		class:opacity-60={stale}
		bind:clientWidth={width}
		bind:this={plot}
		role="presentation"
		style:touch-action="pan-y"
		onpointermove={axis.move}
		onpointerup={axis.up}
		onpointercancel={axis.up}
		onlostpointercapture={axis.up}
	>
		<svg {width} height={ih + M.top + M.bottom} class="block" aria-hidden="true">
			<defs>
				<!-- Names stop short of the pulls at the right. -->
				<clipPath id="names-{uid}">
					<rect x={-M.left} y={0} width={Math.max(0, width - 52)} height={ih} />
				</clipPath>
			</defs>
			<g transform="translate({M.left},{M.top})">
				{#each ticks as t (t)}
					<line x1={x(t)} x2={x(t)} y1={0} y2={ih} class="stroke-grid" stroke-width="1" />
					<text
						x={x(t)}
						y={ih + 18}
						text-anchor="middle"
						class="fill-muted text-[11px] tabular-nums"
					>
						{fmt(t)}
					</text>
				{/each}
				<line x1={0} x2={iw} y1={ih} y2={ih} class="stroke-axis" stroke-width="1" />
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
				{#each rows as r, i (r.s.m.id)}
					{@const top = i * ROW}
					{@const cy = top + LINE + (ROW - LINE) / 2}
					{@const end = Math.min(r.n.drawnTo, xmax)}
					{@const open = r.n.guaranteedFrom === Infinity}
					{@const wOpen = openFrom(r.n.q05, r.n.q95)}
					{@const bOpen = openFrom(r.n.q25, r.n.q75)}
					<g
						class="series transition-opacity"
						style:--sl={r.s.color.light}
						style:--sd={r.s.color.dark}
						opacity={faded(r.s.m.id) ? 0.35 : 1}
					>
						<text
							x={-M.left}
							y={top + 11}
							clip-path="url(#names-{uid})"
							class="fill-ink stroke-surface text-[11px]"
							stroke-width="3"
							paint-order="stroke"
						>
							{r.s.m.label}
						</text>
						<text
							x={iw + M.right}
							y={top + 11}
							text-anchor="end"
							class="fill-ink stroke-surface text-[11px] font-semibold tabular-nums"
							stroke-width="3"
							paint-order="stroke"
						>
							{neededText(r.s.m, confidence, r.c)}
						</text>
						<!-- possible → guaranteed, or on, dashed, to 99.9% -->
						<line
							x1={x(r.n.possibleFrom)}
							x2={x(open ? (r.n.q95 ?? end) : end)}
							y1={cy}
							y2={cy}
							class="stroke-axis"
							stroke-width="1"
						/>
						{#if open}
							<line
								x1={x(r.n.q95 ?? end)}
								x2={x(end)}
								y1={cy}
								y2={cy}
								class="stroke-axis"
								stroke-width="1"
								stroke-dasharray="4 3"
							/>
						{:else}
							<line
								x1={x(end)}
								x2={x(end)}
								y1={cy - 4}
								y2={cy + 4}
								class="stroke-axis"
								stroke-width="1"
							/>
						{/if}
						<!-- 5–95% whisker, dashed to the plan's end if 95% is never reached -->
						{#if r.n.q05 !== null}
							<line
								x1={x(r.n.q05)}
								x2={x(r.n.q95 ?? end)}
								y1={cy}
								y2={cy}
								style:stroke="var(--s)"
								stroke-width="2"
								stroke-linecap="round"
								stroke-dasharray={wOpen !== null ? '4 3' : undefined}
							/>
						{/if}
						<!-- 25–75% box, open-ended in the same way -->
						{#if r.n.q25 !== null}
							<rect
								x={x(r.n.q25)}
								y={cy - 6}
								width={Math.max(2, x(r.n.q75 ?? end) - x(r.n.q25))}
								height="12"
								rx="4"
								style:fill="var(--s)"
								fill-opacity={bOpen !== null ? 0.15 : 0.35}
								style:stroke="var(--s)"
								stroke-width="1"
								stroke-dasharray={bOpen !== null ? '4 3' : undefined}
							/>
						{/if}
						<!-- mean tick -->
						{#if r.n.mean !== null}
							<line
								x1={x(r.n.mean)}
								x2={x(r.n.mean)}
								y1={cy - 8}
								y2={cy + 8}
								class="stroke-ink"
								stroke-width="2"
							/>
						{/if}
						<!-- median dot -->
						{#if r.n.median !== null}
							<circle
								cx={x(r.n.median)}
								{cy}
								r="4.5"
								style:fill="var(--s)"
								class="stroke-surface"
								stroke-width="2"
							/>
						{/if}
					</g>
					<rect
						x={-M.left}
						y={top}
						width={iw + M.left + M.right}
						height={ROW}
						fill="transparent"
						role="presentation"
						onpointerenter={() => point(i)}
						onpointerleave={() => point(null)}
					/>
				{/each}
			</g>
		</svg>

		{#if showBudget}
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
			></div>
		{/if}
		{#if at !== null && at <= xmax}
			<!-- The keyboard handle is the curves' pill; this strip is for the pointer. -->
			<div
				class="absolute w-5 -translate-x-1/2 cursor-ew-resize"
				style:left="{M.left + x(at)}px"
				style:top="{M.top}px"
				style:height="{ih}px"
				style:touch-action="none"
				title="Drag to see the results at other numbers of {u.many}"
				onpointerdown={(e) => {
					point(null);
					axis.down(e);
				}}
				aria-hidden="true"
			></div>
		{/if}

		{#if hover !== null}
			{@const r = rows[hover]}
			<div
				class="pointer-events-none absolute right-0 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
				style:top="{M.top + (hover + 1) * ROW}px"
				aria-hidden="true"
			>
				<p class="mb-1 font-semibold">{r.s.m.label}</p>
				<dl class="grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
					<dt class="text-muted">Possible from</dt>
					<dd class="text-right">{fmt(r.n.possibleFrom)}</dd>
					<dt class="text-muted">5% / 25%</dt>
					<dd class="text-right">
						{neededText(r.s.m, 0.05, r.n.q05)} / {neededText(r.s.m, 0.25, r.n.q25)}
					</dd>
					<dt class="text-muted">Median</dt>
					<dd class="text-right font-semibold">{neededText(r.s.m, 0.5, r.n.median)}</dd>
					{#if r.n.mean !== null}
						<dt class="text-muted">Mean</dt>
						<dd class="text-right">{r.n.mean.toFixed(1)}</dd>
					{/if}
					<dt class="text-muted">75% / 95%</dt>
					<dd class="text-right">
						{neededText(r.s.m, 0.75, r.n.q75)} / {neededText(r.s.m, 0.95, r.n.q95)}
					</dd>
					{#if !r.s.m.capped || r.n.guaranteedFrom < Infinity}
						<dt class="text-muted">{r.s.m.capped ? 'Pulls end at' : 'Guaranteed from'}</dt>
						<dd class="text-right">{guaranteedText(r.n.guaranteedFrom)}</dd>
					{/if}
				</dl>
			</div>
		{/if}
	</div>
	<p class="text-xs text-muted">
		{#if capped}
			Box: 25–75% of outcomes; whiskers: 5–95%; dot: median; thin line: possible to {never
				? '99.9%, dashed past 95%, or on to the edge where the plan’s pulls can end short of it'
				: 'the plan’s end'}.
			{#if !never}
				Dashed parts run to the plan’s end: that share of outcomes needs more pulls than the plan
				has.
			{/if}
			The numbers on the right: {u.many} for a {pctLabel(confidence)} chance (set the % at the top-right),
			or — if the plan’s pulls never give it.
		{:else}
			Box: 25–75% of outcomes; whiskers: 5–95%; dot: median; tick: mean; thin line: possible to
			guaranteed{never ? ', or dashed on to 99.9% where nothing is' : ''}. The numbers on the right: {u.many}
			for a {pctLabel(confidence)} chance (set the % at the top-right).
		{/if}
	</p>
</figure>
