<script lang="ts">
	// The Event Wishes' pools (PLAN.md §1.5, §1.8, §4.2), an advanced setting. Starglitter mode reads
	// the standard 5★ and the 4★ characters, tracked 4★s the 4★ characters and weapons; only those
	// fields show. Left at the defaults, the plan keeps no value and follows them.
	import { EVENT_POOL } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import type { UiEventPool } from '#lib/state/schema.js';
	import NumberField from './NumberField.svelte';

	const sgOn = $derived(store.plan.budget.starglitter.on);
	const tracked = $derived(store.plan.fourStars.length > 0);
	const FIELDS = Object.keys(EVENT_POOL.default) as (keyof UiEventPool)[];

	/**
	 * A pool field: the default until any is set; then all are kept, empty as null. All back at the
	 * defaults follow them again.
	 */
	const poolField = (field: keyof UiEventPool) => ({
		get: () => (store.plan.pools ? store.plan.pools[field] : EVENT_POOL.default[field]),
		set: (v: number | null) => {
			const pools = { ...(store.plan.pools ?? EVENT_POOL.default), [field]: v };
			store.plan.pools = FIELDS.every((k) => pools[k] === EVENT_POOL.default[k]) ? null : pools;
		}
	});
	const standard5 = poolField('standard5');
	const characters4 = poolField('characters4');
	const weapons4 = poolField('weapons4');
	const defaults = $derived(
		[
			sgOn && `${EVENT_POOL.default.standard5} standard 5★ characters`,
			`${EVENT_POOL.default.characters4} 4★ characters`,
			tracked && `${EVENT_POOL.default.weapons4} standard 4★ weapons`
		].filter(Boolean)
	);
	const list = (items: unknown[]) =>
		items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : String(items[0]);
</script>

<details class="text-xs">
	<summary class="cursor-pointer py-1 font-medium">
		Advanced: Event pools
		{#if store.plan.pools}
			<span class="ml-1 rounded bg-accent-soft px-1.5 py-0.5">custom pools</span>
		{/if}
	</summary>
	<div class="mt-2 space-y-2">
		<div class="flex flex-wrap items-start gap-x-6 gap-y-3">
			{#if sgOn}
				<NumberField
					label="Standard 5★ characters"
					bind:value={standard5.get, standard5.set}
					min={EVENT_POOL.range.standard5[0]}
					max={EVENT_POOL.range.standard5[1]}
					hint="A lost 50/50 gives one of them"
					issues={store.issuesAt('pools.standard5')}
				/>
			{/if}
			<NumberField
				label="4★ characters"
				bind:value={characters4.get, characters4.set}
				min={EVENT_POOL.range.characters4[0]}
				max={EVENT_POOL.range.characters4[1]}
				hint="On a Character Event Wish, its three featured included"
				issues={store.issuesAt('pools.characters4')}
			/>
			{#if tracked}
				<NumberField
					label="Standard 4★ weapons"
					bind:value={weapons4.get, weapons4.set}
					min={EVENT_POOL.range.weapons4[0]}
					max={EVENT_POOL.range.weapons4[1]}
					hint="The ones that drop off-banner"
					issues={store.issuesAt('pools.weapons4')}
				/>
			{/if}
		</div>
		<p class="text-muted">
			The defaults are version {EVENT_POOL.asOf}'s: {list(defaults)}. New characters and weapons
			raise them. Count them in a Character Event Wish's Details.
			{#if store.plan.pools}
				<button type="button" class="link" onclick={() => (store.plan.pools = null)}>
					Reset to the defaults
				</button>
			{/if}
		</p>
	</div>
</details>
