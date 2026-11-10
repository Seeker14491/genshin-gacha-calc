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
		FFT_FLOOR,
		fourStarRefundShare,
		sci
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import type { UiEventPool } from '#lib/state/schema.js';
	import FieldIssues from './FieldIssues.svelte';
	import NumberField from './NumberField.svelte';
	import Toggle from './Toggle.svelte';

	const uid = $props.id();
	const sg = $derived(store.plan.budget.starglitter);
	let draft = $state<number | null>(null);
	const t = $derived(Math.min(1, Math.max(0, draft ?? sg.maxedShare)));
	/** The Event pools, at the default while the 4★ field is invalid. */
	const pools = $derived.by(() => {
		const c = sg.pool?.characters4;
		const [lo, hi] = EVENT_POOL.range.characters4;
		const valid = typeof c === 'number' && Number.isInteger(c) && c >= lo && c <= hi;
		return eventPools({ ...EVENT_POOL.default, ...(valid && { characters4: c }) });
	});
	const back = $derived({
		character: fourStarRefundShare('character', t, eventPool4(pools, 'character')),
		weapon: fourStarRefundShare('weapon', t, eventPool4(pools, 'weapon'))
	});

	/**
	 * A pool field: the default until either is set; then both are kept, empty as null. Both back at
	 * the defaults follow them again.
	 */
	const poolField = (field: keyof UiEventPool) => ({
		get: () => (sg.pool ? sg.pool[field] : EVENT_POOL.default[field]),
		set: (v: number | null) => {
			const pool = { ...(sg.pool ?? EVENT_POOL.default), [field]: v };
			const atDefaults = (Object.keys(EVENT_POOL.default) as (keyof UiEventPool)[]).every(
				(k) => pool[k] === EVENT_POOL.default[k]
			);
			sg.pool = atDefaults ? null : pool;
		}
	});
	const standard5 = poolField('standard5');
	const characters4 = poolField('characters4');
	const pct = (x: number, d = 0) => `${(x * 100).toFixed(d)}%`;

	function commit(e: Event & { currentTarget: HTMLInputElement }) {
		sg.maxedShare = Math.round(e.currentTarget.valueAsNumber * 100) / 100;
		draft = null;
	}
</script>

<div class="space-y-2">
	<Toggle label="Count Starglitter from these pulls" bind:checked={sg.on} />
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
			<p class="text-xs text-muted" aria-live="polite">
				4★ Starglitter over 90 pulls pays back about
				<span class="tabular-nums">{pct(back.character, 1)}</span> of their cost on the character
				banner and <span class="tabular-nums">{pct(back.weapon, 1)}</span> on the weapon banner.
			</p>
			<details class="text-xs">
				<summary class="cursor-pointer py-1 font-medium">How Starglitter is counted</summary>
				<div class="mt-1 space-y-1 text-muted">
					<p>
						Every 4★ and 5★ refunds Masterless Starglitter, and Paimon's Bargains sells an
						Intertwined Fate for 5, with no monthly limit. With this on, the budget is the fates you
						start with, and Starglitter from the plan's own pulls buys more, but only once it has
						arrived.
					</p>
					<p>
						Your targets' copies are counted exactly from the cards. For everyone else, the slider
						sets the share of each group (standard 5★s, the banner's three 4★s, the other 4★s, a
						Chronicled Wish's own characters) already at C6; the rest start unowned, and copies
						pulled during the plan count as they arrive. Starglitter left over from your currency
						(under 5) joins the first refunds.
					</p>
					<p>"Guaranteed" assumes the least Starglitter the pulls could give.</p>
					<p>
						This mode approximates the 4★ refunds and when they arrive. Checked against a
						pull-by-pull simulation it stays within 0.2 percentage points when your objectives share
						no characters. The two banners of one phase share their featured 4★s, and two cards can
						be on one Chronicled Wish; then it can be off by several points. It does not resolve
						chances within {sci(FFT_FLOOR * 100, 1)}&#8239;% of 0% or 100%. Fate Point options are
						compared without Starglitter.
						<a class="link" href="{resolve('/methodology')}#starglitter">More on the model</a>
					</p>
				</div>
			</details>
			<details class="text-xs">
				<summary class="cursor-pointer py-1 font-medium">
					Advanced: character pools
					{#if sg.pool}
						<span class="ml-1 rounded bg-accent-soft px-1.5 py-0.5">custom pools</span>
					{/if}
				</summary>
				<div class="mt-2 space-y-2">
					<div class="flex flex-wrap items-start gap-x-6 gap-y-3">
						<NumberField
							label="Standard 5★ characters"
							bind:value={standard5.get, standard5.set}
							min={EVENT_POOL.range.standard5[0]}
							max={EVENT_POOL.range.standard5[1]}
							hint="A lost 50/50 gives one of them"
							issues={store.issuesAt('starglitter.pool.standard5')}
						/>
						<NumberField
							label="4★ characters"
							bind:value={characters4.get, characters4.set}
							min={EVENT_POOL.range.characters4[0]}
							max={EVENT_POOL.range.characters4[1]}
							hint="On a Character Event Wish, its three featured included"
							issues={store.issuesAt('starglitter.pool.characters4')}
						/>
					</div>
					<p class="text-muted">
						The defaults are version {EVENT_POOL.asOf}'s, {EVENT_POOL.default.standard5} and
						{EVENT_POOL.default.characters4}; new characters raise them. Count them in a Character
						Event Wish's Details.
						{#if sg.pool}
							<button type="button" class="link" onclick={() => (sg.pool = null)}
								>Reset to the defaults</button
							>
						{/if}
					</p>
				</div>
			</details>
		</div>
	{/if}
</div>
