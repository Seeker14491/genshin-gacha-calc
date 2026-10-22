<script lang="ts">
	// Results table (PLAN.md §4.3, item 4): the accessible twin of the charts, in milestone order,
	// with copy-as-text (tab-separated, so it pastes into a spreadsheet).
	import { formatProb, type Precision } from '#lib/engine/index.js';
	import {
		tableRows,
		unitWords,
		type Series,
		type TableRow,
		type Unit
	} from '#lib/state/results.js';
	import ScrollTable from '../ScrollTable.svelte';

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

	type Key = 'milestone' | 'budget' | 'possible' | 'median' | 'mean' | 'conf' | 'guaranteed';
	let copied = $state<'yes' | 'no' | null>(null);

	const colorOf = $derived(new Map(series.map((s) => [s.m.id, s.color])));
	const confLabel = $derived(`${Math.round(confidence * 100)}%`);
	const rows = $derived(
		tableRows(
			series.map((s) => s.m),
			at,
			confidence
		)
	);
	const columns: { key: Key; label: () => string; numeric: boolean }[] = [
		{ key: 'milestone', label: () => 'Milestone', numeric: false },
		{ key: 'budget', label: () => `At ${at ?? '—'} ${unitWords(unit).many}`, numeric: true },
		{ key: 'possible', label: () => 'Possible from', numeric: true },
		{ key: 'median', label: () => 'Median', numeric: true },
		{ key: 'mean', label: () => 'Mean', numeric: true },
		{ key: 'conf', label: () => `${confLabel} by`, numeric: true },
		{ key: 'guaranteed', label: () => 'Guaranteed from', numeric: true }
	];
	const fmt = (n: number) => n.toLocaleString('en-US');
	const cell = (r: TableRow, k: Key): string =>
		({
			milestone: () => r.m.label,
			budget: () => (r.atBudget ? formatProb(r.atBudget, precision).text : '—'),
			possible: () => fmt(r.needed.possibleFrom),
			median: () => fmt(r.needed.median),
			mean: () => r.needed.mean.toFixed(1),
			conf: () => fmt(r.atConfidence),
			guaranteed: () => fmt(r.needed.guaranteedFrom)
		})[k]();

	async function copy() {
		const text = [
			columns.map((c) => c.label()).join('\t'),
			...rows.map((r) => columns.map((c) => cell(r, c.key)).join('\t'))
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
	<ScrollTable label="Milestone table" class="overflow-x-auto rounded-lg border border-line">
		<table class="w-full min-w-[34rem] text-sm">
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
	</ScrollTable>
</section>
