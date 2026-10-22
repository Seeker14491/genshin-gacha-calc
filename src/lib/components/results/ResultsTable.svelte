<script lang="ts">
	// Results table (PLAN.md §4.3, item 4): the accessible twin of the charts. Sortable, with
	// copy-as-text (tab-separated, so it pastes into a spreadsheet).
	import { formatProb, type Precision } from '#lib/engine/index.js';
	import {
		tableRows,
		unitWords,
		type Series,
		type TableRow,
		type Unit
	} from '#lib/state/results.js';

	let {
		series,
		unit,
		at,
		confidence,
		precision,
		highlight = $bindable(null)
	}: {
		series: Series[];
		unit: Unit;
		/** The pull count the results read at. */
		at: number | null;
		confidence: number;
		precision: Precision;
		highlight?: string | null;
	} = $props();

	type Key = 'order' | 'budget' | 'possible' | 'median' | 'mean' | 'conf' | 'guaranteed';
	let sortKey = $state<Key>('order');
	let asc = $state(true);
	let copied = $state<'yes' | 'no' | null>(null);

	const colorOf = $derived(new Map(series.map((s) => [s.m.id, s.color])));
	const confLabel = $derived(`${Math.round(confidence * 100)}%`);
	const value = (r: TableRow, i: number, k: Key): number =>
		({
			order: i,
			budget: r.atBudget ? r.atBudget.p : 0,
			possible: r.needed.possibleFrom,
			median: r.needed.median,
			mean: r.needed.mean,
			conf: r.atConfidence,
			guaranteed: r.needed.guaranteedFrom
		})[k];
	const rows = $derived.by(() => {
		const base = tableRows(
			series.map((s) => s.m),
			at,
			confidence
		).map((r, i) => ({ r, i }));
		return base.sort((a, b) => {
			const d = value(a.r, a.i, sortKey) - value(b.r, b.i, sortKey);
			return (asc ? d : -d) || a.i - b.i;
		});
	});
	const columns: { key: Key; label: () => string; numeric: boolean }[] = [
		{ key: 'order', label: () => 'Milestone', numeric: false },
		{ key: 'budget', label: () => `At ${at ?? '—'} ${unitWords(unit).many}`, numeric: true },
		{ key: 'possible', label: () => 'Possible from', numeric: true },
		{ key: 'median', label: () => 'Median', numeric: true },
		{ key: 'mean', label: () => 'Mean', numeric: true },
		{ key: 'conf', label: () => `${confLabel} by`, numeric: true },
		{ key: 'guaranteed', label: () => 'Guaranteed from', numeric: true }
	];
	const fmt = (n: number) => n.toLocaleString('en-US');
	const cell = (r: TableRow, k: Key): string =>
		k === 'order'
			? r.m.label
			: k === 'budget'
				? r.atBudget
					? formatProb(r.atBudget, precision).text
					: '—'
				: k === 'mean'
					? r.needed.mean.toFixed(1)
					: fmt(value(r, 0, k));

	function sortBy(k: Key) {
		if (sortKey === k) asc = !asc;
		else {
			sortKey = k;
			asc = k === 'order';
		}
	}

	async function copy() {
		const text = [
			columns.map((c) => c.label()).join('\t'),
			...rows.map(({ r }) => columns.map((c) => cell(r, c.key)).join('\t'))
		].join('\n');
		try {
			await navigator.clipboard.writeText(text);
			copied = 'yes';
		} catch {
			copied = 'no';
		}
		setTimeout(() => (copied = null), 2000);
	}
</script>

<section class="space-y-2" aria-labelledby="table-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="table-title" class="text-base font-semibold">All milestones</h2>
		<div class="flex items-center gap-2">
			<span class="text-xs text-muted" aria-live="polite"
				>{copied === 'yes' ? 'Copied' : copied === 'no' ? 'Copy failed' : ''}</span
			>
			<button type="button" class="btn px-2 py-1 text-xs" onclick={copy}>Copy as text</button>
		</div>
	</div>
	<div class="overflow-x-auto rounded-lg border border-line">
		<table class="w-full min-w-[34rem] text-sm">
			<thead class="bg-sunken text-xs text-muted">
				<tr>
					{#each columns as c (c.key)}
						<th
							scope="col"
							class="px-2 py-1.5 font-medium {c.numeric ? 'text-right' : 'text-left'}"
							aria-sort={sortKey === c.key ? (asc ? 'ascending' : 'descending') : 'none'}
						>
							<button
								type="button"
								class="inline-flex items-center gap-0.5 hover:text-ink"
								onclick={() => sortBy(c.key)}
							>
								{c.label()}
								<span aria-hidden="true" class="w-2"
									>{sortKey === c.key ? (asc ? '↑' : '↓') : ''}</span
								>
							</button>
						</th>
					{/each}
				</tr>
			</thead>
			<tbody>
				{#each rows as { r } (r.m.id)}
					{@const color = colorOf.get(r.m.id)!}
					<tr
						class="border-t border-line"
						class:bg-sunken={highlight === r.m.id}
						onpointerenter={() => (highlight = r.m.id)}
						onpointerleave={() => (highlight = null)}
					>
						{#each columns as c (c.key)}
							{#if c.key === 'order'}
								<th
									scope="row"
									class="series px-2 py-1.5 text-left font-medium"
									style:--sl={color.light}
									style:--sd={color.dark}
								>
									<span class="mr-1.5 inline-block size-2 rounded-full bg-(--s)" aria-hidden="true"
									></span>{r.m.label}
								</th>
							{:else}
								<td
									class="px-2 py-1.5 text-right tabular-nums"
									class:font-semibold={c.key === 'budget'}>{cell(r, c.key)}</td
								>
							{/if}
						{/each}
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</section>
