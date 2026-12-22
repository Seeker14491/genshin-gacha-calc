<script lang="ts">
	// One tracked 4★ (PLAN.md §1.8, §4.2): its name, Character | Weapon, a weapon's copies to count up
	// to and pool, and its role on each objective, which says where its copies come from.
	import {
		FOUR_STAR_ROLES,
		fourStarName,
		WEAPON_COPIES_RANGE,
		type FourStarRole
	} from '#lib/engine/index.js';
	import { store } from '#lib/state/plan.svelte.js';
	import {
		characterPhaseLinks,
		fourStarRole,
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
	 * An Event Wish features 4★s of its own type only. Where it doesn't feature a weapon, that weapon's
	 * pool settles whether it drops, so the row offers only that role. A standard weapon is in every
	 * Chronicled Wish's list (PLAN.md §1.8), so its row there is locked.
	 */
	function options(i: number) {
		const kind = objectives[i].kind;
		const never = f.limited ? 'off-banner' : 'none';
		const roles = FOUR_STAR_ROLES[kind].filter(
			(r) => f.type === 'character' || kind === 'chronicled' || r !== never
		);
		return roles.map((r) => {
			const why =
				r === 'featured' && kind !== f.type
					? `A ${WISH[kind]} Wish features 4★ ${kind}s only`
					: r === 'none' && kind === 'chronicled' && f.type === 'weapon' && !f.limited
						? 'Every Chronicled Wish so far has listed all the standard 4★ weapons'
						: undefined;
			return { value: r, label: LABEL[r], disabled: why !== undefined, title: why };
		});
	}
	const featuredSomewhere = $derived(
		objectives.some((_, i) => fourStarRole(store.plan, f, i) === 'featured')
	);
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
	{#if objectives.length}
		<ul class="space-y-2.5">
			{#each objectives as o, i (o.id)}
				<li
					class="series border-l-4 border-l-(--s) pl-2.5"
					style:--sl={objectiveColor(i).light}
					style:--sd={objectiveColor(i).dark}
				>
					{#if links[i] >= 0}
						<p class="text-sm">
							<span class="font-medium">{i + 1}. {objectiveTitle(o, i)} · {WISH[o.kind]}</span>
							<span class="block text-muted">
								{LABEL[fourStarRole(store.plan, f, i)]}, as on card {links[i] + 1}: the same phase
							</span>
						</p>
					{:else}
						<Segmented
							legend="{i + 1}. {objectiveTitle(o, i)} · {WISH[o.kind]}"
							size="sm"
							bind:value={
								() => fourStarRole(store.plan, f, i), (r) => store.setFourStarRole(index, i, r)
							}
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
					onclick={() => store.onlyWhenFeatured(index)}
				>
					Only when featured
				</button>
				<span class="text-xs text-muted">
					New this version? It drops off-banner only from the next one.
				</span>
			</div>
		{/if}
	{:else}
		<p class="text-xs text-muted">Its copies come from your objectives' pulls: add one above.</p>
	{/if}
</div>
