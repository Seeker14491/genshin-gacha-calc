<script lang="ts">
	// One Designated Item on a Chronicled or Lightrace Wish (PLAN.md §1.7, §4.2): a character or a
	// weapon, its levels, on the first such card the live wish's Fate Points, and what the wish holds,
	// as far as Starglitter mode or a tracked 4★ in its list reads it.
	import { CHRONICLED_POOL, fourStarRefundShare, type ChronicledPath } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		chronicledLevels,
		chronicledName,
		inWishList,
		MAX_NAME_LENGTH,
		type UiChronicled
	} from '#lib/state/schema.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import NumberField from './NumberField.svelte';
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
	const sg = $derived(store.plan.budget.starglitter);
	const RANGE = CHRONICLED_POOL.range;
	/** The fields shown: what Starglitter mode and the tracked 4★s in its list read. */
	const shows = $derived({
		characters5: sg.on && o.path === 'character',
		characters4: sg.on || inWishList(store.plan, index, 'character'),
		weapons4: inWishList(store.plan, index, 'weapon')
	});
	const poolNote = $derived(
		`From the wish's details. Starglitter from ${o.path === 'character' ? 'a 5★ that misses your item or ' : ''}a 4★ character depends on how many there are to collect.`
	);
	/** 4★ Starglitter's share of 90 pulls' cost on this wish, once its 4★ count and t are valid. */
	const payback = $derived.by(() => {
		const n = o.pool.characters4;
		const t = sg.maxedShare;
		const [lo, hi] = RANGE.characters4;
		if (!sg.on || n === null || !Number.isInteger(n) || n < lo || n > hi) return null;
		if (!(t >= 0 && t <= 1)) return null;
		return fourStarRefundShare('chronicled', t, n);
	});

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

	{#if shows.characters4 || shows.weapons4}
		<fieldset class="space-y-2 rounded-lg border border-line p-3">
			<legend class="px-1 text-sm font-medium">On this wish</legend>
			{#if sg.on}<p class="text-xs text-muted">{poolNote}</p>{/if}
			<div class="flex flex-wrap gap-4">
				{#if shows.characters5}
					<NumberField
						label="5★ characters"
						bind:value={o.pool.characters5}
						min={RANGE.characters5[0]}
						max={RANGE.characters5[1]}
						hint="Your item included"
						issues={store.issuesAt(`${path}.pool.characters5`)}
					/>
				{/if}
				{#if shows.characters4}
					<NumberField
						label="4★ characters"
						bind:value={o.pool.characters4}
						min={RANGE.characters4[0]}
						max={RANGE.characters4[1]}
						issues={store.issuesAt(`${path}.pool.characters4`)}
					/>
				{/if}
				{#if shows.weapons4}
					<NumberField
						label="4★ weapons"
						bind:value={o.pool.weapons4}
						min={RANGE.weapons4[0]}
						max={RANGE.weapons4[1]}
						issues={store.issuesAt(`${path}.pool.weapons4`)}
					/>
				{/if}
			</div>
			<p class="text-xs text-muted">
				{#if shows.characters4}Dewlit Tranquility has 5 and 4 characters, Ode to the Dawn Breeze 6
					and 13, the Lightrace Wish Heavenlit Prophecy 5 and 50.{/if}
				{#if shows.weapons4}Past wishes had 20 to 22 4★ weapons; count them in the wish's Details.{/if}
			</p>
			{#if payback !== null}
				<p class="text-xs text-muted" aria-live="polite">
					4★ Starglitter over 90 pulls here pays back about
					<span class="tabular-nums">{(payback * 100).toFixed(1)}%</span> of their cost.
				</p>
			{/if}
		</fieldset>
	{/if}

	<Chips {o} {index} />
</div>
