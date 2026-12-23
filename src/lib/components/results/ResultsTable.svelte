<script lang="ts">
	// Results table (PLAN.md §4.3, item 4): the accessible twin of the charts, in milestone order,
	// with copy-as-text (tab-separated, so it pastes into a spreadsheet). The `copies` variant lists
	// tracked 4★s' copy milestones (§2.11), with their chance by the plan's end in place of a
	// guarantee and no mean, then their expected copies in a table of their own, copied with it. In
	// Starglitter mode the budget is in fates, so it gives the plan-end values only. While newer
	// results are on their way (`pending`) it dims, and copying waits for them.
	// With a milestone assumed reached (PLAN.md §2.12) it lists the milestones after it: given it
	// within the same count, with no pulls needed (they are no distribution), or in pulls after it.
	import { formatProb, type Precision } from '#lib/engine/index.js';
	import {
		formatCopies,
		guaranteedText,
		neededText,
		NEVER_WHY,
		planEndText,
		tableRows,
		unitWords,
		type Assumption,
		type FourStarRow,
		type Series,
		type TableRow,
		type Unit
	} from '#lib/state/results.js';
	import ScrollTable from '../ScrollTable.svelte';

	let {
		variant = 'objectives',
		series,
		assumption = null,
		unit,
		at,
		confidence,
		precision,
		fourStars = [],
		empty = '',
		pending = false,
		highlight = $bindable(null)
	}: {
		variant?: 'objectives' | 'copies';
		series: Series[];
		assumption?: Assumption | null;
		unit: Unit;
		/** The pull count the results read at. */
		at: number | null;
		confidence: number;
		precision: Precision;
		fourStars?: FourStarRow[];
		/** Said in place of the milestone table when it has no rows. */
		empty?: string;
		/** Its rows are the previous results', newer ones being on their way. */
		pending?: boolean;
		highlight?: string | null;
	} = $props();

	type Key =
		'milestone' | 'budget' | 'end' | 'possible' | 'median' | 'mean' | 'conf' | 'guaranteed';
	let copied = $state<'yes' | 'no' | null>(null);
	const uid = $props.id();

	const colorOf = $derived(new Map(series.map((s) => [s.m.id, s.color])));
	const confLabel = $derived(`${Math.round(confidence * 100)}%`);
	const rows = $derived(
		tableRows(
			series.map((s) => s.m),
			at,
			confidence
		)
	);
	const ALL: Record<Key, { label: () => string; numeric: boolean }> = {
		milestone: { label: () => 'Milestone', numeric: false },
		// Under an assumption the header names it, so a copied table still says what it reads.
		budget: {
			label: () => {
				const head = `At ${at ?? '—'} ${unitWords(unit).many}`;
				if (!assumption) return head;
				const k = assumption.k.label;
				return assumption.mode === 'after' ? `${head} after ${k}` : `${head}, given ${k}`;
			},
			numeric: true
		},
		end: { label: () => 'By plan end', numeric: true },
		possible: { label: () => 'Possible from', numeric: true },
		median: { label: () => 'Median', numeric: true },
		mean: { label: () => 'Mean', numeric: true },
		conf: { label: () => `${confLabel} by`, numeric: true },
		guaranteed: { label: () => 'Guaranteed from', numeric: true }
	};
	const keys = $derived<Key[]>(
		variant === 'objectives'
			? assumption?.mode === 'same'
				? ['milestone', 'budget', 'possible', 'guaranteed']
				: ['milestone', 'budget', 'possible', 'median', 'mean', 'conf', 'guaranteed']
			: unit === 'pulls'
				? ['milestone', 'budget', 'end', 'possible', 'median', 'conf']
				: ['milestone', 'end']
	);
	const columns = $derived(keys.map((key) => ({ key, ...ALL[key] })));
	const fmt = (n: number | null) => (n === null ? '—' : n.toLocaleString('en-US'));
	const cell = (r: TableRow, k: Key): string =>
		({
			milestone: () => r.m.label,
			budget: () => (r.atBudget ? formatProb(r.atBudget, precision).text : '—'),
			end: () => planEndText(r.m, precision),
			possible: () => fmt(r.needed.possibleFrom),
			median: () => neededText(r.m, 0.5, r.needed.median),
			mean: () => r.needed.mean?.toFixed(1) ?? '—',
			conf: () => neededText(r.m, confidence, r.atConfidence),
			guaranteed: () => guaranteedText(r.needed.guaranteedFrom)
		})[k]();
	const why = (r: TableRow, k: Key) =>
		k === 'guaranteed' && r.m.guaranteedFrom === Infinity ? NEVER_WHY : undefined;

	/** Copies within the count read at show in pulls mode only (Starglitter mode's is in fates). */
	const fourStarColumns = $derived([
		'4★',
		...(unit === 'pulls' ? [`At ${at ?? '—'} pulls`] : []),
		'By plan end'
	]);
	const fourStarCells = (r: FourStarRow) => [
		r.name,
		...(unit === 'pulls' ? [r.within === null ? '—' : formatCopies(r.within, r.withinOver)] : []),
		r.total === null ? '—' : formatCopies(r.total, r.totalOver)
	];

	async function copy() {
		const lines = [
			columns.map((c) => c.label()).join('\t'),
			...rows.map((r) => columns.map((c) => cell(r, c.key)).join('\t'))
		];
		if (fourStars.length)
			lines.push(
				'',
				`${fourStarColumns.join('\t')}`,
				...fourStars.map((r) => fourStarCells(r).join('\t'))
			);
		const text = lines.join('\n');
		try {
			await navigator.clipboard.writeText(text);
			copied = 'yes';
		} catch {
			copied = 'no';
		}
		setTimeout(() => (copied = null), 2000);
	}
</script>

<section
	class="space-y-2 transition-opacity"
	class:opacity-70={pending}
	aria-busy={pending}
	aria-labelledby="table-title-{uid}"
>
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="table-title-{uid}" class="text-base font-semibold">
			{variant === 'copies'
				? 'All 4★ milestones'
				: assumption
					? `Milestones ${assumption.mode === 'same' ? 'given' : 'after'} ${assumption.k.label}`
					: 'All milestones'}
		</h2>
		<div class="flex items-center gap-2">
			{#if pending}<span class="text-xs text-muted">Updating…</span>{/if}
			<span class="text-xs text-muted" aria-live="polite">
				{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : ''}
			</span>
			<button type="button" class="btn px-2 py-1 text-xs" disabled={pending} onclick={copy}>
				Copy as text
			</button>
		</div>
	</div>
	{#if !rows.length}
		<p class="text-sm text-muted">{empty}</p>
	{:else}
		<ScrollTable
			label={variant === 'copies' ? '4★ milestone table' : 'Milestone table'}
			class="overflow-x-auto rounded-lg border border-line"
		>
			<table class="w-full text-sm {keys.length > 2 ? 'min-w-[34rem]' : ''}">
				<thead class="bg-sunken text-xs text-muted">
					<tr>
						{#each columns as c (c.key)}
							<th
								scope="col"
								class="px-2 py-1.5 font-medium {c.numeric ? 'text-right' : 'text-left'}"
							>
								{c.label()}
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each rows as r (r.m.id)}
						{@const color = colorOf.get(r.m.id)!}
						<tr
							class="border-t border-line"
							class:bg-sunken={highlight === r.m.id}
							onpointerenter={() => (highlight = r.m.id)}
							onpointerleave={() => (highlight = null)}
						>
							{#each columns as c (c.key)}
								{#if c.key === 'milestone'}
									<th
										scope="row"
										class="series px-2 py-1.5 text-left font-medium"
										style:--sl={color.light}
										style:--sd={color.dark}
									>
										<span
											class="mr-1.5 inline-block size-2 rounded-full bg-(--s)"
											aria-hidden="true"
										></span>{r.m.label}
									</th>
								{:else}
									<td
										class="px-2 py-1.5 text-right tabular-nums"
										class:font-semibold={c.key === 'budget'}
										title={why(r, c.key)}
									>
										{cell(r, c.key)}
									</td>
								{/if}
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</ScrollTable>
	{/if}
	{#if fourStars.length}
		<h3 id="four-star-table-{uid}" class="pt-2 text-sm font-semibold">Expected copies</h3>
		<div class="overflow-hidden rounded-lg border border-line">
			<table class="w-full text-sm" aria-labelledby="four-star-table-{uid}">
				<thead class="bg-sunken text-xs text-muted">
					<tr>
						{#each fourStarColumns as c, i (c)}
							<th scope="col" class="px-2 py-1.5 font-medium {i ? 'text-right' : 'text-left'}">
								{c}
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each fourStars as r (r.id)}
						<tr class="border-t border-line">
							{#each fourStarCells(r) as c, i (i)}
								{#if i === 0}
									<th scope="row" class="px-2 py-1.5 text-left font-medium">{c}</th>
								{:else}
									<td class="px-2 py-1.5 text-right tabular-nums">{c}</td>
								{/if}
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
</section>
