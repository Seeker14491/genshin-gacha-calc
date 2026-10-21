<script lang="ts">
	// Pulls needed (PLAN.md §4.3, item 3): per milestone, the range from possible to guaranteed, a
	// 25–75% box, 5–95% whiskers, the median (dot) and mean (tick), and the pulls for a chosen
	// confidence. Linear axis. In Starglitter mode, fates needed.
	import { scaleLinear } from 'd3-scale';
	import {
		pullsNeeded,
		quantileOf,
		unitWords,
		CONFIDENCE,
		type Series,
		type Unit
	} from '#lib/state/results.js';
	import Segmented from '../inputs/Segmented.svelte';

	let {
		series,
		unit,
		budget,
		confidence = $bindable(),
		stale = false
	}: {
		series: Series[];
		unit: Unit;
		budget: number | null;
		confidence: number;
		stale?: boolean;
	} = $props();
	const u = $derived(unitWords(unit));

	let width = $state(560);
	let hover = $state<number | null>(null);
	const ROW = 30;
	const M = { top: 6, right: 16, bottom: 30, left: 8 };
	const rows = $derived(
		series.map((s) => ({ s, n: pullsNeeded(s.m), c: quantileOf(s.m, confidence) }))
	);
	const xmax = $derived(Math.max(10, budget ?? 0, ...rows.map((r) => r.n.guaranteedFrom)));
	const iw = $derived(Math.max(120, width - M.left - M.right));
	const ih = $derived(rows.length * ROW);
	const x = $derived(scaleLinear().domain([0, xmax]).range([0, iw]).nice());
	const ticks = $derived(x.ticks(Math.max(3, Math.floor(iw / 80))));
	const fmt = (n: number) => n.toLocaleString('en-US');
	const pctLabel = (c: number) => `${Math.round(c * 100)}%`;
</script>

<figure class="space-y-3" aria-labelledby="needed-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="needed-title" class="text-base font-semibold">{u.title} needed</h2>
		<Segmented
			legend="Confidence"
			size="sm"
			bind:value={confidence}
			options={CONFIDENCE.map((c) => ({ value: c, label: pctLabel(c) }))}
		/>
	</div>
	<div
		class="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)_auto] items-start gap-x-3"
		class:opacity-60={stale}
	>
		<ul class="text-xs" style:padding-top="{M.top}px" aria-hidden="true">
			{#each rows as r (r.s.m.id)}
				<li class="flex items-center truncate" style:height="{ROW}px">{r.s.m.label}</li>
			{/each}
		</ul>
		<div class="relative min-w-0" bind:clientWidth={width}>
			<svg {width} height={ih + M.top + M.bottom} class="block" aria-hidden="true">
				<g transform="translate({M.left},{M.top})">
					{#each ticks as t (t)}
						<line x1={x(t)} x2={x(t)} y1={0} y2={ih} class="stroke-grid" stroke-width="1" />
						<text
							x={x(t)}
							y={ih + 18}
							text-anchor="middle"
							class="fill-muted text-[11px] tabular-nums">{fmt(t)}</text
						>
					{/each}
					<line x1={0} x2={iw} y1={ih} y2={ih} class="stroke-axis" stroke-width="1" />
					{#if budget !== null}
						<line
							x1={x(budget)}
							x2={x(budget)}
							y1={0}
							y2={ih}
							class="stroke-accent-ink"
							stroke-width="2"
						/>
					{/if}
					{#each rows as r, i (r.s.m.id)}
						{@const cy = i * ROW + ROW / 2}
						<g
							class="series"
							style:--sl={r.s.color.light}
							style:--sd={r.s.color.dark}
							opacity={hover !== null && hover !== i ? 0.35 : 1}
						>
							<!-- possible → guaranteed -->
							<line
								x1={x(r.n.possibleFrom)}
								x2={x(r.n.guaranteedFrom)}
								y1={cy}
								y2={cy}
								class="stroke-axis"
								stroke-width="1"
							/>
							<line
								x1={x(r.n.guaranteedFrom)}
								x2={x(r.n.guaranteedFrom)}
								y1={cy - 4}
								y2={cy + 4}
								class="stroke-axis"
								stroke-width="1"
							/>
							<!-- 5–95% whisker -->
							<line
								x1={x(r.n.q05)}
								x2={x(r.n.q95)}
								y1={cy}
								y2={cy}
								style:stroke="var(--s)"
								stroke-width="2"
								stroke-linecap="round"
							/>
							<!-- 25–75% box -->
							<rect
								x={x(r.n.q25)}
								y={cy - 6}
								width={Math.max(2, x(r.n.q75) - x(r.n.q25))}
								height="12"
								rx="4"
								style:fill="var(--s)"
								fill-opacity="0.35"
								style:stroke="var(--s)"
								stroke-width="1"
							/>
							<!-- mean tick -->
							<line
								x1={x(r.n.mean)}
								x2={x(r.n.mean)}
								y1={cy - 8}
								y2={cy + 8}
								class="stroke-ink"
								stroke-width="2"
							/>
							<!-- median dot -->
							<circle
								cx={x(r.n.median)}
								{cy}
								r="4.5"
								style:fill="var(--s)"
								class="stroke-surface"
								stroke-width="2"
							/>
						</g>
						<rect
							x={-M.left}
							y={i * ROW}
							width={iw + M.left + M.right}
							height={ROW}
							fill="transparent"
							role="presentation"
							onpointerenter={() => (hover = i)}
							onpointerleave={() => (hover = null)}
						/>
					{/each}
				</g>
			</svg>
			{#if hover !== null}
				{@const r = rows[hover]}
				<div
					class="pointer-events-none absolute right-0 z-10 rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg"
					style:top="{M.top + (hover + 1) * ROW}px"
				>
					<p class="mb-1 font-semibold">{r.s.m.label}</p>
					<dl class="grid grid-cols-[auto_auto] gap-x-3 tabular-nums">
						<dt class="text-muted">Possible from</dt>
						<dd class="text-right">{fmt(r.n.possibleFrom)}</dd>
						<dt class="text-muted">5% / 25%</dt>
						<dd class="text-right">{fmt(r.n.q05)} / {fmt(r.n.q25)}</dd>
						<dt class="text-muted">Median</dt>
						<dd class="text-right font-semibold">{fmt(r.n.median)}</dd>
						<dt class="text-muted">Mean</dt>
						<dd class="text-right">{r.n.mean.toFixed(1)}</dd>
						<dt class="text-muted">75% / 95%</dt>
						<dd class="text-right">{fmt(r.n.q75)} / {fmt(r.n.q95)}</dd>
						<dt class="text-muted">Guaranteed from</dt>
						<dd class="text-right">{fmt(r.n.guaranteedFrom)}</dd>
					</dl>
				</div>
			{/if}
		</div>
		<ul
			class="text-right text-xs"
			style:padding-top="{M.top}px"
			aria-label="{u.title} for {pctLabel(confidence)} confidence"
		>
			{#each rows as r (r.s.m.id)}
				<li class="flex items-center justify-end gap-1" style:height="{ROW}px">
					<span class="sr-only">{r.s.m.label}:</span>
					<strong class="tabular-nums">{fmt(r.c)}</strong>
				</li>
			{/each}
		</ul>
	</div>
	<p class="text-xs text-muted">
		Box: 25–75% of outcomes; whiskers: 5–95%; dot: median; tick: mean; thin line: possible to
		guaranteed. Right column: {u.many} for a {pctLabel(confidence)} chance.
	</p>
</figure>
