<script lang="ts">
	// "Calculate my counter" (PLAN.md §1.2): enter Character Event 5★ results newest first, back only
	// as far as it takes to settle the counter. The planner keeps them, settled or not, so the counter
	// follows the counter-2 setting.
	import { tick } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import { slide } from 'svelte/transition';
	import {
		asksBeforeV5,
		counterProb,
		FIVE_STAR_RESULTS,
		formatCounters,
		formatProb,
		MAX_HISTORY,
		replayHistory,
		type CounterEvidence,
		type FiveStarResult
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import Segmented from './Segmented.svelte';

	let { open = $bindable(false) }: { open: boolean } = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let results = $state<FiveStarResult[]>([]);
	let sinceV5 = $state(false);
	let lostBeforeV5 = $state<boolean | null>(null);
	// Back to 5.0, a featured first 5★ (or none yet) leaves open whether a guarantee carried over.
	const asks = $derived(sinceV5 && asksBeforeV5(results));
	const unanswered = $derived(asks && lostBeforeV5 === null);
	const carried = $derived(asks && lostBeforeV5 === true);
	const replay = $derived(
		replayHistory(results, {
			sinceV5,
			lostBeforeV5: asks ? lostBeforeV5 : false,
			counter2Win: store.counter2Win
		})
	);
	const settled = $derived(!unanswered && replay.counters.length === 1 ? replay.counters[0] : null);
	/** The list can take no more, settled or not. */
	const full = $derived(results.length >= MAX_HISTORY);
	/** The plan's counter comes from 5★s entered here (otherwise it was set by hand). */
	const fromHelper = $derived(typeof store.plan.start.character.counter === 'object');
	/** An emptied list, over 5★s the plan keeps: saving it forgets them. */
	const forgets = $derived(
		!results.length &&
			!sinceV5 &&
			(fromHelper || store.plan.history.results.length > 0 || store.plan.history.sinceV5)
	);
	const usable = $derived(
		forgets || (!replay.warnings && !unanswered && (settled !== null || results.length > 0))
	);
	/** The steps oldest first, keyed by age (0: the latest), which earlier 5★s don't change. */
	const chrono = $derived(replay.steps.map((s, age) => ({ s, age })).reverse());
	/** The results that can go before the oldest entry without making another step impossible.
	 * Only a loss right before a loss or a Radiance can't: the 5★ after it would be guaranteed
	 * (history.test.ts). */
	const fits = $derived(
		Object.fromEntries(
			FIVE_STAR_RESULTS.map((k) => [
				k,
				replayHistory([...results, k], { counter2Win: store.counter2Win }).warnings <=
					replay.warnings
			])
		) as Record<FiveStarResult, boolean>
	);
	let list: HTMLOListElement | undefined = $state();
	let insertRow: HTMLDivElement | undefined = $state();
	let startRow: HTMLDivElement | undefined = $state();
	let useButton: HTMLButtonElement | undefined = $state();
	const pct = (c: number) => formatProb(counterProb(replay.odds, c), 1).text;

	$effect(() => {
		if (!dialog) return;
		if (open && !dialog.open) {
			// The 5★s behind the plan's counter, which a share link carries, or else this browser's.
			const c = store.plan.start.character.counter;
			const from =
				typeof c === 'object'
					? { results: c.recent, sinceV5: !!c.sinceV5, lostBeforeV5: c.lostBeforeV5 ?? null }
					: store.plan.history;
			results = [...from.results];
			sinceV5 = from.sinceV5;
			lostBeforeV5 = from.lostBeforeV5;
			dialog.showModal();
		} else if (!open && dialog.open) dialog.close();
	});

	const LABEL: Record<FiveStarResult, string> = {
		featured: 'Featured',
		lost: 'Lost 50/50',
		radiance: 'Capturing Radiance'
	};

	/** Focuses the first of `els` that can take it, after the control in focus went away. */
	function focusFirst(...els: (HTMLElement | null | undefined)[]) {
		els.find((el) => el?.isConnected && !el.matches(':disabled'))?.focus();
	}

	async function add(k: FiveStarResult) {
		results.push(k);
		await tick();
		// The new, earliest 5★ goes at the top of the list.
		list?.scrollTo({ top: 0 });
		// Settling takes the add row, the button just pressed with it: on to using the counter. Short
		// of that, the button can turn disabled (a loss can't go before a loss): on to the next one.
		if (settled !== null) focusFirst(useButton, list?.querySelector('button'));
		else if (!fits[k] || full) focusFirst(...(insertRow?.querySelectorAll('button') ?? []));
	}

	async function removeOldest() {
		results.pop();
		await tick();
		focusFirst(
			list?.querySelector('button'),
			startRow?.querySelector('button'),
			insertRow?.querySelector('button')
		);
	}

	async function setSinceV5(on: boolean) {
		sinceV5 = on;
		await tick();
		if (on)
			focusFirst(startRow?.querySelector('input'), useButton, startRow?.querySelector('button'));
		else focusFirst(insertRow?.querySelector('button'), list?.querySelector('button'), useButton);
	}

	async function clear() {
		results = [];
		sinceV5 = false;
		lostBeforeV5 = null;
		// The Clear button goes with the list: on to the add row.
		await tick();
		focusFirst(insertRow?.querySelector('button'));
	}

	/** The 5★s for the plan, which checks them against its counter-2 setting: from the long run it
	 * can settle the counter or open it, and from 5.0 make a step impossible. */
	function evidence(): CounterEvidence {
		const recent = [...results];
		if (!sinceV5) return { recent };
		return asks ? { recent, sinceV5, lostBeforeV5: lostBeforeV5 === true } : { recent, sinceV5 };
	}

	function apply() {
		if (!usable) return;
		if (forgets) store.forgetHistory();
		else
			store.applyHistory(
				{ results: [...results], sinceV5, lostBeforeV5 },
				evidence(),
				replay.guaranteed ?? false
			);
		open = false;
	}
</script>

<dialog
	bind:this={dialog}
	onclose={() => (open = false)}
	aria-labelledby="counter-helper-title"
	class="m-auto w-[min(36rem,calc(100vw-2rem))] rounded-xl border border-line bg-surface p-0 text-ink shadow-xl backdrop:bg-black/40"
>
	<div class="space-y-4 p-5">
		<div>
			<h2 id="counter-helper-title" class="text-lg font-semibold">Calculate Radiance counter</h2>
			<p class="mt-1 text-sm text-muted">
				Enter your Character Event Wish 5★s starting from the most recent. The interface will stop
				you from entering more once you've entered enough entries to determine the counter. A few
				are often enough: triggering Capturing Radiance always leaves the counter at 1, two 50/50
				wins in a row at 0, and three losses in a row at 3. Both character event wishes share the
				counter.
			</p>
		</div>

		<div>
			<div class="mb-1.5 flex items-baseline justify-between gap-3">
				<h3 id="counter-helper-list" class="text-sm font-medium">Your 5★s, oldest at the top</h3>
				{#if results.length || sinceV5}
					<button type="button" class="link text-sm" onclick={clear}>Clear</button>
				{/if}
			</div>
			<div class="overflow-hidden rounded-lg border border-line text-sm">
				{#if sinceV5}
					<!-- The list goes back to 5.0: its start caps the oldest end. -->
					<div
						bind:this={startRow}
						class={[
							'grid grid-cols-[1rem_1fr_1.75rem] items-center gap-x-2.5 bg-sunken px-3 py-1',
							results.length && 'border-b border-line'
						]}
					>
						<svg
							viewBox="0 0 16 16"
							class="size-3.5 justify-self-center text-muted"
							fill="currentColor"
							aria-hidden="true"
						>
							<path
								d="M3.25 1.5a.75.75 0 0 1 .75.75V3h7.7a.5.5 0 0 1 .4.8L10.4 6l1.7 2.2a.5.5 0 0 1-.4.8H4v5.25a.75.75 0 0 1-1.5 0V2.25a.75.75 0 0 1 .75-.75Z"
							/>
						</svg>
						<div class="flex flex-wrap items-baseline justify-between gap-x-3">
							<span>Start of 5.0 <span class="text-muted">(2024-08-28)</span></span>
							<span class="text-xs text-muted tabular-nums">
								→ counter 1{carried ? ', guaranteed' : ''}
							</span>
						</div>
						<button
							type="button"
							class="btn-icon size-6"
							aria-label="Remove the start of 5.0"
							title="Remove the start of 5.0"
							onclick={() => setSinceV5(false)}
						>
							×
						</button>
						{#if asks}
							<div
								class="col-span-2 col-start-2 my-1.5 rounded-md border px-3 py-2 {unanswered
									? 'border-accent bg-accent-soft'
									: 'border-line bg-surface'}"
							>
								<Segmented
									legend="Was your last 5★ before 5.0 a lost 50/50?"
									bind:value={
										() => (lostBeforeV5 === null ? '' : lostBeforeV5 ? 'yes' : 'no'),
										(v) => (lostBeforeV5 = v === 'yes')
									}
									options={[
										{ value: 'yes', label: 'Yes' },
										{ value: 'no', label: 'No, or none' }
									]}
									size="sm"
								/>
								<p class="mt-1 text-xs text-muted">
									If so, its guarantee carried over: {results.length
										? 'your first 5★ since 5.0 was guaranteed'
										: 'your next 5★ is guaranteed'}.
								</p>
							</div>
						{/if}
					</div>
				{:else if settled === null}
					<!-- An empty row where the next, earlier 5★ goes, above the oldest. -->
					<div
						bind:this={insertRow}
						role="group"
						aria-label={results.length ? 'Add the 5★ before these' : 'Add your latest 5★'}
						class="mx-1 my-1 grid grid-cols-[1rem_1fr] items-center gap-x-2.5 rounded-md border border-dashed border-line px-[7px] py-1"
					>
						<svg
							viewBox="0 0 16 16"
							class="size-3.5 justify-self-center text-muted"
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							aria-hidden="true"
						>
							<path d="M8 3v10M3 8h10" />
						</svg>
						<div class="flex flex-wrap items-center gap-1.5">
							<span class="text-xs text-muted">
								{results.length ? 'Earlier 5★:' : 'Latest 5★:'}
							</span>
							{#each FIVE_STAR_RESULTS as k (k)}
								<button
									type="button"
									class="rounded border border-line bg-surface px-2 py-0.5 text-xs font-medium enabled:hover:border-accent enabled:hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
									disabled={!fits[k] || full}
									aria-describedby={fits[k] ? undefined : 'counter-helper-why'}
									onclick={() => add(k)}
								>
									{LABEL[k]}
								</button>
							{/each}
							<span class="text-xs text-muted">
								or <button
									type="button"
									class="link"
									title="No {results.length
										? 'earlier '
										: ''}5★s since 5.0 (2024-08-28), where the counter started at 1"
									onclick={() => setSinceV5(true)}
								>
									none since 5.0
								</button>
							</span>
						</div>
						{#if !fits.lost}
							<p id="counter-helper-why" class="col-start-2 mt-0.5 text-xs text-muted">
								Can't be a lost 50/50: the 5★ after it would have been guaranteed featured.
							</p>
						{/if}
					</div>
				{/if}
				{#if results.length}
					<ol
						bind:this={list}
						aria-labelledby="counter-helper-list"
						class="max-h-64 overflow-y-auto py-1 text-sm"
					>
						{#each chrono as { s, age }, i (age)}
							<li
								in:slide={{ duration: prefersReducedMotion.current ? 0 : 160 }}
								class="grid grid-cols-[1rem_1fr_1.75rem] items-center gap-x-2.5 px-3 py-1 {s.warning
									? 'bg-warn-soft'
									: ''}"
							>
								<span
									class="size-2 justify-self-center rounded-full {age === 0
										? 'bg-accent'
										: 'bg-line'}"
									aria-hidden="true"
								></span>
								<div class="flex flex-wrap items-baseline justify-between gap-x-3">
									<span class="whitespace-nowrap">
										{LABEL[s.result]}{#if s.kind}<span class="text-muted">
												&nbsp;· {s.kind === 'won' ? 'won 50/50' : 'guaranteed'}
											</span>{/if}{#if age === 0}&nbsp;<span
												class="ml-1 rounded bg-accent-soft px-1.5 py-0.5 text-xs font-medium text-accent-ink"
											>
												Latest
											</span>{/if}
									</span>
									<span class="text-xs text-muted tabular-nums">
										→ counter {formatCounters(s.counters)}{s.guaranteed ? ', guaranteed' : ''}
									</span>
								</div>
								{#if i === 0}
									<button
										type="button"
										class="btn-icon size-6"
										aria-label="Remove this 5★"
										title="Remove this 5★"
										onclick={removeOldest}
									>
										×
									</button>
								{/if}
								{#if s.warning}<p class="col-start-2 text-xs text-warn">{s.warning}</p>{/if}
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		</div>

		{#if settled !== null && !replay.warnings}
			<div class="flex items-start gap-3 rounded-lg border border-ok/50 bg-ok-soft px-4 py-3">
				<svg
					viewBox="0 0 20 20"
					class="mt-0.5 size-5 shrink-0 text-ok"
					fill="currentColor"
					aria-hidden="true"
				>
					<path
						fill-rule="evenodd"
						clip-rule="evenodd"
						d="M10 18a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm3.86-10.1a.75.75 0 0 0-1.22-.88l-3.24 4.48-1.62-1.62a.75.75 0 1 0-1.06 1.06l2.25 2.25a.75.75 0 0 0 1.14-.09l3.75-5.2Z"
					/>
				</svg>
				<div>
					<p class="font-semibold">
						Settled: counter <span class="tabular-nums">{settled}</span>
					</p>
					<p class="mt-0.5 text-sm text-muted">
						{replay.guaranteed ? 'Next 5★ guaranteed featured. ' : ''}{sinceV5
							? `Replayed from counter 1 at 5.0${carried ? ', with the guarantee from before it' : ''}.`
							: "Earlier 5★s can't change it."}
					</p>
				</div>
			</div>
		{/if}

		<div
			class="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4"
			aria-live="polite"
		>
			<div class="space-y-0.5 text-sm">
				{#if settled !== null}
					<!-- Without warnings the box below the list shows it; screen readers hear it here. -->
					<p class={{ 'sr-only': !replay.warnings }}>
						{replay.warnings ? 'Counter' : 'Counter settled at'}
						<strong class="tabular-nums">{settled}</strong>{replay.guaranteed
							? ', next 5★ guaranteed featured'
							: ''}
					</p>
				{:else if unanswered}
					<p>Answer whether your last 5★ before 5.0 was a lost 50/50.</p>
				{:else if results.length}
					<p>
						Counter {#each replay.counters as c, i (c)}{i === 0
								? ''
								: i === replay.counters.length - 1
									? ' or '
									: ', '}<strong class="tabular-nums">{c}</strong>
							<span class="tabular-nums">({pct(c)})</span>{/each}{replay.guaranteed
							? ', next 5★ guaranteed featured'
							: ''}
					</p>
					<p class="text-xs text-muted">
						Odds from the long-run mix of counters before your oldest 5★. {full
							? `The list holds at most ${MAX_HISTORY}.`
							: 'Adding earlier ones may settle it.'}
					</p>
				{:else if forgets}
					<p>No 5★s entered.</p>
					<p class="text-xs text-muted">
						Forgetting the ones you entered before {fromHelper
							? 'sets the counter back to Unknown'
							: 'leaves the counter as it is'}.
					</p>
				{:else}
					<p>Start with your latest 5★.</p>
				{/if}
				{#if replay.warnings}
					<p class="text-xs text-warn">
						{replay.warnings === 1
							? 'Fix the impossible step'
							: `Fix the ${replay.warnings} impossible steps`}
						to use the counter.
					</p>
				{/if}
			</div>
			<div class="flex gap-2">
				<button type="button" class="btn" onclick={() => (open = false)}>Cancel</button>
				<button
					bind:this={useButton}
					type="button"
					class="btn border-accent bg-accent-soft"
					disabled={!usable}
					onclick={apply}
				>
					{settled !== null
						? `Use counter ${settled}`
						: results.length
							? 'Use these odds'
							: forgets
								? 'Forget my 5★s'
								: 'Use counter'}
				</button>
			</div>
		</div>
	</div>
</dialog>
