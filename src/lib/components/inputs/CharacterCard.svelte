<script lang="ts">
	import {
		FEATURED_4,
		maxedCount,
		type ConsLevel,
		type FeaturedFourStars
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		characterName,
		characterPhaseLinks,
		levelName,
		MAX_NAME_LENGTH,
		phaseRoot,
		type UiCharacter
	} from '#lib/state/schema.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarTargets from './FourStarTargets.svelte';

	let { index }: { index: number } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiCharacter);
	const path = $derived(`objectives.${index}`);
	const CURRENT = [-1, 0, 1, 2, 3, 4, 5, 6] as const;
	const sg = $derived(store.plan.budget.starglitter);
	const first = $derived(phaseRoot(characterPhaseLinks(store.plan.objectives), index));
	const maxed = $derived(maxedCount(FEATURED_4, sg.maxedShare));
	const levels = $derived<FeaturedFourStars>(
		o.featured4 ?? [maxed >= 1 ? 6 : -1, maxed >= 2 ? 6 : -1, maxed >= 3 ? 6 : -1]
	);
	const cons = (c: ConsLevel) => levelName('character', c);

	function setLevel(slot: number, value: ConsLevel) {
		const next: FeaturedFourStars = [...levels];
		next[slot] = value;
		o.featured4 = next;
	}

	// Keep the target above the current constellation when the current one moves past it.
	function setCurrent(v: UiCharacter['current']) {
		o.current = v;
		if (o.target <= v && v < 6) o.target = v + 1;
	}
</script>

<div class="space-y-3">
	{#if o.fiveStar !== false}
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
						<option value={c}>{cons(c)}</option>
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
	{/if}
	{#if sg.on}
		{#if first === index}
			<details class="rounded-md bg-sunken px-3 py-2 text-xs">
				<summary class="cursor-pointer py-1 font-medium">
					Featured 4★ constellations
					<span class="ml-1 text-muted">
						{o.featured4 ? levels.map(cons).join(' · ') : `Slider · ${maxed} of 3 at C6`}
					</span>
				</summary>
				<p class="mt-1 text-muted">
					Enter the three starting levels in any order. Editing one sets all three for this phase's
					Starglitter refunds.
				</p>
				<div class="mt-2 flex flex-wrap gap-2">
					{#each levels as level, j (j)}
						<div class="grow">
							<label for="featured-{uid}-{j}" class="font-medium">Featured 4★ {j + 1}</label>
							<select
								id="featured-{uid}-{j}"
								class="mt-1 w-full field"
								bind:value={() => level, (c) => setLevel(j, c)}
							>
								{#each CURRENT as c (c)}
									<option value={c}>{cons(c)}</option>
								{/each}
							</select>
						</div>
					{/each}
				</div>
				{#if o.featured4}
					<button type="button" class="mt-2 link py-1" onclick={() => delete o.featured4}>
						Use the C6 slider
					</button>
				{/if}
			</details>
			<FieldIssues issues={store.issuesAt(`${path}.featured4`)} />
		{:else}
			<p class="text-xs text-muted">
				Shares featured 4★s and their constellations with card {first + 1}.
			</p>
		{/if}
	{/if}
	<FourStarTargets {index} />
	<Chips {o} {index} />
</div>
