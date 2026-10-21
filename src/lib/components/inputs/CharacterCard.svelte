<script lang="ts">
	import { store } from '#lib/state/plan.svelte.js';
	import { characterName, MAX_NAME_LENGTH, type UiCharacter } from '#lib/state/schema.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';

	let { index }: { index: number } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiCharacter);
	const path = $derived(`objectives.${index}`);
	const CURRENT = [-1, 0, 1, 2, 3, 4, 5, 6] as const;

	// Keep the target above the current constellation when the current one moves past it.
	function setCurrent(v: UiCharacter['current']) {
		o.current = v;
		if (o.target <= v && v < 6) o.target = v + 1;
	}
</script>

<div class="space-y-3">
	<div>
		<label for="name-{uid}" class="block text-sm font-medium">Character</label>
		<input
			id="name-{uid}"
			class="mt-1 w-full field"
			bind:value={o.name}
			maxlength={MAX_NAME_LENGTH}
			placeholder={characterName({ ...o, name: '' }, index)}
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
				{#each CURRENT as c (c)}
					<option value={c}>{c < 0 ? 'Not owned' : `C${c}`}</option>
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
				{#each [0, 1, 2, 3, 4, 5, 6] as c (c)}
					<option value={c} disabled={c <= o.current}>C{c}</option>
				{/each}
			</select>
		</div>
	</div>
	<FieldIssues
		issues={[...store.issuesAt(`${path}.current`), ...store.issuesAt(`${path}.target`)]}
	/>
	<Chips {o} {index} />
</div>
