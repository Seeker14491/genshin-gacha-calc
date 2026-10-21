<script lang="ts">
	import type { WeaponSlot, WeaponTarget } from '#lib/engine/index.js';
	import { describeOption } from '#lib/state/fatepoint.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		defaultWeaponName,
		MAX_NAME_LENGTH,
		weaponNames,
		type UiWeapon
	} from '#lib/state/schema.js';
	import Chips from './Chips.svelte';
	import FatePointControl from './FatePointControl.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import Segmented from './Segmented.svelte';
	import Toggle from './Toggle.svelte';

	let {
		index,
		liveBanner,
		sameBanner
	}: { index: number; liveBanner: boolean; sameBanner: boolean } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiWeapon);
	const path = $derived(`objectives.${index}`);
	const names = $derived(weaponNames(o, index));
	const info = $derived(o.secondary ? store.strategyFor(o.id) : null);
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
		o.fatePoint = null;
		if (!want) o.banner.charted = 'primary';
	}
	// A different banner state invalidates an explicit timing choice.
	function setFatePoints(v: 0 | 1) {
		o.banner.fatePoints = v;
		o.fatePoint = null;
	}
	function setCharted(v: WeaponSlot) {
		o.banner.charted = v;
		o.fatePoint = null;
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
	{@render weapon('primary', o.primary, 'Weapon')}

	<Toggle
		label="Also want the other featured weapon"
		bind:checked={() => o.secondary !== null, setBoth}
	/>
	{#if o.secondary}
		{@render weapon('secondary', o.secondary, 'Other featured weapon')}
	{/if}

	{#if liveBanner}
		<fieldset class="space-y-2 rounded-lg border border-line p-3">
			<legend class="px-1 text-sm font-medium">This is the current banner</legend>
			<div class="flex flex-wrap gap-4">
				<Segmented
					legend="Fate Points"
					size="sm"
					bind:value={() => o.banner.fatePoints, setFatePoints}
					options={[
						{ value: 0, label: '0' },
						{ value: 1, label: '1' }
					]}
				/>
				<Segmented
					legend="Epitomized Path charted to"
					size="sm"
					bind:value={() => o.banner.charted, setCharted}
					options={[
						{ value: 'primary', label: names.primary },
						{ value: 'secondary', label: o.secondary ? names.secondary : 'the other weapon' }
					]}
				/>
			</div>
			<FieldIssues issues={store.issuesAt(`${path}.banner.fatePoints`)} />
		</fieldset>
	{:else}
		<p class="text-xs text-muted">A later banner: starts with 0 Fate Points.</p>
	{/if}

	{#if sameBanner}
		<p class="rounded-md bg-warn-soft px-3 py-2 text-xs">
			Both from the same banner? Add the second weapon to the previous weapon card instead: Fate
			Points reset between cards.
		</p>
	{/if}

	<Chips {o} {index} {names} />

	{#if info}
		{#if info.showControl}
			<FatePointControl {o} {info} {names} />
		{:else}
			<p class="text-sm">
				<span class="font-medium">Strategy:</span>
				{describeOption(info.options[info.selected], info, names)}. It is the best at every budget.
			</p>
		{/if}
		<details class="text-sm">
			<summary class="cursor-pointer text-muted select-none">After the first 5★</summary>
			<ul class="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
				{#each info.afterFirst as line, i (i)}<li>{line}</li>{/each}
			</ul>
		</details>
	{/if}
	<FieldIssues issues={store.issuesAt(`${path}.fatePoint.switchAt`)} />
</div>
