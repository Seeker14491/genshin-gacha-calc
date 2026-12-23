<script lang="ts">
	import type { WeaponSlot, WeaponTarget } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		defaultWeaponName,
		MAX_NAME_LENGTH,
		weaponNames,
		type UiWeapon
	} from '#lib/state/schema.js';
	import { firstMove } from '#lib/state/strategy.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarTargets from './FourStarTargets.svelte';
	import Segmented from './Segmented.svelte';
	import Toggle from './Toggle.svelte';

	let {
		index,
		firstWeapon,
		sameBanner
	}: { index: number; firstWeapon: boolean; sameBanner: boolean } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiWeapon);
	const path = $derived(`objectives.${index}`);
	const names = $derived(weaponNames(o, index));
	/** The Fate Point and chart the engine starts this card from: a later banner's are 0 and A. */
	const start = $derived(
		firstWeapon && o.banner.fatePoints === 1
			? { fatePoint: true, charted: o.banner.charted }
			: { fatePoint: false, charted: 'primary' as WeaponSlot }
	);
	/** The strategy, unless it was worked out from another start than the card shows: the result
	 * for this one is still on its way. While any is, it fades like the results. */
	const info = $derived.by(() => {
		const s = o.secondary && o.fiveStar !== false ? store.strategyFor(o.id, 'weapon') : null;
		return s && s.start.fatePoint === start.fatePoint && s.start.charted === start.charted
			? s
			: null;
	});
	const issuesOf = (sub: string) => [
		...store.issuesAt(`${path}.${sub}.current`),
		...store.issuesAt(`${path}.${sub}.target`)
	];

	// Keep the target above the current refinement when the current one moves past it.
	function setCurrent(t: WeaponTarget, v: number) {
		t.current = v;
		if (t.target <= v && v < 5) t.target = v + 1;
	}
	function setBoth(want: boolean) {
		o.secondary = want ? { name: '', current: 0, target: 1 } : null;
		if (!want) o.banner.charted = 'primary';
	}
</script>

{#snippet weapon(slot: WeaponSlot, t: WeaponTarget, label: string)}
	<div class="space-y-2">
		<div>
			<label for="{slot}-name-{uid}" class="block text-sm font-medium">{label}</label>
			<input
				id="{slot}-name-{uid}"
				class="mt-1 w-full field"
				bind:value={t.name}
				maxlength={MAX_NAME_LENGTH}
				placeholder={defaultWeaponName(slot, index)}
				autocomplete="off"
			/>
		</div>
		<div class="flex flex-wrap gap-4">
			<div>
				<label for="{slot}-cur-{uid}" class="block text-sm font-medium">Current</label>
				<select
					id="{slot}-cur-{uid}"
					class="mt-1 field"
					bind:value={() => t.current, (v) => setCurrent(t, v)}
				>
					{#each [0, 1, 2, 3, 4, 5] as r (r)}
						<option value={r}>{r === 0 ? 'None' : `R${r}`}</option>
					{/each}
				</select>
			</div>
			<div>
				<label for="{slot}-tgt-{uid}" class="block text-sm font-medium">Target</label>
				<select
					id="{slot}-tgt-{uid}"
					class="mt-1 field"
					bind:value={t.target}
					aria-invalid={issuesOf(slot).length > 0 || undefined}
				>
					{#each [1, 2, 3, 4, 5] as r (r)}
						<option value={r} disabled={r <= t.current}>R{r}</option>
					{/each}
				</select>
			</div>
		</div>
		<FieldIssues issues={issuesOf(slot)} />
	</div>
{/snippet}

<div class="space-y-4">
	{#if o.fiveStar !== false}
		{@render weapon('primary', o.primary, 'Weapon')}

		<Toggle
			label="Also want the other featured weapon"
			bind:checked={() => o.secondary !== null, setBoth}
		/>
		{#if o.secondary}
			{@render weapon('secondary', o.secondary, 'Other featured weapon')}
		{/if}

		{#if firstWeapon}
			<div class="space-y-2">
				<div class="flex flex-wrap gap-4">
					<Segmented
						legend="Fate Points"
						size="sm"
						bind:value={o.banner.fatePoints}
						options={[
							{ value: 0, label: '0' },
							{ value: 1, label: '1' }
						]}
					/>
					<!-- Without a Fate Point the chart changes nothing: re-charting is free. -->
					{#if o.banner.fatePoints === 1}
						<Segmented
							legend="Epitomized Path charted to"
							size="sm"
							bind:value={o.banner.charted}
							options={[
								{ value: 'primary', label: names.primary },
								{ value: 'secondary', label: o.secondary ? names.secondary : 'the other weapon' }
							]}
						/>
					{/if}
				</div>
				<FieldIssues issues={store.issuesAt(`${path}.banner.fatePoints`)} />
			</div>
		{/if}

		{#if sameBanner}
			<p class="rounded-md bg-warn-soft px-3 py-2 text-xs">
				Both from the same banner? Add the second weapon to the previous weapon card instead: Fate
				Points reset between cards.
			</p>
		{/if}
	{/if}

	<FourStarTargets {index} />

	<Chips {o} {index} names={[names.primary, names.secondary]} />

	{#if info}
		<p class="text-sm transition-opacity" class:opacity-70={store.computing}>
			<span class="font-medium">Strategy:</span>
			{firstMove(info, names)}, then chart for the fewest 5★s on average.
		</p>
		<details class="text-sm transition-opacity" class:opacity-70={store.computing}>
			<summary class="cursor-pointer text-muted select-none">How it charts</summary>
			<ul class="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
				{#each info.rules as line, i (i)}<li>{line}</li>{/each}
			</ul>
		</details>
	{/if}
</div>
