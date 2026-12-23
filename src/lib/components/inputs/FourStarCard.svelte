<script lang="ts">
	// One tracked 4★ (PLAN.md §1.8, §4.2): its name, Character | Weapon, a weapon's copies to count up
	// to and pool, and its role on each objective, which says where its copies come from.
	import { fourStarName, WEAPON_COPIES_RANGE, type FourStarRole } from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		characterPhaseLinks,
		fourStarRoles,
		goalCardFor,
		levelName,
		MAX_NAME_LENGTH,
		objectiveTitle
	} from '#lib/state/schema.js';
	import { objectiveColor } from '../charts/palette';
	import FieldIssues from './FieldIssues.svelte';
	import NumberField from './NumberField.svelte';
	import Segmented from './Segmented.svelte';

	let {
		index,
		onremove
	}: {
		index: number;
		/** Removes the 4★, and puts the focus somewhere that stays (FourStarList). */
		onremove: () => void;
	} = $props();

	const uid = $props.id();
	const f = $derived(store.plan.fourStars[index]);
	const path = $derived(`fourStars.${index}`);
	const title = $derived(fourStarName(f.name, f.type, index));
	const objectives = $derived(store.plan.objectives);
	/** A character card on the phase of an earlier one takes that card's role (PLAN.md §1.7). */
	const links = $derived(characterPhaseLinks(objectives));
	const cardTitle = (i: number) => objectiveTitle(objectives[i], i, store.plan.fourStars);
	/** The card its target is on, or −1. */
	const goalCard = $derived(objectives.findIndex((o) => o.id === f.goal?.on));
	const LABEL: Record<FourStarRole, string> = {
		featured: 'Featured',
		'off-banner': 'Off-banner',
		'in-list': 'In this wish',
		none: 'None'
	};
	const WISH = {
		character: 'Character Event',
		weapon: 'Weapon Event',
		chronicled: 'Chronicled Wish'
	};

	/**
	 * The objectives with a row. A Character Event Wish never features a weapon, so the weapon's pool
	 * alone settles its role there (`settled`): shown as text, or left out when it is None. Every other
	 * row has a choice for the 4★'s type.
	 */
	const roles = $derived(fourStarRoles(store.plan, f));
	const rows = $derived(
		objectives.flatMap((o, i) => {
			const settled = f.type === 'weapon' && o.kind === 'character';
			if (settled && f.limited) return [];
			return [{ o, i, settled, role: roles[i].role, wanted: goalCardFor(store.plan, f, i) }];
		})
	);

	/** Why a row shows its role as text: a target or its phase decides it, or the weapon's pool. */
	const because = (i: number, wanted: number) =>
		wanted === i
			? ', as its target is on this card'
			: wanted >= 0
				? `, as its target is on card ${wanted + 1}: the same phase`
				: links[i] >= 0
					? `, as on card ${links[i] + 1}: the same phase`
					: '';

	/**
	 * The roles a row offers: only those a 4★ of this type can have on that wish (PLAN.md §1.8). One
	 * that the pool or another row blocks for now is disabled, saying why; on a Weapon Event Wish the
	 * pool's other role is left out instead, as Weapon pool right above settles it for every row.
	 */
	function options(i: number) {
		const { kind } = objectives[i];
		const { blocked } = roles[i];
		const weapon = f.type === 'weapon';
		const offered: FourStarRole[] =
			kind === 'chronicled'
				? ['in-list', 'none']
				: kind === f.type
					? ['featured', 'off-banner', 'none']
					: ['off-banner', 'none'];
		const why =
			kind === 'chronicled'
				? 'Every Chronicled Wish so far has listed all the standard 4★ weapons'
				: blocked === 'none'
					? roles.slice(0, i).some((r) => r.role === 'off-banner')
						? 'Off-banner on an earlier card, and a 4★ never leaves that pool'
						: 'Featured two phases before or earlier, so off-banner by now'
					: 'None on an earlier card of this phase, and so on all of it';
		return offered
			.filter((r) => !(weapon && kind !== 'chronicled' && r === blocked))
			.map((r) => ({
				value: r,
				label: LABEL[r],
				...(r === blocked && { disabled: true, title: why })
			}));
	}
	const featuredSomewhere = $derived(roles.some((r) => r.role === 'featured'));
</script>

<div class="flex items-center gap-1 border-b border-line py-1.5 pr-2 pl-4">
	<span class="min-w-0 flex-1 truncate text-sm font-medium">{title}</span>
	<button
		type="button"
		class="btn-icon hover:text-danger"
		aria-label="Remove {title}"
		data-remove
		onclick={onremove}
	>
		✕
	</button>
</div>
<div class="space-y-3 p-4">
	<div class="flex flex-wrap items-end gap-x-4 gap-y-3">
		<div class="min-w-0 flex-1 basis-40">
			<label for="name-{uid}" class="block text-sm font-medium">
				4★ {f.type === 'character' ? 'character' : 'weapon'}
			</label>
			<input
				id="name-{uid}"
				class="mt-1 w-full field"
				bind:value={f.name}
				maxlength={MAX_NAME_LENGTH}
				placeholder={fourStarName('', f.type, index)}
				autocomplete="off"
			/>
		</div>
		<Segmented
			legend="Type of {title}"
			legendHidden
			size="sm"
			bind:value={() => f.type, (t) => store.setFourStarType(index, t)}
			options={[
				{ value: 'character', label: 'Character' },
				{ value: 'weapon', label: 'Weapon' }
			]}
		/>
	</div>
	<FieldIssues issues={[...store.issuesAt(`${path}.id`), ...store.issuesAt(`${path}.type`)]} />
	{#if f.goal && goalCard >= 0}
		<p class="text-sm">
			Pulling for <strong>{levelName(f.type, f.goal.target)}</strong> on card {goalCard + 1}.
		</p>
	{/if}
	{#if f.type === 'weapon'}
		<NumberField
			label="Count up to this many copies"
			bind:value={f.copies}
			min={WEAPON_COPIES_RANGE[0]}
			max={WEAPON_COPIES_RANGE[1]}
			issues={store.issuesAt(`${path}.copies`)}
		/>
		<Segmented
			legend="Weapon pool"
			size="sm"
			bind:value={
				() => (f.limited ? 'limited' : 'standard'), (pool) => (f.limited = pool === 'limited')
			}
			options={[
				{ value: 'standard', label: 'Standard' },
				{ value: 'limited', label: 'Limited' }
			]}
		/>
	{/if}
	{#if rows.length}
		<ul class="space-y-2.5">
			{#each rows as { o, i, settled, role, wanted } (o.id)}
				<li
					class="series border-l-4 border-l-(--s) pl-2.5"
					style:--sl={objectiveColor(i).light}
					style:--sd={objectiveColor(i).dark}
				>
					{#if settled || links[i] >= 0 || wanted >= 0}
						<p class="text-sm">
							<span class="font-medium">{i + 1}. {cardTitle(i)} · {WISH[o.kind]}</span>
							<span class="block text-muted">
								{LABEL[role]}{settled ? '' : because(i, wanted)}
							</span>
						</p>
					{:else}
						<Segmented
							legend="{i + 1}. {cardTitle(i)} · {WISH[o.kind]}"
							size="sm"
							bind:value={() => role, (r) => store.setFourStarRole(index, i, r)}
							options={options(i)}
						/>
					{/if}
					<FieldIssues issues={store.issuesAt(`${path}.roles.${i}`)} />
				</li>
			{/each}
		</ul>
		{#if f.type === 'character'}
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
				<button
					type="button"
					class="btn px-2 py-1 text-xs"
					disabled={!featuredSomewhere}
					title={featuredSomewhere ? undefined : 'No objective features it'}
					onclick={() => store.newThisVersion(index)}
				>
					New this version
				</button>
				<span class="text-xs text-muted">
					A new 4★ drops off-banner only from the next version.
				</span>
			</div>
		{/if}
	{:else if objectives.length}
		<p class="text-xs text-muted">
			A limited weapon comes only from Weapon Event and Chronicled Wishes: add one above.
		</p>
	{:else}
		<p class="text-xs text-muted">Its copies come from your objectives' pulls: add one above.</p>
	{/if}
</div>
