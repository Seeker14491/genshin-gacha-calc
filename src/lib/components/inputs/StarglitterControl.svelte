<script lang="ts">
	// "Count Starglitter from these pulls" (PLAN.md §2.6, §4.2): the toggle and the ownership slider t,
	// with the 4★ refund it implies on each banner, and, under Advanced, the Event pools. The slider
	// previews while dragging and commits on release, since a long plan takes a few hundred ms to
	// recompute.
	import { resolve } from '$app/paths';
	import {
		EVENT_POOL,
		eventPool4,
		eventPools,
		FEATURED_4,
		FFT_FLOOR,
		fourStarRefundShare,
		maxedCount,
		sci
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import { goalsOn } from '#lib/state/schema.js';
	import EventPools from './EventPools.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import Toggle from './Toggle.svelte';

	const uid = $props.id();
	const sg = $derived(store.plan.budget.starglitter);
	/** The cards with a 4★ target, which this mode can't do yet (PLAN.md §1.9). */
	const goalCards = $derived(
		store.plan.objectives.flatMap((o, i) =>
			goalsOn(store.plan.fourStars, o.id).length ? [i + 1] : []
		)
	);
	let draft = $state<number | null>(null);
	const t = $derived(Math.min(1, Math.max(0, draft ?? sg.maxedShare)));
	/** The Event pools, at the default while the 4★ field is invalid. */
	const pools = $derived.by(() => {
		const c = store.plan.pools?.characters4;
		const [lo, hi] = EVENT_POOL.range.characters4;
		const valid = typeof c === 'number' && Number.isInteger(c) && c >= lo && c <= hi;
		return eventPools({ ...EVENT_POOL.default, ...(valid && { characters4: c }) });
	});
	const back = $derived({
		character: fourStarRefundShare('character', t, eventPool4(pools, 'character')),
		weapon: fourStarRefundShare('weapon', t, eventPool4(pools, 'weapon'))
	});

	const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;

	function commit(e: Event & { currentTarget: HTMLInputElement }) {
		sg.maxedShare = Math.round(e.currentTarget.valueAsNumber * 100) / 100;
		draft = null;
	}
</script>

<div class="space-y-2">
	<Toggle
		label="Count Starglitter from these pulls"
		bind:checked={sg.on}
		disabled={store.starglitterLocked}
	/>
	{#if goalCards.length}
		<p class="text-xs text-muted">
			Not with a 4★ target, which card{goalCards.length > 1 ? 's' : ''}
			{goalCards.join(', ')}
			{goalCards.length > 1 ? 'have' : 'has'}.
		</p>
	{/if}
	<FieldIssues issues={store.issuesAt('starglitter')} />
	{#if sg.on}
		<div class="space-y-1.5 rounded-md bg-sunken px-3 py-2">
			<label for="sg-{uid}" class="flex justify-between gap-2 text-sm font-medium">
				Other characters already at C6
				<span class="tabular-nums">{pct(t)}</span>
			</label>
			<input
				id="sg-{uid}"
				type="range"
				class="w-full accent-accent-ink"
				min="0"
				max="1"
				step="0.01"
				value={t}
				aria-valuetext="{pct(t)} of other characters at C6"
				oninput={(e) => (draft = e.currentTarget.valueAsNumber)}
				onchange={commit}
			/>
			<div class="flex justify-between text-xs text-muted" aria-hidden="true">
				<span>Owns nothing</span><span>Everything at C6</span>
			</div>
			<FieldIssues issues={store.issuesAt('starglitter.maxedShare')} />
			<p class="text-xs text-muted">
				By default, {maxedCount(FEATURED_4, t)} of {FEATURED_4} featured 4★s start at C6. You can set
				their levels on the character card and enter 4★ pity under Starting state.
			</p>
			<p class="text-xs text-muted" aria-live="polite">
				With the slider alone, 4★ Starglitter over 90 pulls pays back about
				<span class="tabular-nums">{pct(back.character, 1)}</span> of their cost on the character
				banner and <span class="tabular-nums">{pct(back.weapon, 1)}</span> on the weapon banner.
			</p>
			<details class="text-xs">
				<summary class="cursor-pointer py-1 font-medium">How Starglitter is counted</summary>
				<div class="mt-1 space-y-1 text-muted">
					<p>
						Weapons and duplicate characters of 4★ or 5★ rarity refund Masterless Starglitter.
						Paimon's Bargains sells an Intertwined Fate for 5, with no monthly limit. With this on,
						the budget is the fates you start with, and Starglitter from the plan's own pulls buys
						more, but only once it has arrived.
					</p>
					<p>
						Your targets and any featured 4★ levels you enter use the cards. For everyone else, the
						slider sets the share of each group (standard 5★s, the banner's three 4★s, the other
						4★s, a Chronicled Wish's own characters) already at C6; the rest start unowned, and
						copies pulled during the plan count as they arrive. Starglitter left over from your
						currency (under 5) joins the first refunds.
					</p>
					<p>"Guaranteed" assumes the least Starglitter the pulls could give.</p>
					<p>
						This mode approximates 4★ refunds and when they arrive. In tests with the slider and
						unknown 4★ pity, the curves stayed within 0.2 percentage points of a pull-by-pull
						simulation for separate pools and consecutive character cards on one phase. With another
						card between the two it can be off by about 0.3 points, and by several with two cards on
						one Chronicled Wish. It does not resolve chances within {sci(
							FFT_FLOOR * 100,
							1
						)}&#8239;% of 0% or 100%. Fate Point options are compared without Starglitter.
						<a class="link" href="{resolve('/methodology')}#starglitter">More on the model</a>
					</p>
				</div>
			</details>
			<EventPools />
		</div>
	{/if}
</div>
