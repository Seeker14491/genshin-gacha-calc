<script lang="ts">
	// The 4★ tab's panel (PLAN.md §1.8, §2.11, §4.3 item 2): per tracked 4★, its expected copies
	// within the pulls read at and by the plan's end, the chance of each copy milestone as a big
	// number, where its copies end up (exact counts, as a bar), and the plan-end copies by objective in
	// a disclosure. In Starglitter mode the budget is in fates, so everything is read at the plan's
	// end. While newer results are computed the previous ones stay, dimmed. If the engine fails on
	// them, an alert says so and keeps whatever came before the failure (the expected copies).
	import { COPIES_TOO_LONG, probAt, type FourStarRole, type Precision } from '#lib/engine/index.js';
	import {
		copyNote,
		copyOutcomesAt,
		formatCopies,
		type FourStarItem,
		type FourStarRow,
		type Unit
	} from '#lib/state/results.js';
	import OutcomeBar from '../charts/OutcomeBar.svelte';
	import ProbText from './ProbText.svelte';

	let {
		items,
		rows,
		unit,
		at,
		precision,
		pending,
		error = null,
		highlight = $bindable(null)
	}: {
		items: FourStarItem[];
		/** The expected copies, by item, in the same order. */
		rows: FourStarRow[];
		unit: Unit;
		/** The pull count read at; ignored in Starglitter mode. */
		at: number | null;
		precision: Precision;
		/** Newer results are on their way. */
		pending: boolean;
		/** Why the 4★ copies failed, or null. */
		error?: string | null;
		highlight?: string | null;
	} = $props();

	const ROLE: Record<FourStarRole, string> = {
		featured: 'featured',
		'off-banner': 'off-banner',
		'in-list': "in the wish's list",
		none: ''
	};
	const fmt = (n: number) => n.toLocaleString('en-US');
	/** The pulls each item is read at: `at`, or the plan's end in Starglitter mode. */
	const readAt = (item: FourStarItem) =>
		unit === 'pulls' && at !== null ? at : (item.r?.expected.length ?? 1) - 1;
	const when = $derived(
		unit === 'pulls' && at !== null ? `within ${fmt(at)} pulls` : 'by the plan’s end'
	);
</script>

<div class="space-y-5 transition-opacity" class:opacity-70={pending} aria-busy={pending}>
	{#if error === COPIES_TOO_LONG}
		<p class="rounded-md bg-warn-soft px-3 py-2 text-sm">{error}</p>
	{:else if error}
		<div class="rounded-md bg-danger-soft px-3 py-2 text-sm" role="alert">
			<p class="font-medium text-danger">
				The 4★ copies couldn't be {rows.some((r) => r.total !== null) ? 'counted' : 'computed'}.
			</p>
			<p class="mt-1 text-xs">
				This is a bug in the calculator, not in your plan. Changing an input may get around it; a
				share link of this plan helps reproduce it.
			</p>
			<details class="mt-1 text-xs">
				<summary class="cursor-pointer">Technical details</summary>
				<p class="mt-1 font-mono break-all">{error}</p>
			</details>
		</div>
	{/if}
	{#if unit === 'fates'}
		<p class="text-xs text-muted">
			Starglitter mode counts the budget in fates, which the 4★ copies don't follow: they are read
			at the plan's end.
		</p>
	{/if}
	{#each items as item, i (item.id)}
		{@const row = rows[i]}
		{@const note = copyNote(item, row, pending, error)}
		<div class="space-y-3" data-four-star={item.id}>
			<div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
				<div class="flex min-w-0 items-baseline gap-2">
					<h3
						class="series text-sm font-semibold"
						style:--sl={item.color.light}
						style:--sd={item.color.dark}
					>
						<span class="mr-1.5 inline-block size-2.5 rounded-full bg-(--s)" aria-hidden="true"
						></span>{item.name}
					</h3>
					{#if pending && item.series}<span class="text-xs text-muted">Updating…</span>{/if}
				</div>
				<p class="text-sm">
					{#if row.total === null}
						<span class="text-muted">{error ? 'Not computed' : 'Computing…'}</span>
					{:else if row.within !== null}
						<strong class="tabular-nums">{formatCopies(row.within, row.withinOver)}</strong>
						expected copies
						<span class="text-muted">
							(<span class="tabular-nums">{formatCopies(row.total, row.totalOver)}</span> by plan end)
						</span>
					{:else}
						<strong class="tabular-nums">{formatCopies(row.total, row.totalOver)}</strong> expected
						copies
						<span class="text-muted">by plan end</span>
					{/if}
				</p>
			</div>

			{#if !item.series?.length}
				{#if note}<p class="text-sm text-muted">{note}</p>{/if}
			{:else}
				<!-- ARIA tables of divs, so their rows can flow down columns. -->
				<div class="gap-x-8 @xl:columns-2" role="table" aria-label="{item.name}: chance {when}">
					<div role="row" class="sr-only">
						<span role="columnheader">Milestone</span>
						<span role="columnheader">Chance</span>
					</div>
					{#each item.series as s (s.m.id)}
						<!-- svelte-ignore a11y_interactive_supports_focus -->
						<div
							role="row"
							class="series -mx-1.5 flex break-inside-avoid items-center justify-between gap-2 border-b border-line px-1.5 py-1.5 last:border-0"
							class:bg-sunken={highlight === s.m.id}
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
							data-milestone={s.m.id}
							onpointerenter={() => (highlight = s.m.id)}
							onpointerleave={() => (highlight = null)}
						>
							<span role="rowheader" class="text-sm font-medium">
								<span class="mr-1.5 inline-block size-2.5 rounded-full bg-(--s)" aria-hidden="true"
								></span>{s.m.label}
							</span>
							<span role="cell" class="text-right text-xl font-semibold">
								<ProbText
									prob={probAt(s.m, readAt(item))}
									{precision}
									support={{ ...s.m, unit: 'pulls' }}
								/>
							</span>
						</div>
					{/each}
				</div>
				<OutcomeBar
					steps={copyOutcomesAt(item, readAt(item))}
					title="Where {item.name} ends up: copies {when}"
					{precision}
					bind:highlight
				/>
			{/if}

			{#if row.byObjective.length}
				<details class="text-xs">
					<summary class="cursor-pointer py-0.5 text-muted">
						Expected copies by objective, by plan end
					</summary>
					<ul class="mt-1 space-y-0.5 pl-3">
						{#each row.byObjective as b (b.objectiveId)}
							<li class="flex justify-between gap-2">
								<span>{b.title} <span class="text-muted">({ROLE[b.role]})</span></span>
								<span class="tabular-nums">{formatCopies(b.total, b.over)}</span>
							</li>
						{/each}
					</ul>
				</details>
			{/if}
		</div>
	{/each}
</div>
