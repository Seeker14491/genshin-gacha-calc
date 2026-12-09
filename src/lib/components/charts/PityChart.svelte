<script lang="ts">
	// The 5★ pity model on the Methodology page (PLAN.md §1.1): the rate on each pull since the last
	// 5★, or the chance the 5★ comes on that pull, for both banners. Linear axes; the readout and the
	// table give the exact values.
	import { scaleLinear } from 'd3-scale';
	import { line } from 'd3-shape';
	import { innerWidth } from 'svelte/reactivity/window';
	import { sci } from '#lib/engine/index.js';
	import type { PityFacts } from '#lib/engine/methodology.js';
	import Segmented from '../inputs/Segmented.svelte';
	import { SLOTS } from './palette';

	let { character, weapon }: { character: PityFacts; weapon: PityFacts } = $props();

	const series = $derived([
		{ id: 'character', label: 'Character Event', facts: character, color: SLOTS[0], side: 1 },
		{ id: 'weapon', label: 'Weapon Event', facts: weapon, color: SLOTS[1], side: -1 }
	]);
	let mode = $state<'rate' | 'when'>('rate');
	let width = $state(560);
	let hoverK = $state<number | null>(null);
	let plot: HTMLDivElement | undefined = $state();

	const H = 260;
	const M = { top: 12, right: 16, bottom: 40, left: 50 };
	const iw = $derived(Math.max(120, width - M.left - M.right));
	const ih = H - M.top - M.bottom;
	const kMax = $derived(Math.max(character.certainAt, weapon.certainAt));

	/** Value of a series at pull k since the last 5★, or null past its last possible pull. */
	function valueAt(f: PityFacts, k: number): number | null {
		if (k < 1 || k > f.certainAt) return null;
		return mode === 'rate' ? f.rates[k - 1] : f.interval.p[k - f.interval.start];
	}

	const yMax = $derived(
		mode === 'rate' ? 1 : Math.max(...series.map((s) => Math.max(...s.facts.interval.p))) * 1.1
	);
	const x = $derived(scaleLinear().domain([1, kMax]).range([0, iw]));
	const y = $derived(scaleLinear().domain([0, yMax]).range([ih, 0]));
	const xTicks = $derived([1, ...x.ticks(Math.max(3, Math.floor(iw / 70))).filter((t) => t > 5)]);
	const yTicks = $derived(mode === 'rate' ? [0, 0.25, 0.5, 0.75, 1] : y.ticks(4));
	const fmt = (v: number) => `${(v * 100).toFixed(mode === 'rate' ? 1 : 2)}%`;
	/** Table cells: four decimals, or scientific notation once that would hide the value. */
	const exact = (v: number) =>
		v >= 1e-6 ? `${(v * 100).toFixed(4)}%` : `${sci(v * 100, 3)}\u202f%`;

	function path(f: PityFacts): string {
		const pts: [number, number][] = [];
		for (let k = 1; k <= f.certainAt; k++) pts.push([x(k), y(valueAt(f, k)!)]);
		return line()(pts) ?? '';
	}

	/** Each direct label's rendered width, once measured. */
	let labelWidths = $state<Record<string, number>>({});
	const measure = (id: string) => (el: SVGTextElement) => {
		labelWidths[id] = el.getComputedTextLength();
	};
	/** The window's width without a scrollbar, read again on each resize; undefined on the server. */
	const viewport = $derived(
		innerWidth.current === undefined ? undefined : document.documentElement.clientWidth
	);
	// Direct labels where the curves are furthest apart: the 50% crossing of the rate, or the peak of
	// "when it comes"; the weapon label sits left of its point and the character label right. Both
	// points are near one height, so a label can't take the other side. When one would run past the
	// window's edge, as on a phone, there are none: the legend above names the curves.
	const labels = $derived.by(() => {
		const out = series.map((s) => {
			let k = 1;
			if (mode === 'rate') while (k < s.facts.certainAt && s.facts.rates[k - 1] < 0.5) k++;
			else {
				const p = s.facts.interval.p;
				k = s.facts.interval.start + p.indexOf(Math.max(...p));
			}
			return { s, px: x(k), py: y(valueAt(s.facts, k)!) };
		});
		if (!plot || viewport === undefined) return out;
		const left = plot.getBoundingClientRect().left + M.left;
		const fit = out.every(({ s, px }) => {
			const w = 9 + (labelWidths[s.id] ?? 0);
			return s.side > 0 ? left + px + w <= viewport : left + px - w >= 0;
		});
		return fit ? out : [];
	});

	function kAt(clientX: number): number {
		const r = plot!.getBoundingClientRect();
		return Math.round(Math.min(kMax, Math.max(1, x.invert(clientX - r.left - M.left))));
	}

	function onKey(e: KeyboardEvent) {
		const step = e.shiftKey ? 10 : 1;
		const k = hoverK ?? character.softStart;
		if (e.key === 'ArrowRight' || e.key === 'ArrowUp') hoverK = Math.min(kMax, k + step);
		else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') hoverK = Math.max(1, k - step);
		else if (e.key === 'Home') hoverK = 1;
		else if (e.key === 'End') hoverK = kMax;
		else if (e.key === 'Escape') hoverK = null;
		else return;
		e.preventDefault();
	}

	const shown = (v: number | null) => (v === null ? 'not reachable' : fmt(v));
	const readout = $derived(
		hoverK === null
			? 'No position selected'
			: `Pull ${hoverK} since the last 5★: ` +
					series.map((s) => `${s.label} ${shown(valueAt(s.facts, hoverK!))}`).join(', ')
	);
	const tipLeft = $derived(hoverK === null ? 0 : M.left + x(hoverK));
	const tipOnLeft = $derived(tipLeft > M.left + iw / 2);
	let tipWidth = $state(0);
	// Beside the pull, on the side with more room (its right edge there on the left), and kept inside
	// the plot where neither side has enough.
	const tipX = $derived(
		tipOnLeft
			? Math.max(tipLeft - 12, tipWidth)
			: Math.max(0, Math.min(tipLeft + 12, width - tipWidth))
	);
</script>

<figure class="space-y-3" aria-labelledby="pity-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h3 id="pity-title" class="font-semibold">
			{mode === 'rate'
				? 'Chance of a 5★ on each pull since the last one'
				: 'Chance the next 5★ comes on exactly this pull'}
		</h3>
		<Segmented
			legend="Curve"
			legendHidden
			bind:value={mode}
			options={[
				{ value: 'rate', label: 'Rate per pull' },
				{ value: 'when', label: 'When it comes' }
			]}
		/>
	</div>

	<ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm" aria-label="Legend">
		{#each series as s (s.id)}
			<li
				class="series inline-flex items-center gap-1.5"
				style:--sl={s.color.light}
				style:--sd={s.color.dark}
			>
				<span class="h-0.5 w-4 rounded-full bg-(--s)" aria-hidden="true"></span>
				{s.label}
			</li>
		{/each}
	</ul>

	<div
		class="relative select-none"
		bind:clientWidth={width}
		bind:this={plot}
		role="slider"
		aria-label="Read the curves at a pull since the last 5★"
		aria-valuemin={1}
		aria-valuemax={kMax}
		aria-valuenow={hoverK ?? character.softStart}
		aria-valuetext={readout}
		tabindex="0"
		style:touch-action="pan-y"
		onpointermove={(e) => (hoverK = kAt(e.clientX))}
		onpointerleave={() => (hoverK = null)}
		onkeydown={onKey}
		onblur={() => (hoverK = null)}
	>
		<svg {width} height={H} class="block overflow-visible" aria-hidden="true">
			<g transform="translate({M.left},{M.top})">
				{#each yTicks as t (t)}
					<line x1={0} x2={iw} y1={y(t)} y2={y(t)} class="stroke-grid" stroke-width="1" />
					<text
						x={-8}
						y={y(t)}
						dy="0.32em"
						text-anchor="end"
						class="fill-muted text-xs tabular-nums"
					>
						{mode === 'rate' ? `${t * 100}%` : `${+(t * 100).toPrecision(2)}%`}
					</text>
				{/each}
				{#each xTicks as t (t)}
					<text x={x(t)} y={ih + 20} text-anchor="middle" class="fill-muted text-xs tabular-nums">
						{t}
					</text>
				{/each}
				<line x1={0} x2={iw} y1={ih} y2={ih} class="stroke-axis" stroke-width="1" />
				<text x={iw} y={ih + 37} text-anchor="end" class="fill-muted text-xs">
					pulls since the last 5★
				</text>

				{#each series as s (s.id)}
					<path
						class="series"
						style:--sl={s.color.light}
						style:--sd={s.color.dark}
						d={path(s.facts)}
						fill="none"
						style:stroke="var(--s)"
						stroke-width="2"
						stroke-linejoin="round"
						stroke-linecap="round"
					/>
				{/each}

				{#if hoverK === null}
					{#each labels as l (l.s.id)}
						<g class="series" style:--sl={l.s.color.light} style:--sd={l.s.color.dark}>
							<circle
								cx={l.px}
								cy={l.py}
								r="4"
								style:fill="var(--s)"
								class="stroke-surface"
								stroke-width="2"
							/>
							<text
								{@attach measure(l.s.id)}
								x={l.px + 9 * l.s.side}
								y={l.py}
								dy="0.32em"
								text-anchor={l.s.side > 0 ? 'start' : 'end'}
								class="fill-ink stroke-surface text-[13px] font-medium"
								stroke-width="3"
								paint-order="stroke"
							>
								{l.s.label}
							</text>
						</g>
					{/each}
				{:else}
					<line
						x1={x(hoverK)}
						x2={x(hoverK)}
						y1={0}
						y2={ih}
						class="stroke-muted"
						stroke-width="1"
					/>
					{#each series as s (s.id)}
						{@const v = valueAt(s.facts, hoverK)}
						{#if v !== null}
							<circle
								class="series stroke-surface"
								style:--sl={s.color.light}
								style:--sd={s.color.dark}
								style:fill="var(--s)"
								cx={x(hoverK)}
								cy={y(v)}
								r="4"
								stroke-width="2"
							/>
						{/if}
					{/each}
				{/if}
			</g>
		</svg>

		{#if hoverK !== null}
			<div
				class="pointer-events-none absolute z-10 w-max min-w-48 rounded-lg border border-line bg-surface px-3 py-2 text-sm shadow-lg"
				bind:offsetWidth={tipWidth}
				style:left="{tipX}px"
				style:top="{M.top}px"
				style:transform={tipOnLeft ? 'translateX(-100%)' : undefined}
				aria-hidden="true"
			>
				<p class="mb-1 font-semibold tabular-nums">Pull {hoverK} since the last 5★</p>
				<ul class="space-y-0.5">
					{#each series as s (s.id)}
						{@const v = valueAt(s.facts, hoverK)}
						<li
							class="series flex items-center gap-2"
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
						>
							<span class="h-0.5 w-3 shrink-0 rounded-full bg-(--s)"></span>
							<strong class="tabular-nums">{v === null ? '—' : fmt(v)}</strong>
							<span class="text-muted">{s.label}</span>
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</div>

	<details class="text-sm">
		<summary class="cursor-pointer font-medium">Every pull as a table</summary>
		<!-- Scrolls, so it takes focus for keyboard scrolling (WCAG 2.1.1). -->
		<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
		<div
			class="mt-2 max-h-80 overflow-auto rounded-md border border-line"
			role="region"
			aria-label="5★ rate and chance on every pull"
			tabindex="0"
		>
			<table class="w-full text-right tabular-nums">
				<thead class="sticky top-0 bg-sunken text-muted">
					<tr>
						<th scope="col" class="px-2.5 py-1.5 text-left font-medium">Pull since the last 5★</th>
						<th scope="col" class="px-2.5 py-1.5 font-medium">Character: rate</th>
						<th scope="col" class="px-2.5 py-1.5 font-medium">Character: 5★ comes here</th>
						<th scope="col" class="px-2.5 py-1.5 font-medium">Weapon: rate</th>
						<th scope="col" class="px-2.5 py-1.5 font-medium">Weapon: 5★ comes here</th>
					</tr>
				</thead>
				<tbody>
					{#each { length: kMax }, i (i)}
						{@const k = i + 1}
						<tr class="border-t border-line">
							<th scope="row" class="px-2.5 py-1 text-left font-normal">{k}</th>
							{#each [character, weapon] as f, j (j)}
								<td class="px-2.5 py-1">
									{k <= f.certainAt ? `${(f.rates[k - 1] * 100).toFixed(1)}%` : '—'}
								</td>
								<td class="px-2.5 py-1">
									{k <= f.certainAt ? exact(f.interval.p[k - f.interval.start]) : '—'}
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
</figure>
