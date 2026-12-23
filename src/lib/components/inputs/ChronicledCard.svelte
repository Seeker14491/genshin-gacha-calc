<script lang="ts">
	// The items wanted from one Chronicled or Lightrace Wish (PLAN.md §1.7, §4.2): characters or
	// weapons, each with its levels; on the first such card the live wish's Fate Points and the item
	// they are toward; and what the wish holds, as far as several items, Starglitter mode or a tracked
	// 4★ in its list read it. With several items the card designates by min-E, which it describes.
	import { tick } from 'svelte';
	import { CHRONICLED_POOL, fourStarRefundShare, type ChronicledPath } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		chronicledItemsField,
		chronicledLevels,
		chronicledNames,
		defaultChronicledName,
		inWishList,
		levelName,
		MAX_NAME_LENGTH,
		maxChronicledTargets,
		newChronicledTarget,
		type UiChronicled,
		type UiChronicledTarget
	} from '#lib/state/schema.js';
	import { firstDesignation } from '#lib/state/strategy.js';
	import Chips from './Chips.svelte';
	import FieldIssues from './FieldIssues.svelte';
	import FourStarTargets from './FourStarTargets.svelte';
	import NumberField from './NumberField.svelte';
	import Segmented from './Segmented.svelte';

	let { index, firstChronicled }: { index: number; firstChronicled: boolean } = $props();

	const uid = $props.id();
	const o = $derived(store.plan.objectives[index] as UiChronicled);
	const path = $derived(`objectives.${index}`);
	/** Only its 4★ targets are wanted: the 5★ fields aren't read. */
	const off = $derived(o.fiveStar === false);
	const many = $derived(!off && o.targets.length > 1);
	const names = $derived(chronicledNames(o, index));
	const noun = $derived(o.path === 'character' ? 'character' : 'weapon');
	const LEVELS = {
		character: { current: [-1, 0, 1, 2, 3, 4, 5, 6], target: [0, 1, 2, 3, 4, 5, 6] },
		weapon: { current: [0, 1, 2, 3, 4, 5], target: [1, 2, 3, 4, 5] }
	};
	const levels = $derived(LEVELS[o.path]);
	const levelLabel = (v: number) => levelName(o.path, v);
	const levelIssues = (j: number) => [
		...store.issuesAt(`${path}.targets.${j}.current`),
		...store.issuesAt(`${path}.targets.${j}.target`)
	];
	const sg = $derived(store.plan.budget.starglitter);
	const RANGE = CHRONICLED_POOL.range;
	const items5 = $derived(chronicledItemsField(o.path));
	const most = $derived(maxChronicledTargets(o));
	/** The fields shown: what several items, Starglitter mode and the tracked 4★s in its list read. */
	const shows = $derived({
		items5: many || (sg.on && !off && o.path === 'character'),
		characters4: sg.on || inWishList(store.plan, index, 'character'),
		weapons4: inWishList(store.plan, index, 'weapon')
	});
	const poolNote = $derived(
		[
			many &&
				`A 5★ that isn't the Designated Item is one of the wish's other 5★ ${noun}s, each as likely.`,
			sg.on &&
				`Starglitter from ${o.path === 'character' ? 'a 5★ that misses your items or ' : ''}a 4★ character depends on how many there are to collect.`
		]
			.filter(Boolean)
			.join(' ')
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
	/** The Fate Point the engine starts this card from: a later card's is none. */
	const start = $derived(
		firstChronicled && o.banner.fatePoints === 1
			? { fatePoint: true, toward: many ? o.banner.toward : 0 }
			: { fatePoint: false, toward: 0 }
	);
	/** The strategy, unless it was worked out from another start than the card shows: the result
	 * for this one is still on its way. While any is, it fades like the results, and names the
	 * items as that input did (a removed item may have moved the card's own). */
	const info = $derived.by(() => {
		const s = many ? store.strategyFor(o.id, 'chronicled') : null;
		return s && s.start.fatePoint === start.fatePoint && s.start.toward === start.toward ? s : null;
	});

	// A milestone assumed reached can name one that changes with the items: forget it.
	const forgetAssumed = () => {
		if (store.assumed?.objectiveId === o.id) store.assumed = null;
	};
	// Another path is other items: their levels start over, and a Fate Point toward one is lost, as
	// in the game.
	function setPath(p: ChronicledPath) {
		if (p === o.path) return;
		o.path = p;
		for (const t of o.targets) Object.assign(t, chronicledLevels(p));
		o.banner.fatePoints = 0;
		o.banner.toward = 0;
		forgetAssumed();
	}
	// Keep the target above the current level when the current one moves past it.
	function setCurrent(t: UiChronicledTarget, v: number) {
		t.current = v;
		const top = levels.target.at(-1)!;
		if (t.target <= v && v < top) t.target = v + 1;
	}
	async function addTarget() {
		o.targets.push(newChronicledTarget(o.path));
		forgetAssumed();
		await tick();
		document.getElementById(`name-${uid}-${o.targets.length - 1}`)?.focus();
	}
	// The Fate Point stays toward its item; one toward the item removed is lost.
	async function removeTarget(j: number) {
		o.targets.splice(j, 1);
		if (o.banner.toward === j) {
			o.banner.toward = 0;
			o.banner.fatePoints = 0;
		} else if (o.banner.toward > j) o.banner.toward--;
		forgetAssumed();
		await tick();
		document.getElementById(`name-${uid}-${Math.max(0, j - 1)}`)?.focus();
	}
</script>

<div class="space-y-3">
	{#if !off}
		<Segmented
			legend="Designated Items"
			size="sm"
			bind:value={() => o.path, setPath}
			options={[
				{ value: 'character', label: 'Characters' },
				{ value: 'weapon', label: 'Weapons' }
			]}
		/>
		<FieldIssues issues={store.issuesAt(`${path}.path`)} />

		{#each o.targets as t, j (j)}
			<div class="space-y-2 {many ? 'border-l-2 border-line pl-3' : ''}">
				<div class="flex items-end gap-2">
					<div class="min-w-0 grow">
						<label for="name-{uid}-{j}" class="block text-sm font-medium">
							{o.path === 'character' ? 'Character' : 'Weapon'}{many
								? ` ${String.fromCharCode(65 + j)}`
								: ''}
						</label>
						<input
							id="name-{uid}-{j}"
							class="mt-1 w-full field"
							bind:value={t.name}
							maxlength={MAX_NAME_LENGTH}
							placeholder={defaultChronicledName(o, index, j)}
							autocomplete="off"
						/>
					</div>
					{#if many}
						<button
							type="button"
							class="mb-1 btn-icon hover:text-danger"
							aria-label="Remove {names[j]} from this wish"
							onclick={() => removeTarget(j)}
						>
							✕
						</button>
					{/if}
				</div>
				<div class="flex flex-wrap gap-4">
					<div>
						<label for="cur-{uid}-{j}" class="block text-sm font-medium">Current</label>
						<select
							id="cur-{uid}-{j}"
							class="mt-1 field"
							bind:value={() => t.current, (v) => setCurrent(t, v)}
							aria-invalid={store.issuesAt(`${path}.targets.${j}.current`).length > 0 || undefined}
						>
							{#each levels.current as v (v)}
								<option value={v}>{levelLabel(v)}</option>
							{/each}
						</select>
					</div>
					<div>
						<label for="tgt-{uid}-{j}" class="block text-sm font-medium">Target</label>
						<select
							id="tgt-{uid}-{j}"
							class="mt-1 field"
							bind:value={t.target}
							aria-invalid={store.issuesAt(`${path}.targets.${j}.target`).length > 0 || undefined}
						>
							{#each levels.target as v (v)}
								<option value={v} disabled={v <= t.current}>{levelLabel(v)}</option>
							{/each}
						</select>
					</div>
				</div>
				<FieldIssues issues={levelIssues(j)} />
			</div>
		{/each}

		<div class="space-y-1">
			<button
				type="button"
				class="btn"
				disabled={o.targets.length >= most}
				title={o.targets.length >= most
					? `The wish has ${most} 5★ ${noun}s; raise its count below to want more`
					: undefined}
				onclick={addTarget}
			>
				+ Another {noun} from this wish
			</button>
			<FieldIssues issues={store.issuesAt(`${path}.targets`)} />
		</div>

		{#if firstChronicled}
			<div class="space-y-2">
				<div class="flex flex-wrap gap-4">
					<Segmented
						legend={many ? 'Fate Points' : 'Fate Points toward this item'}
						size="sm"
						bind:value={o.banner.fatePoints}
						options={[
							{ value: 0, label: '0' },
							{ value: 1, label: '1' }
						]}
					/>
					{#if many && o.banner.fatePoints === 1}
						<div>
							<label for="toward-{uid}" class="block text-sm font-medium">Toward</label>
							<select id="toward-{uid}" class="mt-1 field" bind:value={o.banner.toward}>
								{#each names as name, j (j)}
									<option value={j}>{name}</option>
								{/each}
							</select>
						</div>
					{/if}
				</div>
				<FieldIssues
					issues={[
						...store.issuesAt(`${path}.banner.fatePoints`),
						...store.issuesAt(`${path}.banner.toward`)
					]}
				/>
			</div>
		{/if}
	{/if}

	<FourStarTargets {index} />

	{#if shows.items5 || shows.characters4 || shows.weapons4}
		<fieldset class="space-y-2 rounded-lg border border-line p-3">
			<legend class="px-1 text-sm font-medium">On this wish</legend>
			{#if poolNote}<p class="text-xs text-muted">{poolNote}</p>{/if}
			<div class="flex flex-wrap gap-4">
				{#if shows.items5}
					<NumberField
						label="5★ {noun}s"
						bind:value={o.pool[items5]}
						min={RANGE[items5][0]}
						max={RANGE[items5][1]}
						hint={many ? 'Your items included' : 'Your item included'}
						issues={store.issuesAt(`${path}.pool.${items5}`)}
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
				{#if shows.items5 && o.path === 'weapon'}Names Forged Beneath Blazing Skies has 5 5★
					weapons.{/if}
				{#if shows.characters4 || (shows.items5 && o.path === 'character')}Names Forged Beneath
					Blazing Skies has 5 and 4 characters, Ode to the Dawn Breeze 6 and 13, the Lightrace Wish
					Heavenlit Prophecy 5 and 50.{/if}
				{#if shows.weapons4}Past wishes had 18 to 23 4★ weapons, the 18 standard ones included;
					count them in the wish's Details.{/if}
			</p>
			{#if payback !== null}
				<p class="text-xs text-muted" aria-live="polite">
					With the slider alone, 4★ Starglitter over 90 pulls here pays back about
					<span class="tabular-nums">{(payback * 100).toFixed(1)}%</span> of their cost.
				</p>
			{/if}
		</fieldset>
	{/if}

	<Chips {o} {index} {names} />

	{#if info}
		<p class="text-sm transition-opacity" class:opacity-70={store.computing}>
			<span class="font-medium">Strategy:</span>
			{firstDesignation(info)}, then designate for the fewest 5★s on average.
		</p>
		<details class="text-sm transition-opacity" class:opacity-70={store.computing}>
			<summary class="cursor-pointer text-muted select-none">How it designates</summary>
			<ul class="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted">
				{#each info.rules as line, i (i)}<li>{line}</li>{/each}
			</ul>
		</details>
	{/if}
</div>
