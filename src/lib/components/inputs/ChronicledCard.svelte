<script lang="ts">
	// One Designated Item on a Chronicled or Lightrace Wish (PLAN.md §1.7, §4.2): a character or a
	// weapon, its levels, and on the first such card the live wish's Fate Points.
	import type { ChronicledPath } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		chronicledLevels,
		chronicledName,
		MAX_NAME_LENGTH,
		type UiChronicled
	} from '#lib/state/schema.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import Segmented from './Segmented.svelte';

	let { index, liveWish }: { index: number; liveWish: boolean } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiChronicled);
	const path = $derived(`objectives.${index}`);
	const LEVELS = {
		character: { current: [-1, 0, 1, 2, 3, 4, 5, 6], target: [0, 1, 2, 3, 4, 5, 6] },
		weapon: { current: [0, 1, 2, 3, 4, 5], target: [1, 2, 3, 4, 5] }
	};
	const levels = $derived(LEVELS[o.path]);
	const levelLabel = (v: number) =>
		o.path === 'character' ? (v < 0 ? 'Not owned' : `C${v}`) : v === 0 ? 'None' : `R${v}`;
	const levelIssues = $derived([
		...store.issuesAt(`${path}.current`),
		...store.issuesAt(`${path}.target`)
	]);

	// Another path is another item: its levels start over, and a Fate Point toward the old one is
	// lost, as in the game.
	function setPath(p: ChronicledPath) {
		if (p === o.path) return;
		o.path = p;
		Object.assign(o, chronicledLevels(p));
		o.banner.fatePoints = 0;
	}
	// Keep the target above the current level when the current one moves past it.
	function setCurrent(v: number) {
		o.current = v;
		const top = levels.target.at(-1)!;
		if (o.target <= v && v < top) o.target = v + 1;
	}
</script>

<div class="space-y-3">
	<Segmented
		legend="Designated Item"
		size="sm"
		bind:value={() => o.path, setPath}
		options={[
			{ value: 'character', label: 'Character' },
			{ value: 'weapon', label: 'Weapon' }
		]}
	/>
	<FieldIssues issues={store.issuesAt(`${path}.path`)} />
	<div>
		<label for="name-{uid}" class="block text-sm font-medium"
			>{o.path === 'character' ? 'Character' : 'Weapon'}</label
		>
		<input
			id="name-{uid}"
			class="mt-1 w-full field"
			bind:value={o.name}
			maxlength={MAX_NAME_LENGTH}
			placeholder={chronicledName({ ...o, name: '' }, index)}
			autocomplete="off"
		/>
	</div>
	<div class="flex flex-wrap gap-4">
		<div>
			<label for="cur-{uid}" class="block text-sm font-medium">Current</label>
			<select
				id="cur-{uid}"
				class="mt-1 field"
				bind:value={() => o.current, setCurrent}
				aria-invalid={store.issuesAt(`${path}.current`).length > 0 || undefined}
			>
				{#each levels.current as v (v)}
					<option value={v}>{levelLabel(v)}</option>
				{/each}
			</select>
		</div>
		<div>
			<label for="tgt-{uid}" class="block text-sm font-medium">Target</label>
			<select
				id="tgt-{uid}"
				class="mt-1 field"
				bind:value={o.target}
				aria-invalid={store.issuesAt(`${path}.target`).length > 0 || undefined}
			>
				{#each levels.target as v (v)}
					<option value={v} disabled={v <= o.current}>{levelLabel(v)}</option>
				{/each}
			</select>
		</div>
	</div>
	<FieldIssues issues={levelIssues} />

	{#if liveWish}
		<fieldset class="space-y-2 rounded-lg border border-line p-3">
			<legend class="px-1 text-sm font-medium">This is the current wish</legend>
			<p class="text-xs text-muted">
				Each 5★ is your Designated Item half the time; any other one gives a Fate Point, and the
				next 5★ is then the item. The Lightrace Wish works the same way.
			</p>
			<Segmented
				legend="Fate Points toward this item"
				size="sm"
				bind:value={o.banner.fatePoints}
				options={[
					{ value: 0, label: '0' },
					{ value: 1, label: '1' }
				]}
			/>
			<p class="text-xs text-muted">
				A Fate Point toward another item is lost when you pick this one.
			</p>
			<FieldIssues issues={store.issuesAt(`${path}.banner.fatePoints`)} />
		</fieldset>
	{:else}
		<p class="text-xs text-muted">
			Starts with 0 Fate Points: getting the previous Designated Item resets them, and so does a new
			wish.
		</p>
	{/if}

	<Chips {o} {index} />
</div>
