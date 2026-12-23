<script lang="ts">
	// The 4★s a card also wants (PLAN.md §1.9, §4.2): each a tracked 4★ with its levels here, up to
	// what the wish features, or any in a Chronicled Wish's list; a switch to want only them; and a hint
	// when a later card on the same wish is the better place for them.
	import { tick } from 'svelte';
	import { fourStarName, type FourStarType } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		canAddGoal,
		goalCandidates,
		goalLevels,
		goalsOn,
		laterGoalCard,
		levelName,
		MAX_FOUR_STARS,
		MAX_NAME_LENGTH,
		TOP_LEVEL,
		type GoalOn
	} from '#lib/state/schema.js';
	import { fourStarColor } from '../charts/palette';
	import FieldIssues from './FieldIssues.svelte';
	import Toggle from './Toggle.svelte';

	let { index }: { index: number } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index]);
	const goals = $derived(goalsOn(store.plan.fourStars, o.id));
	const wish = $derived(o.kind === 'chronicled' ? 'from its list' : 'featured');
	const types = $derived<FourStarType[]>(
		o.kind === 'chronicled' ? ['character', 'weapon'] : [o.kind]
	);
	const candidates = $derived(goalCandidates(store.plan, index));
	const canNew = $derived(canAddGoal(store.plan, index));
	/** Why no other 4★ can be wanted here, or null. */
	const blocked = $derived(
		store.plan.budget.starglitter.on
			? 'Not with “Count Starglitter from these pulls” on, under Budget.'
			: canNew || candidates.length
				? null
				: store.plan.fourStars.length >= MAX_FOUR_STARS
					? `Up to ${MAX_FOUR_STARS} 4★s.`
					: `The wish features ${o.kind === 'weapon' ? 'five' : 'three'} 4★s, all taken.`
	);
	const addLabel = $derived(
		o.kind === 'chronicled'
			? goals.length
				? '+ Another 4★ from its list'
				: '+ Also want a 4★ from its list'
			: goals.length
				? '+ Another featured 4★'
				: '+ Also want a featured 4★'
	);
	const later = $derived(laterGoalCard(store.plan, index));
	const it = $derived(goals.length > 1 ? 'them' : 'it');

	const nameOf = (j: number) => {
		const f = store.plan.fourStars[j];
		return fourStarName(f.name, f.type, j);
	};
	const range = (from: number, to: number) =>
		Array.from({ length: to - from + 1 }, (_, i) => from + i);
	const issuesOf = (j: number, ...fields: string[]) =>
		fields.flatMap((x) => store.issuesAt(`fourStars.${j}.goal${x}`));

	// Keep the target above the current level when the current one moves past it.
	function setCurrent({ f }: GoalOn, v: number) {
		f.goal.current = v;
		if (f.goal.target <= v && v < TOP_LEVEL[f.type]) f.goal.target = v + 1;
	}

	/** Choosing among the 4★s tracked already and a new one. */
	let picking = $state(false);
	let root: HTMLDivElement | undefined = $state();
	let addButton: HTMLButtonElement | undefined = $state();
	const focusIn = async (selector: string) => {
		await tick();
		root?.querySelector<HTMLElement>(selector)?.focus();
	};
	function open() {
		if (!candidates.length && types.length === 1) return addNew(types[0]);
		picking = true;
		void focusIn('[data-pick] button');
	}
	async function close() {
		picking = false;
		await tick();
		addButton?.focus();
	}
	function addNew(type: FourStarType) {
		const j = store.addNewGoal(index, type);
		picking = false;
		if (j >= 0) void focusIn(`[data-goal="${store.plan.fourStars[j].id}"] input`);
	}
	function addTracked(j: number) {
		store.addGoal(index, j);
		picking = false;
		void focusIn(`[data-goal="${store.plan.fourStars[j].id}"] [data-target]`);
	}
	async function remove(j: number) {
		store.removeGoal(j);
		await tick();
		addButton?.focus();
	}
	/** This card can go with its targets, so the focus follows them. */
	async function moveLater() {
		const { id } = goals[0].f;
		store.moveGoalsLater(index);
		await tick();
		document.querySelector<HTMLElement>(`[data-goal="${id}"] input`)?.focus();
	}
</script>

<div class="space-y-3" bind:this={root}>
	{#each goals as g (g.f.id)}
		{@const { f, j } = g}
		{@const levels = goalLevels(f.type)}
		{@const color = fourStarColor(j)}
		<div
			class="series space-y-2 border-l-2 border-l-(--s) pl-3"
			style:--sl={color.light}
			style:--sd={color.dark}
			role="group"
			aria-label="4★ target: {nameOf(j)}"
			data-goal={f.id}
		>
			<div class="flex items-end gap-2">
				<div class="min-w-0 grow">
					<label for="goal-name-{uid}-{f.id}" class="block text-sm font-medium">
						{o.kind === 'chronicled' ? '4★' : 'Featured 4★'}
						{f.type}
					</label>
					<input
						id="goal-name-{uid}-{f.id}"
						class="mt-1 w-full field"
						bind:value={f.name}
						maxlength={MAX_NAME_LENGTH}
						placeholder={fourStarName('', f.type, j)}
						autocomplete="off"
					/>
				</div>
				<button
					type="button"
					class="mb-1 btn-icon hover:text-danger"
					aria-label="Remove 4★ target {nameOf(j)}"
					title="Remove the target; the 4★ stays counted below"
					onclick={() => remove(j)}
				>
					✕
				</button>
			</div>
			<div class="flex flex-wrap gap-4">
				<div>
					<label for="goal-cur-{uid}-{f.id}" class="block text-sm font-medium">Current</label>
					<select
						id="goal-cur-{uid}-{f.id}"
						class="mt-1 field"
						bind:value={() => f.goal.current, (v) => setCurrent(g, v)}
						aria-invalid={issuesOf(j, '.current').length > 0 || undefined}
					>
						{#each range(levels.current, TOP_LEVEL[f.type]) as v (v)}
							<option value={v}>{levelName(f.type, v)}</option>
						{/each}
					</select>
				</div>
				<div>
					<label for="goal-tgt-{uid}-{f.id}" class="block text-sm font-medium">Target</label>
					<select
						id="goal-tgt-{uid}-{f.id}"
						class="mt-1 field"
						bind:value={f.goal.target}
						aria-invalid={issuesOf(j, '.target').length > 0 || undefined}
						data-target
					>
						{#each range(levels.target, TOP_LEVEL[f.type]) as v (v)}
							<option value={v} disabled={v <= f.goal.current}>{levelName(f.type, v)}</option>
						{/each}
					</select>
				</div>
			</div>
			<FieldIssues issues={issuesOf(j, '', '.on', '.current', '.target')} />
		</div>
	{/each}

	{#if goals.length}
		<Toggle
			label={goals.length > 1 ? 'Only the 4★s' : 'Only the 4★'}
			bind:checked={() => o.fiveStar === false, (only) => store.setFiveStar(index, !only)}
		/>
	{/if}
	<FieldIssues issues={store.issuesAt(`objectives.${index}.fiveStar`)} />

	{#if later >= 0}
		<div class="space-y-1 rounded-md bg-warn-soft px-3 py-2 text-xs">
			<p>
				{#if o.fiveStar === false}
					Card {later + 1} is on this wish too. With {goals.length > 1 ? 'these 4★s' : 'this 4★'} on it,
					a 5★ pulled here isn’t wasted, and its pulls bring copies.
				{:else}
					Card {later + 1} comes later on this wish: its pulls bring copies too, and pulling on for {it}
					here can waste its 5★s.
				{/if}
			</p>
			<button type="button" class="link" onclick={moveLater}>
				Move {it} to card {later + 1}
			</button>
		</div>
	{/if}

	{#if picking && !blocked}
		<div
			class="flex flex-wrap items-center gap-2 rounded-md bg-sunken px-3 py-2"
			role="group"
			aria-label="Which 4★?"
			data-pick
		>
			{#each candidates as j (store.plan.fourStars[j].id)}
				<button type="button" class="btn px-2 py-1 text-xs" onclick={() => addTracked(j)}>
					{nameOf(j)}
				</button>
			{/each}
			{#if canNew}
				{#each types as type (type)}
					<button type="button" class="btn px-2 py-1 text-xs" onclick={() => addNew(type)}>
						New 4★ {type}
					</button>
				{/each}
			{/if}
			<button type="button" class="link px-1 text-xs" onclick={close}>Cancel</button>
		</div>
	{:else}
		<div class="flex flex-wrap items-center gap-2">
			<button
				bind:this={addButton}
				type="button"
				class="btn"
				disabled={blocked !== null}
				title="Pull until you also have a 4★ {wish}"
				onclick={open}
			>
				{addLabel}
			</button>
			{#if blocked}<span class="text-xs text-muted">{blocked}</span>{/if}
		</div>
	{/if}
</div>
