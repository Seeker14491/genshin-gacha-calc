<script lang="ts">
	// "At your budget" (PLAN.md §4.3, item 2): every milestone's chance within the budget as a big
	// number with exact Impossible / Guaranteed badges, and where you'll end up. Or at another pull
	// count picked on the charts, with a way back that takes the place of the "your budget" badge, so
	// nothing moves. Long lists can run down two columns on wide panels. On the 4★ tab the
	// header stays and the tracked 4★s' copies take the body (FourStarPanel).
	// Each chain milestone with one after it can be assumed reached (§2.12): those it implies read
	// "Reached", the later ones read given it, within the same count or in pulls after it.
	import { curveEnd, DEFAULT_COUNTER2_WIN, readAt, type PlanResult } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		assumedOutcomeSteps,
		canAssume,
		outcomeSteps,
		refOf,
		unitWords,
		type Assumption,
		type FourStarItem,
		type FourStarRow,
		type Series
	} from '#lib/state/results.js';
	import OutcomeBar from '../charts/OutcomeBar.svelte';
	import Segmented from '../inputs/Segmented.svelte';
	import FourStarPanel from './FourStarPanel.svelte';
	import ProbText from './ProbText.svelte';

	let {
		result,
		series,
		assumption = null,
		variant = 'objectives',
		items = [],
		fourStars = [],
		fourStarsPending = false,
		fourStarsError = null
	}: {
		/** The whole plan's, whatever is assumed. */
		result: PlanResult;
		/** As shown: under the assumption, if any (`assumedSeries`). */
		series: Series[];
		assumption?: Assumption | null;
		variant?: 'objectives' | 'copies';
		items?: FourStarItem[];
		fourStars?: FourStarRow[];
		fourStarsPending?: boolean;
		/** Why the 4★ copies failed, or null. */
		fourStarsError?: string | null;
	} = $props();

	const pulls = $derived(store.at);
	const unit = $derived(unitWords(result.unit));
	const precision = $derived(store.plan.settings.precision);
	const custom = $derived(store.plan.settings.counter2Win);
	const groups = $derived.by(() => {
		const out: { index: number; items: Series[] }[] = [];
		for (const s of series) {
			const last = out.at(-1);
			if (last && last.index === s.m.objectiveIndex) last.items.push(s);
			else out.push({ index: s.m.objectiveIndex, items: [s] });
		}
		return out;
	});
	const fmt = (n: number) => n.toLocaleString('en-US');

	const k = $derived(assumption?.k ?? null);
	/** What the count read at counts: in pulls after an assumed milestone, from it. */
	const counted = $derived(
		k && assumption?.mode === 'after' && variant === 'objectives'
			? `${unit.many} after ${k.label}`
			: unit.many
	);
	const steps = $derived(
		pulls === null
			? null
			: assumption
				? assumedOutcomeSteps(result, series, assumption, pulls)
				: outcomeSteps(result, series, pulls)
	);
	const starglitter = $derived(result.unit === 'fates');
	/** The mode shown: Starglitter mode has only the first. */
	const mode = $derived(starglitter ? 'same' : store.assumeMode);
	const setMode = (v: 'same' | 'after') => (store.assumeMode = v);
	const assume = (s: Series) => (store.assumed = k?.id === s.m.id ? null : refOf(s.m));
</script>

<section class="@container space-y-4 card" aria-labelledby="results-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<div class="flex flex-wrap items-center gap-x-2.5 gap-y-1">
			<h2 id="results-title" class="text-base font-semibold">
				{#if pulls === null}At your budget{:else}At <span class="tabular-nums">{fmt(pulls)}</span>
					{counted}{#if !store.exploring}<span class="sr-only">, your budget</span>{/if}{/if}
			</h2>
			{#if pulls !== null}
				<!-- Badge and button share one cell, as wide as the wider, both always laid out. -->
				<span class="inline-grid">
					<span
						class="col-start-1 row-start-1 justify-self-start rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-ink"
						class:invisible={store.exploring}
						aria-hidden="true"
					>
						your budget
					</span>
					<button
						type="button"
						class="col-start-1 row-start-1 rounded-full bg-accent-ink px-2.5 py-0.5 text-xs font-semibold text-surface shadow-sm hover:bg-accent-ink/85"
						class:invisible={!store.exploring}
						onclick={() => (store.explore = null)}
					>
						← Back to budget{#if store.budget.pulls !== null}: <span class="tabular-nums">
								{fmt(store.budget.pulls)}
							</span>{/if}
					</button>
				</span>
			{/if}
		</div>
		<Segmented
			legend="Precision"
			legendHidden
			size="sm"
			bind:value={store.plan.settings.precision}
			options={[
				{ value: 0, label: '0', title: 'Whole percent' },
				{ value: 1, label: '0.0' },
				{ value: 2, label: '0.00' },
				{ value: 'full', label: 'Full', title: 'Significant figures' }
			]}
		/>
	</div>
	{#if custom !== null}
		<!-- Opens the Advanced settings it comes from, to change or reset it. -->
		<button
			type="button"
			class="block rounded-full bg-accent-soft px-2.5 py-0.5 text-xs font-medium text-accent-ink hover:underline"
			title="Change it in Advanced settings"
			onclick={() => (store.settingsOpen = true)}
		>
			Custom Radiance: {(custom * 100).toFixed(2)}% at counter 2 (default {(
				DEFAULT_COUNTER2_WIN * 100
			).toFixed(2)}%)
		</button>
	{/if}

	{#if k && variant === 'objectives'}
		<div class="space-y-1.5 rounded-md bg-sunken px-3 py-2" role="group" aria-label="Assumption">
			<div class="flex flex-wrap items-center justify-between gap-2">
				<p class="text-sm">Assuming <strong>{k.label}</strong> reached</p>
				<div class="flex flex-wrap items-center gap-2">
					<Segmented
						legend="Count the {unit.many}"
						legendHidden
						size="sm"
						bind:value={() => mode, setMode}
						options={[
							{ value: 'same', label: `Within the same ${unit.many}` },
							{
								value: 'after',
								label: `${unit.title} after it`,
								disabled: starglitter,
								title: starglitter
									? 'Not in Starglitter mode: the Starglitter in hand when you reach it depends on the fates spent before.'
									: undefined
							}
						]}
					/>
					<button
						type="button"
						class="btn px-2 py-0.5 text-xs"
						onclick={() => (store.assumed = null)}
					>
						Clear
					</button>
				</div>
			</div>
			<p class="text-xs text-muted">
				{#if mode === 'same'}
					Each later milestone's chance within the {unit.many} you read at, counting only the ways of
					reaching {k.label} within them too.
				{:else}
					Each later milestone's chance within that many {unit.many} after the one that gives {k.label},
					however many that took. {k.guaranteedFrom === Infinity
						? 'Your pity, guarantee and Radiance counter there follow'
						: 'The Radiance counter there follows'} from the plan before it.
				{/if}
			</p>
		</div>
	{/if}

	<!-- Without a budget the copies, like the odds, wait for one; in Starglitter mode they are read
	     at the plan's end anyway. -->
	{#if variant === 'copies' && (pulls !== null || result.unit === 'fates')}
		<FourStarPanel
			{items}
			rows={fourStars}
			unit={result.unit}
			at={pulls}
			{precision}
			pending={fourStarsPending}
			error={fourStarsError}
			bind:highlight={store.highlight}
		/>
	{:else if pulls === null}
		<p class="text-sm text-muted">
			{store.budgetOff ? 'Turn on a budget' : 'Enter a budget'} to see the odds.
		</p>
	{:else}
		<!-- ARIA tables of divs, so their rows can flow down columns. -->
		<div
			class={[
				'gap-x-8',
				series.length >= 8 && '@xl:columns-2',
				series.length >= 6 && '@xl:[@media(max-height:64rem)]:columns-2'
			]}
			aria-live="polite"
		>
			{#each groups as g, gi (g.index)}
				<div role="table" class={gi > 0 ? 'mt-4' : ''}>
					<div role="row" class="sr-only">
						<span role="columnheader">Milestone</span>
						<span role="columnheader">Chance</span>
					</div>
					{#each g.items as s (s.m.id)}
						{@const prob = s.assumed ? null : readAt(s.m, pulls)}
						<!-- Hovering only marks the milestone in the other views; the row does nothing. -->
						<!-- svelte-ignore a11y_interactive_supports_focus -->
						<div
							role="row"
							class="series -mx-1.5 flex break-inside-avoid items-center justify-between gap-2 border-b border-line px-1.5 py-1.5 last:border-0"
							class:bg-sunken={store.highlight === s.m.id}
							style:--sl={s.color.light}
							style:--sd={s.color.dark}
							data-milestone={s.m.id}
							onpointerenter={() => (store.highlight = s.m.id)}
							onpointerleave={() => (store.highlight = null)}
						>
							<span role="rowheader" class="text-sm font-medium">
								<span class="mr-1.5 inline-block size-2.5 rounded-full bg-(--s)" aria-hidden="true"
								></span>{s.m.label}
								{#if canAssume(result, s.m)}
									<button
										type="button"
										class="assume ml-1.5 rounded-full border border-line px-1.5 text-[11px] leading-4 font-medium text-muted hover:border-accent-ink hover:text-accent-ink aria-pressed:border-accent-ink aria-pressed:bg-accent-soft aria-pressed:text-accent-ink"
										aria-pressed={k?.id === s.m.id}
										aria-label="Assume {s.m.label} reached"
										title={k?.id === s.m.id
											? 'Stop assuming it'
											: 'See the later milestones as if this one were reached'}
										onclick={() => assume(s)}
									>
										Assume
									</button>
								{/if}
							</span>
							<span role="cell" class="text-right text-xl font-semibold">
								{#if s.assumed}
									<span class="text-sm font-medium text-muted">Reached</span>
								{:else if prob}
									<ProbText
										{prob}
										{precision}
										support={{ ...s.m, end: curveEnd(s.m), unit: result.unit }}
									/>
								{:else}
									<span
										class="text-muted"
										title={`${k?.label} isn’t possible within ${fmt(pulls)} ${unit.many}${starglitter ? ', or the Starglitter model can’t resolve chances given it there' : ''}`}
									>
										—
									</span>
								{/if}
							</span>
						</div>
					{/each}
				</div>
			{/each}
		</div>
		{#if series.length && steps}
			<OutcomeBar
				{steps}
				title={k ? `Furthest milestone reached, from ${k.label}` : 'Furthest milestone reached'}
				{precision}
				bind:highlight={store.highlight}
			/>
		{:else if k}
			<p class="text-sm text-muted">
				{#if starglitter}
					{k.label} isn’t possible within {fmt(pulls)}
					{unit.many}, or the Starglitter model can’t resolve chances given it there.
				{:else}
					{k.label} isn’t possible within {fmt(pulls)}
					{unit.many}, so there is nothing to read given it.
				{/if}
			</p>
		{/if}
	{/if}
</section>
