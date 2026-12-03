<script lang="ts">
	// Visual diagram of the Capturing Radiance counter (0–3) for the Methodology page.
	// Shows how 50/50 wins, losses, and Capturing Radiance move the counter, with the win chance
	// at each counter drawn directly from the engine's model.
	import type { RadianceFacts } from '#lib/engine/methodology.js';
	import { RADIANCE } from '#lib/engine/model/params.js';

	let { radiance }: { radiance: RadianceFacts } = $props();

	const winPct = (c: number) => {
		const w = radiance.featured[c];
		if (w === 1) return '100%';
		if (c === 2) return `${(w * 100).toFixed(2)}%`;
		return `${(w * 100).toFixed(3)}%`;
	};

	// Node centers across a 680-wide canvas.
	const cx = [95, 255, 415, 575] as const;
	const cy = 114;
	const r = 41;
</script>

<figure class="space-y-2.5" aria-labelledby="radiance-diagram-title">
	<figcaption id="radiance-diagram-title" class="text-sm font-semibold">
		How the Capturing Radiance counter moves on each 50/50
	</figcaption>
	<!-- On a phone the diagram scrolls sideways: shrunk to fit, its labels would be unreadable. -->
	<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
	<div
		class="overflow-x-auto"
		role="region"
		aria-label="Capturing Radiance counter diagram"
		tabindex="0"
	>
		<svg
			viewBox="0 0 680 250"
			class="block h-auto w-full max-w-2xl min-w-[40rem]"
			role="img"
			aria-label="Diagram of the Capturing Radiance counter from 0 to 3. Counter 0 stays at 0 on a win and moves to 1 on a loss. Counter 1 moves down to 0 on a win and up to 2 on a loss. Counter 2 moves down to 1 on a win and up to 3 on a loss. Counter 3 always triggers Capturing Radiance and resets to 1. Triggering Radiance from any counter resets it to 1. Guaranteed 5-stars do not change the counter."
		>
			<defs>
				<marker
					id="rd-loss"
					viewBox="0 0 10 10"
					refX="8.5"
					refY="5"
					markerWidth="6.5"
					markerHeight="6.5"
					orient="auto-start-reverse"
				>
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="fill-danger" />
				</marker>
				<marker
					id="rd-win"
					viewBox="0 0 10 10"
					refX="8.5"
					refY="5"
					markerWidth="6.5"
					markerHeight="6.5"
					orient="auto-start-reverse"
				>
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="fill-ok" />
				</marker>
				<marker
					id="rd-rad"
					viewBox="0 0 10 10"
					refX="8.5"
					refY="5"
					markerWidth="6.5"
					markerHeight="6.5"
					orient="auto-start-reverse"
				>
					<path d="M 1 1.5 L 8.5 5 L 1 8.5 z" class="fill-accent-ink" />
				</marker>
			</defs>

			<!-- Top arcs: losing a 50/50 moves the counter up (+1) -->
			{#each [0, 1, 2] as i (i)}
				{@const x1 = cx[i] + 25}
				{@const x2 = cx[i + 1] - 25}
				{@const mx = (x1 + x2) / 2}
				<path
					d="M {x1} {cy - 33} Q {mx} {cy - 82} {x2} {cy - 33}"
					fill="none"
					class="stroke-danger"
					stroke-width="2"
					marker-end="url(#rd-loss)"
				/>
				<text x={mx} y={cy - 65} text-anchor="middle" class="fill-danger text-[11px] font-medium">
					lose 50/50
				</text>
			{/each}

			<!-- Bottom arcs: winning a 50/50 moves the counter down (−1) -->
			{#each [1, 2] as i (i)}
				{@const x1 = cx[i] - 25}
				{@const x2 = cx[i - 1] + 25}
				{@const mx = (x1 + x2) / 2}
				<path
					d="M {x1} {cy + 33} Q {mx} {cy + 78} {x2} {cy + 33}"
					fill="none"
					class="stroke-ok"
					stroke-width="2"
					marker-end="url(#rd-win)"
				/>
				<text x={mx} y={cy + 70} text-anchor="middle" class="fill-ok text-[11px] font-medium">
					win 50/50
				</text>
			{/each}

			<!-- Self-loop at counter 0 for a 50/50 win -->
			<path
				d="M {cx[0] - 28} {cy + 32} C {cx[0] - 66} {cy + 76}, {cx[0] + 6} {cy + 84}, {cx[0] -
					6} {cy + 43}"
				fill="none"
				class="stroke-ok"
				stroke-width="2"
				marker-end="url(#rd-win)"
			/>
			<text x={cx[0] - 24} y={cy + 88} text-anchor="middle" class="fill-ok text-[11px] font-medium">
				win (stays 0)
			</text>

			<!-- Sweeping bottom arc: counter 3 -> guaranteed Capturing Radiance -> resets cleanly to bottom of counter 1 -->
			<path
				d="M {cx[3]} {cy + r + 2} C {cx[3]} {cy + 118}, {cx[1]} {cy + 118}, {cx[1]} {cy + r + 5}"
				fill="none"
				class="stroke-accent-ink"
				stroke-width="2.25"
				stroke-dasharray="5 3"
				marker-end="url(#rd-rad)"
			/>
			<text
				x={(cx[1] + cx[3]) / 2}
				y={cy + 123}
				text-anchor="middle"
				class="fill-accent-ink text-[11px] font-semibold"
			>
				guaranteed Capturing Radiance → resets to 1
			</text>

			<!-- Counter nodes -->
			{#each [0, 1, 2, 3] as c (c)}
				{@const isCertain = c === RADIANCE.certainAt}
				{@const isStart = c === RADIANCE.counterAtV5}
				<g transform="translate({cx[c]},{cy})">
					<circle
						{r}
						class={isCertain ? 'fill-accent-soft stroke-accent-ink' : 'fill-surface stroke-line'}
						stroke-width={isCertain ? 2.25 : 1.75}
					/>
					<text y="-14" text-anchor="middle" class="fill-muted text-[10px] font-medium">
						Counter
					</text>
					<text y="6" text-anchor="middle" class="fill-ink text-[18px] font-bold tabular-nums">
						{c}
					</text>
					<text
						y="21"
						text-anchor="middle"
						class="text-[9.5px] font-medium tabular-nums {isCertain
							? 'fill-accent-ink'
							: 'fill-muted'}"
					>
						{winPct(c)}
					</text>
					{#if isStart}
						<text y={-r - 48} text-anchor="middle" class="fill-muted text-[10px]">
							started here in v5.0
						</text>
						<line
							x1="0"
							y1={-r - 42}
							x2="0"
							y2={-r - 6}
							class="stroke-axis"
							stroke-width="1"
							stroke-dasharray="2 2"
						/>
					{/if}
				</g>
			{/each}
		</svg>
	</div>
	<p class="text-xs text-muted">
		Numbers inside each circle show the total chance of getting the featured 5★ on a 50/50 (regular
		win plus Radiance). Triggering Radiance at any counter resets it to 1; winning a guaranteed 5★
		leaves the counter unchanged.
	</p>
</figure>
