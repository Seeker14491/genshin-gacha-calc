// The planner's editable state (PLAN.md §4.2, §4.4): a superset of the engine's PlanInput that also
// holds the budget cards, display settings and the counter helper's history. Plain JSON, so it
// autosaves, goes into share links and survives schema changes through `sanitizePlan`.
import {
	CHRONICLED_POOL,
	CURRENCY_SOURCES,
	EVENT_POOL,
	currencyToPulls,
	DEFAULT_COUNTER2_WIN,
	COPY_CAP,
	defaultFourStarRole,
	FEATURED_COUNT,
	FIVE_STAR_RESULTS,
	FOUR_STAR_ROLES,
	fourStarName,
	isFeaturedFourStars,
	MAX_HISTORY,
	MAX_WEAPON_COPIES,
	type ChronicledObjective,
	type ChronicledPath,
	type ConsLevel,
	type Counter,
	type CounterEvidence,
	type CurrencyBreakdown,
	type CurrencySource,
	type FeaturedFourStars,
	type FiveStarResult,
	type FourStarRole,
	type FourStarType,
	type Issue,
	type PlanInput,
	type Precision,
	type WeaponSlot,
	type WeaponTarget
} from '#lib/engine/index.js';

export const SCHEMA_VERSION = 1;
/** One categorical chart hue per objective, never cycled (components/charts/palette.ts). */
export const MAX_OBJECTIVES = 8;
export const MAX_NAME_LENGTH = 60;
export const DEFAULT_MAXED_SHARE = 0.5;
/** Tracked 4★s (PLAN.md §1.8). */
export const MAX_FOUR_STARS = 8;
/** Budget cards (PLAN.md §1.6). */
export const MAX_BUDGET_PARTS = 8;
/**
 * The most a budget field takes: far past any plan's pulls, and small enough that every card's
 * amounts summed stay exact in a double (beyond 2⁵³ a sum rounds, and with it the Starglitter left
 * over).
 */
export const MAX_BUDGET_AMOUNT = 1_000_000_000;

export interface UiCharacter {
	kind: 'character';
	id: string;
	name: string;
	current: ConsLevel;
	target: number;
	/** Optional starting levels for Starglitter, read on a phase's first character card. */
	featured4?: FeaturedFourStars;
	/** On the same phase as the card above it (see `UiObjective`). */
	phaseJoined: boolean;
	/** Off: the card wants only its 4★ targets (`UiGoal`), and keeps its 5★ fields unread. */
	fiveStar?: false;
}

export interface UiWeapon {
	kind: 'weapon';
	id: string;
	primary: WeaponTarget;
	/** "Also want the other featured weapon"; null when not wanted. */
	secondary: WeaponTarget | null;
	/**
	 * Used only while this is the first weapon card (the live banner), and the chart only with a
	 * Fate Point: without one, re-charting is free and the chart changes nothing.
	 */
	banner: { fatePoints: 0 | 1; charted: WeaponSlot };
	/** On the same phase as the card above it (see `UiObjective`). */
	phaseJoined: boolean;
	/** As on a character card. */
	fiveStar?: false;
}

/** One item a Chronicled card wants. */
export interface UiChronicledTarget {
	name: string;
	/** As on a character card (−1 = not owned) or a weapon card (0 = none), by the card's path. */
	current: number;
	target: number;
}

/** The items wanted from one Chronicled or Lightrace Wish, all of one path. */
export interface UiChronicled {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	/** Never empty; in the order min-E breaks its ties by (PLAN.md §1.7). */
	targets: UiChronicledTarget[];
	/**
	 * Used only while this is the first Chronicled card (the live wish): its Fate Points, toward
	 * target `toward` (read with several targets and a Fate Point).
	 */
	banner: { fatePoints: 0 | 1; toward: number };
	/**
	 * The wish's 5★ characters and 5★ weapons (the card's items among them), 4★ characters and 4★
	 * weapons. The 5★ count of the card's path is read with several targets, and on a character
	 * path in Starglitter mode; Starglitter mode reads the 4★ characters, and a tracked 4★ in the
	 * wish's list the 4★s of its type. Null while a field is empty.
	 */
	pool: {
		characters5: number | null;
		weapons5: number | null;
		characters4: number | null;
		weapons4: number | null;
	};
	/** On the same phase as the card above it (see `UiObjective`). */
	phaseJoined: boolean;
	/** As on a character card. */
	fiveStar?: false;
}

/**
 * Every card has `phaseJoined`: on the same phase as the card above it (PLAN.md §1.7), so a phase is
 * a run of cards, each joined to the one before, and a card joined to neither neighbor is a phase
 * of its own. Never set on the first card. Character cards on one phase feature the same 4★s, which
 * Starglitter mode and tracked 4★s read (`characterPhaseLinks`); the list shows the phases only
 * then, and keeps them while hidden.
 */
export type UiObjective = UiCharacter | UiWeapon | UiChronicled;

/** One budget card (PLAN.md §1.6): pulls from one source, such as those on hand or a coming version's. */
export interface UiBudgetPart {
	id: string;
	/** Shown while there are two or more cards; empty takes the default (`budgetPartName`). */
	label: string;
	/** Counted in the total. A lone card always is (`partCounted`). */
	on: boolean;
	mode: 'pulls' | 'currency';
	/** Direct mode; null while the field is empty. */
	pulls: number | null;
	currency: {
		amounts: Record<CurrencySource, number | null>;
		include: Record<CurrencySource, boolean>;
	};
}

export interface UiBudget {
	/** The cards, summed while counted (`budgetView`). Never empty. */
	parts: UiBudgetPart[];
	/** Count Starglitter from the plan's own pulls (PLAN.md §2.6); the budget is then in fates. */
	starglitter: {
		on: boolean;
		/** Share of each group of non-target characters taken as already at C6 (the slider, 0–1). */
		maxedShare: number;
	};
}

export interface UiEventPool {
	standard5: number | null;
	characters4: number | null;
	weapons4: number | null;
}

/** A banner's 4★ state at the start (PLAN.md §1.8); Unknown unless `known`. */
export interface UiFourStarStart {
	known: boolean;
	pity: number | null;
	guaranteed: boolean;
}

/** A tracked 4★'s target: the plan pulls for it too, on one of its cards (PLAN.md §1.9). */
export interface UiGoal {
	/** The objective's id. The 4★ is featured there, or in the wish's list (`fourStarRoles`). */
	on: string;
	/** As on a card of the 4★'s type: −1 or 0 = not owned, then C0–C6 or R1–R5. */
	current: number;
	target: number;
}

/** A 4★ whose copies the plan's pulls give (PLAN.md §1.8, §4.2). */
export interface UiFourStar {
	id: string;
	name: string;
	type: FourStarType;
	/** Roles set by objective id; any other objective takes the default (`fourStarRole`). */
	roles: Record<string, FourStarRole>;
	/**
	 * A limited weapon, which drops only where an Event Wish features it or a Chronicled Wish lists it;
	 * a standard one drops on every wish (PLAN.md §1.8). Kept here rather than read off the roles, so that no two
	 * objectives can disagree about it. Not read on a character.
	 */
	limited: boolean;
	/** A weapon's copies to count up to, past R5 for more than one of it. Not read on a character. */
	copies: number | null;
	goal?: UiGoal;
}

export interface UiPlan {
	v: typeof SCHEMA_VERSION;
	start: {
		character: {
			pity: number | null;
			guaranteed: boolean;
			counter: Counter | 'unknown' | CounterEvidence;
			fourStar: UiFourStarStart;
		};
		weapon: { pity: number | null; guaranteed: boolean; fourStar: UiFourStarStart };
		/** Shared by the Chronicled and Lightrace Wishes, whose 4★s have no guarantee. */
		chronicled: { pity: number | null; fourStar: Omit<UiFourStarStart, 'guaranteed'> };
	};
	objectives: UiObjective[];
	/** Tracked 4★s, in the order they were added. */
	fourStars: UiFourStar[];
	/**
	 * The Event Wishes' pools (an advanced setting, read by Starglitter mode and tracked 4★s); null
	 * follows the defaults (`EVENT_POOL`), so a saved plan or a link keeps up with them. A field is
	 * null while empty.
	 */
	pools: UiEventPool | null;
	budget: UiBudget;
	settings: {
		/** 50/50 win chance at Radiance counter 2; null follows the model default. */
		counter2Win: number | null;
		precision: Precision;
		/** The starting state shows every input, not only those the plan reads. */
		allStarts: boolean;
	};
	/** The counter helper's entries, kept locally so it reopens where it was left. */
	history: CounterHistory;
}

export interface CounterHistory {
	/** Character Event 5★ results, newest first. */
	results: FiveStarResult[];
	/** The results go back to 5.0: there were no earlier ones. */
	sinceV5: boolean;
	/** The last 5★ before 5.0 was a lost 50/50, so a guarantee carried over; null until answered. */
	lostBeforeV5: boolean | null;
}

export function newId(taken: Iterable<string> = []): string {
	const used = new Set(taken);
	for (;;) {
		const id = Math.random().toString(36).slice(2, 8);
		if (id.length === 6 && !used.has(id)) return id;
	}
}

export function newCharacter(taken: Iterable<string> = []): UiCharacter {
	return {
		kind: 'character',
		id: newId(taken),
		name: '',
		current: -1,
		target: 0,
		phaseJoined: false
	};
}

export function newWeapon(taken: Iterable<string> = []): UiWeapon {
	return {
		kind: 'weapon',
		id: newId(taken),
		primary: { name: '', current: 0, target: 1 },
		secondary: null,
		banner: { fatePoints: 0, charted: 'primary' },
		phaseJoined: false
	};
}

/** The lowest current level and the target above it, by path. */
export const chronicledLevels = (path: ChronicledPath) =>
	path === 'character' ? { current: -1, target: 0 } : { current: 0, target: 1 };

/** The highest level, by path or 4★ type. */
export const TOP_LEVEL = { character: 6, weapon: MAX_WEAPON_COPIES } as const;

/** A level's name, by path or 4★ type. */
export const levelName = (path: ChronicledPath, v: number): string =>
	path === 'character' ? (v < 0 ? 'Not owned' : `C${v}`) : v === 0 ? 'None' : `R${v}`;

export const newChronicledTarget = (path: ChronicledPath): UiChronicledTarget => ({
	name: '',
	...chronicledLevels(path)
});

export function newChronicled(taken: Iterable<string> = []): UiChronicled {
	return {
		kind: 'chronicled',
		id: newId(taken),
		path: 'character',
		targets: [newChronicledTarget('character')],
		banner: { fatePoints: 0, toward: 0 },
		pool: { ...CHRONICLED_POOL.default },
		phaseJoined: false
	};
}

/** The wish's 5★ count of the card's path: what a non-designated 5★ is one of. */
export const chronicledItemsField = (path: ChronicledPath) =>
	path === 'character' ? ('characters5' as const) : ('weapons5' as const);

/**
 * Most targets the card can have: the wish's 5★ items of its path (the default while the field is
 * empty or out of range).
 */
export function maxChronicledTargets(o: UiChronicled): number {
	const field = chronicledItemsField(o.path);
	const x = o.pool[field];
	const [lo, hi] = CHRONICLED_POOL.range[field];
	return x !== null && Number.isInteger(x) && x >= lo && x <= hi
		? x
		: CHRONICLED_POOL.default[field];
}

export function newFourStar(taken: Iterable<string> = []): UiFourStar {
	return {
		id: newId(taken),
		name: '',
		type: 'character',
		roles: {},
		limited: false,
		copies: COPY_CAP.weapon
	};
}

const ALL_CURRENCY = Object.fromEntries(CURRENCY_SOURCES.map((s) => [s, true])) as Record<
	CurrencySource,
	boolean
>;

/** A direct card with `pulls`; another one starts empty. */
export function newBudgetPart(
	taken: Iterable<string> = [],
	pulls: number | null = null
): UiBudgetPart {
	return {
		id: newId(taken),
		label: '',
		on: true,
		mode: 'pulls',
		pulls,
		currency: {
			amounts: Object.fromEntries(CURRENCY_SOURCES.map((s) => [s, 0])) as Record<
				CurrencySource,
				number | null
			>,
			include: { ...ALL_CURRENCY }
		}
	};
}

const unknownFourStar = (): UiFourStarStart => ({ known: false, pity: 0, guaranteed: false });

export function defaultPlan(): UiPlan {
	return {
		v: SCHEMA_VERSION,
		start: {
			character: { pity: 0, guaranteed: false, counter: 'unknown', fourStar: unknownFourStar() },
			weapon: { pity: 0, guaranteed: false, fourStar: unknownFourStar() },
			chronicled: { pity: 0, fourStar: { known: false, pity: 0 } }
		},
		objectives: [newCharacter()],
		fourStars: [],
		pools: null,
		budget: {
			parts: [newBudgetPart([], 100)],
			starglitter: { on: false, maxedShare: DEFAULT_MAXED_SHARE }
		},
		settings: { counter2Win: null, precision: 2, allStarts: false },
		history: { results: [], sinceV5: false, lostBeforeV5: null }
	};
}

export function budgetPartName(p: UiBudgetPart, index: number): string {
	return p.label.trim() || `Budget ${index + 1}`;
}

/** Display names as the engine defaults them (keep in sync with `normalizePlan`). */
export function characterName(o: UiCharacter, index: number): string {
	return o.name.trim() || `Character ${index + 1}`;
}

export const defaultWeaponName = (slot: WeaponSlot, index: number) =>
	slot === 'primary' ? `Weapon ${index + 1}` : 'Other featured weapon';

export function weaponNames(o: UiWeapon, index: number): Record<WeaponSlot, string> {
	return {
		primary: o.primary.name.trim() || defaultWeaponName('primary', index),
		secondary: o.secondary?.name.trim() || defaultWeaponName('secondary', index)
	};
}

/** A Chronicled target's name when left blank: by the card's place, lettered on a card of several. */
export function defaultChronicledName(o: UiChronicled, index: number, target: number): string {
	const letter = o.targets.length > 1 ? String.fromCharCode(65 + target) : '';
	return `${o.path === 'character' ? 'Character' : 'Weapon'} ${index + 1}${letter}`;
}

/** Each target's display name, in the card's order. */
export const chronicledNames = (o: UiChronicled, index: number): string[] =>
	o.targets.map((x, j) => x.name.trim() || defaultChronicledName(o, index, j));

/** A tracked 4★ with a target on some card, and its place in the plan's list. */
export interface GoalOn {
	f: UiFourStar & { goal: UiGoal };
	j: number;
}

/** The 4★s with a target on objective `id`, as tracked. */
export const goalsOn = (fourStars: readonly UiFourStar[], id: string): GoalOn[] =>
	fourStars.flatMap((f, j) => (f.goal?.on === id ? [{ f: f as GoalOn['f'], j }] : []));

/** An objective's title, as on its card: its 5★s, or its 4★ targets on one that wants only those. */
export function objectiveTitle(
	o: UiObjective,
	index: number,
	fourStars: readonly UiFourStar[] = []
): string {
	if (o.fiveStar === false) {
		const names = goalsOn(fourStars, o.id).map(({ f, j }) => fourStarName(f.name, f.type, j));
		if (names.length) return names.join(' + ');
	}
	if (o.kind === 'character') return characterName(o, index);
	if (o.kind === 'chronicled') return chronicledNames(o, index).join(' + ');
	const n = weaponNames(o, index);
	return o.secondary ? `${n.primary} + ${n.secondary}` : n.primary;
}

/** Only Starglitter mode and tracked 4★s read the phases (PLAN.md §1.7), so only then are they shown. */
export const phasesRead = (plan: UiPlan) => plan.budget.starglitter.on || plan.fourStars.length > 0;

/** Each card's phase, numbered from 0 in plan order: a card joined to the one above is on its phase. */
export function phaseOf(objectives: readonly UiObjective[]): number[] {
	let phase = -1;
	return objectives.map((o, i) => (i > 0 && o.phaseJoined ? phase : ++phase));
}

/** Each phase's first and last card, in plan order; a card alone on its phase is one too. */
export function phaseRuns(objectives: readonly UiObjective[]): { start: number; end: number }[] {
	const runs: { start: number; end: number }[] = [];
	phaseOf(objectives).forEach((p, i) => {
		if (runs[p]) runs[p].end = i;
		else runs[p] = { start: i, end: i };
	});
	return runs;
}

/**
 * For each card, the previous character card when it is on the same phase, else −1: the link the
 * engine reads (`samePhase`, PLAN.md §1.7). Linked cards feature the same 4★s.
 */
export function characterPhaseLinks(objectives: readonly UiObjective[]): number[] {
	const phase = phaseOf(objectives);
	let previous = -1;
	return objectives.map((o, i) => {
		if (o.kind !== 'character') return -1;
		const link = previous >= 0 && phase[previous] === phase[i] ? previous : -1;
		previous = i;
		return link;
	});
}

/** The card whose 4★ settings card `i` reads: its phase's first character card, or itself. */
export function phaseRoot(links: readonly number[], i: number): number {
	while (links[i] >= 0) i = links[i];
	return i;
}

/** Sets each card's `phaseJoined` from its phase (−1 for a new one of its own). */
function setPhases(list: UiObjective[], phase: number[]): void {
	list.forEach((o, i) => {
		const joined = i > 0 && phase[i] >= 0 && phase[i] === phase[i - 1];
		if (o.phaseJoined !== joined) o.phaseJoined = joined;
	});
}

/**
 * Each phase reads featured levels and tracked roles from its first character card. When a
 * move or removal changes that card, copy the old settings to the new first card, clearing
 * any stale overrides there. A phase moved whole or split in two keeps its cards' settings.
 */
function carryPhaseSettings(
	before: readonly UiObjective[],
	old: readonly number[],
	list: readonly UiObjective[],
	phase: readonly number[],
	fourStars: readonly UiFourStar[]
): void {
	/** Each phase's first character card before, by phase. */
	const first = new Map<number, Pick<UiCharacter, 'id' | 'featured4'>>();
	before.forEach((o, i) => {
		if (o.kind === 'character' && !first.has(old[i]))
			first.set(old[i], { id: o.id, featured4: o.featured4 });
	});
	// A card moved into another phase can come first there and still be read for its own.
	const roles = fourStars.map((f) => ({ ...f.roles }));
	const done = new Set<number>();
	list.forEach((o, i) => {
		const p = phase[i];
		if (o.kind !== 'character' || p < 0 || done.has(p)) return;
		done.add(p);
		const source = first.get(p);
		if (!source || source.id === o.id) return;
		const holder = source.id;
		// Moving or removing the first character must not change the phase's starting levels.
		if (source.featured4) o.featured4 = [...source.featured4];
		else delete o.featured4;
		fourStars.forEach((f, j) => {
			// Own entries only: an id like `constructor` must not read Object's.
			if (Object.hasOwn(roles[j], holder)) f.roles[o.id] = roles[j][holder];
			else delete f.roles[o.id];
		});
	});
}

/**
 * Moves the card at `from` to `to` (PLAN.md §4.2). It stays on its phase while it lands next to
 * another of its cards, joins the phase it lands inside, and is on a phase of its own anywhere else.
 * So the ↑/↓ buttons reorder a phase's cards, and take a card out past its first or last. The
 * 4★ settings on each phase stay as they were (`carryPhaseSettings`).
 */
export function moveObjective(
	list: UiObjective[],
	from: number,
	to: number,
	fourStars: readonly UiFourStar[] = []
): void {
	if (to < 0 || to >= list.length || from === to) return;
	const cards = [...list];
	const old = phaseOf(list);
	const phase = [...old];
	const own = phase[from];
	list.splice(to, 0, ...list.splice(from, 1));
	phase.splice(from, 1);
	// Its neighbors where it lands (undefined at either end). −1 is a phase of its own.
	const before = phase[to - 1];
	const after = phase[to];
	phase.splice(to, 0, before === own || after === own ? own : before === after ? before : -1);
	setPhases(list, phase);
	carryPhaseSettings(cards, old, list, phase, fourStars);
}

/** Moves phase `from` to `to`, by their places in `phaseRuns`, past the phases between. */
export function movePhase(list: UiObjective[], from: number, to: number): void {
	const runs = phaseRuns(list);
	if (!runs[from] || !runs[to] || from === to) return;
	const { start, end } = runs[from];
	const cards = list.splice(start, end - start + 1);
	list.splice(to < from ? runs[to].start : runs[to].end + 1 - cards.length, 0, ...cards);
}

/**
 * Removes the card at `index`; the cards on either side stay joined only if it was joined to both.
 * The 4★ settings on its phase stay as they were (`carryPhaseSettings`); its own are left to drop.
 */
export function removeObjective(
	list: UiObjective[],
	index: number,
	fourStars: readonly UiFourStar[] = []
): UiObjective {
	const cards = [...list];
	const old = phaseOf(list);
	const phase = [...old];
	phase.splice(index, 1);
	const [o] = list.splice(index, 1);
	setPhases(list, phase);
	carryPhaseSettings(cards, old, list, phase, fourStars);
	return o;
}

/** Whether a 4★ of `type` can have `role` on `kind`: an Event Wish features 4★s of its own type only. */
const canHaveRole = (type: FourStarType, kind: UiObjective['kind'], role: unknown): boolean =>
	(FOUR_STAR_ROLES[kind] as readonly unknown[]).includes(role) &&
	(role !== 'featured' || kind === type);

/** The role a 4★ target needs on its card. */
const goalRole = (kind: UiObjective['kind']): FourStarRole =>
	kind === 'chronicled' ? 'in-list' : 'featured';

/** A tracked 4★'s role on an objective, and the role the others leave it unable to take there. */
export interface FourStarRow {
	role: FourStarRole;
	blocked: FourStarRole | null;
}

/**
 * A tracked 4★'s role on each objective: as set, else the default (PLAN.md §4.2), within what can
 * happen in the game (§1.8), so that no order of edits, moves or loads gives anything else. A
 * character card on the same phase as an earlier one features the same 4★s, so it takes that card's
 * role (`characterPhaseLinks`). A 4★ with a target is featured on the target's card, or in its list,
 * whatever was set there, and by default on no other: that is the wish it is wanted from.
 * - A standard weapon is off-banner on an Event Wish that doesn't feature it and in every Chronicled
 *   Wish's list. A limited one is never off-banner.
 * - A character drops off-banner from the version after its debut, and for good: on the Event Wishes
 *   that don't feature it, it is None up to some phase and off-banner from the next one on. That is
 *   at the latest the second phase after the first that features it.
 */
export function fourStarRoles(plan: UiPlan, f: UiFourStar): FourStarRow[] {
	const { objectives } = plan;
	const kinds = objectives.map((o) => o.kind);
	const links = characterPhaseLinks(objectives);
	const phase = phaseOf(objectives);
	const goalCard = objectives.findIndex((o) => o.id === f.goal?.on);
	const goalRoot = goalCard < 0 ? -1 : phaseRoot(links, goalCard);
	const set = objectives.map((o, i) => {
		if (i === goalRoot && canHaveRole(f.type, o.kind, goalRole(o.kind))) return goalRole(o.kind);
		// A plain read, which the state proxy tracks even before the role is set (`Object.hasOwn` isn't
		// tracked for a missing key). What an id inherits from Object is no role, so it can't pass.
		const role = f.roles[o.id];
		return role && canHaveRole(f.type, o.kind, role) ? role : undefined;
	});
	const asked = set.map((role, i) => {
		const byDefault = defaultFourStarRole(kinds, i, f.type);
		return role ?? (goalCard >= 0 && byDefault === 'featured' ? 'off-banner' : byDefault);
	});
	// A version has two phases, so a character is out by the second phase after one that featured it.
	const featured = asked.findIndex((role, i) => role === 'featured' && links[i] < 0);
	const lastNonePhase = featured < 0 ? Infinity : phase[featured] + 1;
	/** The Event cards set to `role`. */
	const setTo = (role: FourStarRole) =>
		objectives.flatMap((o, i) =>
			set[i] === role && o.kind !== 'chronicled' && links[i] < 0 ? [i] : []
		);
	// A None that was set says more than an Off-banner that wasn't: the cards before it are None too. An
	// Off-banner after a None on its phase isn't read, so it doesn't count.
	const nones = setTo('none').filter((i) => phase[i] <= lastNonePhase);
	const firstOff =
		setTo('off-banner').find((i) => !nones.some((j) => j < i && phase[j] === phase[i])) ??
		objectives.length;
	const lastNone = nones.findLast((i) => i < firstOff) ?? -1;

	const rows: FourStarRow[] = [];
	/** A character: in the off-banner pool by this card, or else the last phase it was None on. */
	let dropped = false;
	let nonePhase = -1;
	objectives.forEach((o, i) => {
		if (links[i] >= 0) {
			rows.push(rows[links[i]]);
			return;
		}
		const role = asked[i];
		if (f.type === 'weapon') {
			if (o.kind === 'chronicled')
				rows.push(f.limited ? { role, blocked: null } : { role: 'in-list', blocked: 'none' });
			else if (role === 'featured') rows.push({ role, blocked: f.limited ? 'off-banner' : 'none' });
			else
				rows.push(
					f.limited
						? { role: 'none', blocked: 'off-banner' }
						: { role: 'off-banner', blocked: 'none' }
				);
			return;
		}
		if (o.kind === 'chronicled') {
			rows.push({ role, blocked: null });
			return;
		}
		dropped ||= phase[i] > lastNonePhase;
		// One phase is one version, so its cards agree.
		const none = !dropped && nonePhase === phase[i];
		const blocked = dropped ? 'none' : none ? 'off-banner' : null;
		if (role === 'featured') {
			rows.push({ role, blocked });
			return;
		}
		const absent = none || (!dropped && (role === 'none' || (!set[i] && i < lastNone)));
		if (absent) nonePhase = phase[i];
		else dropped = true;
		rows.push({ role: absent ? 'none' : 'off-banner', blocked });
	});
	return rows;
}

/** A tracked 4★'s role on objective `index` (`fourStarRoles`). */
export const fourStarRole = (plan: UiPlan, f: UiFourStar, index: number): FourStarRole =>
	fourStarRoles(plan, f)[index].role;

// -- 4★ targets (PLAN.md §1.9, §4.2) --------------------------------------------------------------

/** The lowest current level and the target above it of a 4★ of `type`. */
export const goalLevels: (type: FourStarType) => { current: number; target: number } =
	chronicledLevels;

/** The card whose target decides `f`'s role on card `i`, or −1: its own, or one on its phase. */
export function goalCardFor(plan: UiPlan, f: UiFourStar, i: number): number {
	const card = plan.objectives.findIndex((o) => o.id === f.goal?.on);
	return card >= 0 && phaseRoot(characterPhaseLinks(plan.objectives), card) === i ? card : -1;
}

/** Whether objective `index` can still feature another 4★: three characters, or five weapons. */
function featuresMore(plan: UiPlan, index: number): boolean {
	const { kind } = plan.objectives[index];
	if (kind === 'chronicled') return true;
	return (
		plan.fourStars.filter((f) => fourStarRole(plan, f, index) === 'featured').length <
		FEATURED_COUNT[kind]
	);
}

/** Whether another 4★ can be tracked with a target on objective `index`. */
export const canAddGoal = (plan: UiPlan, index: number) =>
	plan.fourStars.length < MAX_FOUR_STARS && featuresMore(plan, index);

/** The tracked 4★s, by index, without a target yet that could have one on objective `index`. */
export function goalCandidates(plan: UiPlan, index: number): number[] {
	const { kind } = plan.objectives[index];
	const more = featuresMore(plan, index);
	return plan.fourStars.flatMap((f, j) =>
		!f.goal &&
		canHaveRole(f.type, kind, goalRole(kind)) &&
		(more || fourStarRole(plan, f, index) === goalRole(kind))
			? [j]
			: []
	);
}

/**
 * Gives `f` a target, moves it or takes it away (`goal` null). The role the target needs is stored
 * where its card reads it, so the 4★ keeps it without one, and its other roles stay as they read.
 */
export function setGoal(plan: UiPlan, f: UiFourStar, goal: UiGoal | null): void {
	const { objectives } = plan;
	const before = rolesByCard(plan, f);
	if (goal) f.goal = goal;
	else delete f.goal;
	const card = objectives.findIndex((o) => o.id === goal?.on);
	const root = card < 0 ? -1 : phaseRoot(characterPhaseLinks(objectives), card);
	if (root >= 0) {
		const { id, kind } = objectives[root];
		f.roles[id] = goalRole(kind);
		before.delete(id);
	}
	keepRoles(plan, f, before);
}

/** The role `f` reads on each card, by its id. */
const rolesByCard = (plan: UiPlan, f: UiFourStar) =>
	new Map(fourStarRoles(plan, f).map(({ role }, i) => [plan.objectives[i].id, role]));

/** Stores `f`'s role on each card of `before` that no longer reads as it did there. */
function keepRoles(plan: UiPlan, f: UiFourStar, before: ReadonlyMap<string, FourStarRole>): void {
	fourStarRoles(plan, f).forEach(({ role }, i) => {
		const { id } = plan.objectives[i];
		const was = before.get(id);
		if (was && role !== was) f.roles[id] = was;
	});
}

/**
 * Removes the card at `index` with its 4★ targets. Their 4★s keep the roles they read on the other
 * cards, which could change without the target, or with another card now the first of its kind.
 */
export function removeCard(plan: UiPlan, index: number): void {
	const { id } = plan.objectives[index];
	const wanted = goalsOn(plan.fourStars, id).map(({ f }) => ({ f, before: rolesByCard(plan, f) }));
	removeObjective(plan.objectives, index, plan.fourStars);
	for (const f of plan.fourStars) delete f.roles[id];
	for (const { f, before } of wanted) {
		delete (f as UiFourStar).goal;
		keepRoles(plan, f, before);
	}
}

/**
 * The later card that objective `index`'s 4★ targets belong on (PLAN.md §1.9), or −1: the last one
 * of its phase on the same wish, whose own pulls then bring copies too. The other way round, the
 * pulls for the 4★ can only waste that card's 5★s.
 */
export function laterGoalCard(plan: UiPlan, index: number): number {
	const { objectives, fourStars } = plan;
	const o = objectives[index];
	const goals = goalsOn(fourStars, o.id);
	const run = phaseRuns(objectives).find((r) => r.start <= index && index <= r.end)!;
	let last = run.end;
	while (last > index && objectives[last].kind !== o.kind) last--;
	if (!goals.length || last <= index) return -1;
	const role = goalRole(o.kind);
	const missing = goals.filter(({ f }) => fourStarRole(plan, f, last) !== role).length;
	if (!missing) return last;
	// Two Chronicled cards can be two wishes; two weapon cards on one phase are always one.
	if (o.kind !== 'weapon') return -1;
	const there = fourStars.filter((f) => fourStarRole(plan, f, last) === role).length;
	return there + missing <= FEATURED_COUNT.weapon ? last : -1;
}

/** Whether a tracked 4★ of `type` is in the list of the Chronicled objective at `index`. */
export const inWishList = (plan: UiPlan, index: number, type: FourStarType) =>
	plan.fourStars.some((f) => f.type === type && fourStarRole(plan, f, index) === 'in-list');

/** Whether an objective pulls on `banner`, which is all that reads the banner's starting state. */
export const pullsOn = (plan: UiPlan, banner: UiObjective['kind']) =>
	plan.objectives.some((o) => o.kind === banner);

export const firstWeaponIndex = (plan: UiPlan) =>
	plan.objectives.findIndex((o) => o.kind === 'weapon');

export const firstChronicledIndex = (plan: UiPlan) =>
	plan.objectives.findIndex((o) => o.kind === 'chronicled');

/**
 * The counter-2 setting as stored: in the field's 0.01% steps, so every view shows the value the
 * engine uses (99.9999% would show as 100.00% with losses at counter 2 still possible), and null
 * when it shows as the default.
 */
export function counter2Setting(value: number): number | null {
	const stepped = Math.round(value * 1e4) / 1e4;
	return Math.abs(stepped - DEFAULT_COUNTER2_WIN) < 5e-5 ? null : stepped;
}

/** Whether a card counts in the total: switched on, or the only one. */
export const partCounted = (plan: UiPlan, p: UiBudgetPart) =>
	p.on || plan.budget.parts.length === 1;

/** Empty, or a whole number from 0 to MAX_BUDGET_AMOUNT: what a budget field may hold. */
const wholeOrEmpty = (x: number | null) =>
	x === null || (Number.isInteger(x) && x >= 0 && x <= MAX_BUDGET_AMOUNT);
const MAX_AMOUNT_TEXT = MAX_BUDGET_AMOUNT.toLocaleString('en-US');

const partValid = (p: UiBudgetPart) =>
	p.mode === 'pulls'
		? wholeOrEmpty(p.pulls)
		: CURRENCY_SOURCES.every((s) => wholeOrEmpty(p.currency.amounts[s]));

/** A currency card's amounts as counted: empty fields and sources left out are 0. */
const included = (p: UiBudgetPart) =>
	Object.fromEntries(
		CURRENCY_SOURCES.map((s) => [s, p.currency.include[s] ? (p.currency.amounts[s] ?? 0) : 0])
	) as Record<CurrencySource, number>;

export interface BudgetPartView {
	counted: boolean;
	/** What the card alone gives; null while its field is empty or it holds an invalid amount. */
	pulls: number | null;
	/** Currency mode, with valid amounts. */
	breakdown: CurrencyBreakdown | null;
}

export interface BudgetView {
	/** The counted cards' total; null when one is invalid or none gives a number. */
	pulls: number | null;
	/** By card, in order. */
	parts: BudgetPartView[];
	/**
	 * With two or more counted currency cards, their amounts converted together: their leftovers
	 * combine, so two cards with 100 Primogems left each give a pull between them.
	 */
	pooled: CurrencyBreakdown | null;
	/** The pulls `pooled` gives beyond the cards' own. */
	combined: number;
	/** Starglitter from the counted currency that buys no fate (`starglitterLeftover`). */
	starglitterLeft: number;
}

/**
 * The total of `parts`, all counted: their currency is converted together, so no leftover is lost
 * between cards. Null when one is invalid; `pulls` is null when none gives a number.
 */
function sumParts(parts: UiBudgetPart[]) {
	if (!parts.every(partValid)) return null;
	const currency = parts.filter((p) => p.mode === 'currency');
	const direct = parts.flatMap((p) => (p.mode === 'pulls' && p.pulls !== null ? [p.pulls] : []));
	const amounts = Object.fromEntries(
		CURRENCY_SOURCES.map((s) => [s, currency.reduce((n, p) => n + included(p)[s], 0)])
	) as Record<CurrencySource, number>;
	const all = currencyToPulls({ amounts, include: ALL_CURRENCY });
	const pulls =
		currency.length || direct.length ? direct.reduce((n, x) => n + x, 0) + all.pulls : null;
	return { pulls, currency, all };
}

export function budgetView(plan: UiPlan): BudgetView {
	const parts: BudgetPartView[] = plan.budget.parts.map((p) => {
		const counted = partCounted(plan, p);
		if (!partValid(p)) return { counted, pulls: null, breakdown: null };
		if (p.mode === 'pulls') return { counted, pulls: p.pulls, breakdown: null };
		const breakdown = currencyToPulls({ amounts: included(p), include: ALL_CURRENCY });
		return { counted, pulls: breakdown.pulls, breakdown };
	});
	const sum = sumParts(plan.budget.parts.filter((_, i) => parts[i].counted));
	if (!sum) return { pulls: null, parts, pooled: null, combined: 0, starglitterLeft: 0 };
	const pooled = sum.currency.length > 1 ? sum.all : null;
	const own = plan.budget.parts.reduce(
		(n, p, i) => n + (parts[i].counted && p.mode === 'currency' ? parts[i].pulls! : 0),
		0
	);
	return {
		pulls: sum.pulls,
		parts,
		pooled,
		combined: pooled ? pooled.pulls - own : 0,
		starglitterLeft: sum.all.starglitterLeft
	};
}

/**
 * What direct card `index` would hold for the total to be `total`, the other counted cards
 * unchanged; null when it can't: it isn't counted or direct, another card is invalid, or the others
 * give more.
 */
export function partFor(plan: UiPlan, index: number, total: number): number | null {
	const p = plan.budget.parts[index];
	if (!p || p.mode !== 'pulls' || !partCounted(plan, p)) return null;
	const rest = sumParts(plan.budget.parts.filter((q, i) => i !== index && partCounted(plan, q)));
	if (!rest) return null;
	const own = total - (rest.pulls ?? 0);
	return own >= 0 ? own : null;
}

const CURRENCY_LABEL: Record<CurrencySource, string> = {
	fates: 'Intertwined Fates',
	primogems: 'Primogems',
	crystals: 'Genesis Crystals',
	starglitter: 'Masterless Starglitter'
};

/**
 * Each counted card's fields: whole numbers from 0 to MAX_BUDGET_AMOUNT.
 * A card not counted holds no error, as it is used nowhere. With two or more cards, each message
 * names its card.
 */
function budgetIssues(plan: UiPlan): Issue[] {
	const { parts, starglitter } = plan.budget;
	const unit = starglitter.on ? 'fates' : 'pulls';
	return parts.flatMap((p, i): Issue[] => {
		if (!partCounted(plan, p)) return [];
		const path = `budget.parts.${i}`;
		const named = (message: string) =>
			parts.length > 1 ? `${budgetPartName(p, i)}: ${message}` : message;
		if (p.mode === 'pulls') {
			if (wholeOrEmpty(p.pulls)) return [];
			return [
				{
					severity: 'error',
					path: `${path}.pulls`,
					code: 'budget-range',
					message: named(
						`The budget must be a whole number of ${unit} from 0 to ${MAX_AMOUNT_TEXT}.`
					)
				}
			];
		}
		return CURRENCY_SOURCES.flatMap((s): Issue[] =>
			wholeOrEmpty(p.currency.amounts[s])
				? []
				: [
						{
							severity: 'error',
							path: `${path}.currency.amounts.${s}`,
							code: 'currency-range',
							message: named(
								`${CURRENCY_LABEL[s]} must be a whole number from 0 to ${MAX_AMOUNT_TEXT}.`
							)
						}
					]
		);
	});
}

/** Input checks the engine can't see: it gets neither the budget nor the currency. */
export function uiIssues(plan: UiPlan): Issue[] {
	const issues = budgetIssues(plan);
	if (plan.objectives.length > MAX_OBJECTIVES) {
		issues.push({
			severity: 'error',
			path: 'objectives',
			code: 'too-many-objectives',
			message: `A plan can have at most ${MAX_OBJECTIVES} objectives.`
		});
	}
	if (plan.fourStars.length > MAX_FOUR_STARS) {
		issues.push({
			severity: 'error',
			path: 'fourStars',
			code: 'too-many-four-stars',
			message: `A plan can count at most ${MAX_FOUR_STARS} 4★s.`
		});
	}
	return issues;
}

/**
 * Starglitter already held that buys no fate on its own (the counted cards' together, mod 5): with
 * Starglitter counted it joins the refunds, so 3 left over plus 2 refunded make a fate.
 */
export function starglitterLeftover(plan: UiPlan): number {
	return budgetView(plan).starglitterLeft;
}

/**
 * The engine input. Empty number fields become NaN, which the engine reports as range errors. Fields
 * can be hidden while nothing reads them, so only those read are sent and can hold an error.
 */
export function toPlanInput(plan: UiPlan): PlanInput {
	const n = (x: number | null) => x ?? NaN;
	const first = firstWeaponIndex(plan);
	const firstChronicled = firstChronicledIndex(plan);
	const sgOn = plan.budget.starglitter.on;
	const tracked = plan.fourStars.length > 0;
	/** Phase links, read only by Starglitter mode and tracked 4★s. */
	const links = phasesRead(plan) ? characterPhaseLinks(plan.objectives) : [];
	/** A weapon can pull the phase's featured characters before its first character card. */
	let phaseWeapon: string | undefined;
	/** A banner's 4★ start, sent only when entered and read. */
	const fourStar = (s: UiFourStarStart) =>
		(tracked || sgOn) && s.known ? { fourStar: { pity: n(s.pity), guaranteed: s.guaranteed } } : {};
	const { character: ch, weapon: wp, chronicled: rp } = plan.start;
	/** A card that wants only its 4★ targets. */
	const only = (o: UiObjective) => o.fiveStar === false && { fiveStar: false as const };
	const input: PlanInput = {
		start: {
			character: pullsOn(plan, 'character')
				? {
						pity: n(ch.pity),
						guaranteed: ch.guaranteed,
						counter: ch.counter,
						...fourStar(ch.fourStar)
					}
				: { pity: 0, guaranteed: false, counter: 'unknown' },
			weapon: pullsOn(plan, 'weapon')
				? { pity: n(wp.pity), guaranteed: wp.guaranteed, ...fourStar(wp.fourStar) }
				: { pity: 0, guaranteed: false }
		},
		objectives: plan.objectives.map((o, i) => {
			if (sgOn && !o.phaseJoined) phaseWeapon = undefined;
			if (o.kind === 'character') {
				return {
					kind: 'character',
					id: o.id,
					name: o.name,
					current: o.current,
					target: o.target,
					...only(o),
					...(links[i] >= 0 && { samePhase: true }),
					...(sgOn && links[i] < 0 && phaseWeapon && { trioFromWeapon: phaseWeapon }),
					...(sgOn && links[i] < 0 && o.featured4 && { featured4: o.featured4 })
				};
			}
			if (o.kind === 'chronicled') {
				const { banner, pool, targets } = o;
				const off = o.fiveStar === false;
				const many = !off && targets.length > 1;
				const sent: NonNullable<ChronicledObjective['pool']> = {
					...(o.path === 'character' &&
						((sgOn && !off) || many) && { characters5: n(pool.characters5) }),
					...(o.path === 'weapon' && many && { weapons5: n(pool.weapons5) }),
					...((sgOn || inWishList(plan, i, 'character')) && {
						characters4: n(pool.characters4)
					}),
					...(inWishList(plan, i, 'weapon') && { weapons4: n(pool.weapons4) })
				};
				return {
					kind: 'chronicled',
					id: o.id,
					path: o.path,
					targets: targets.map((x) => ({ ...x })),
					...only(o),
					...(i === firstChronicled && {
						banner: {
							fatePoints: banner.fatePoints,
							toward: many && banner.fatePoints === 1 ? banner.toward : 0
						}
					}),
					...(Object.keys(sent).length && { pool: sent })
				};
			}
			phaseWeapon ??= o.id;
			return {
				kind: 'weapon',
				id: o.id,
				primary: { ...o.primary },
				...(o.secondary && { secondary: { ...o.secondary } }),
				...only(o),
				...(i === first && {
					banner: {
						fatePoints: o.banner.fatePoints,
						charted: o.banner.fatePoints === 1 ? o.banner.charted : 'primary'
					}
				})
			};
		})
	};
	if (firstChronicled >= 0) {
		input.start.chronicled = {
			pity: n(rp.pity),
			...((tracked || sgOn) && rp.fourStar.known && { fourStar: { pity: n(rp.fourStar.pity) } })
		};
	}
	if (sgOn) {
		input.starglitter = {
			maxedShare: plan.budget.starglitter.maxedShare,
			leftover: starglitterLeftover(plan)
		};
	}
	// The 5★ pool only Starglitter mode reads, the 4★ weapons only tracked 4★s.
	if (plan.pools && (sgOn || tracked)) {
		const p = plan.pools;
		input.pools = {
			...(sgOn && { standard5: n(p.standard5) }),
			characters4: n(p.characters4),
			...(tracked && { weapons4: n(p.weapons4) })
		};
	}
	if (tracked) {
		input.fourStars = plan.fourStars.map((f) => ({
			id: f.id,
			type: f.type,
			roles: Object.fromEntries(
				fourStarRoles(plan, f).map((r, i) => [plan.objectives[i].id, r.role])
			),
			...(f.type === 'weapon' && { copies: n(f.copies) }),
			...(f.goal && { goal: { ...f.goal } })
		}));
	}
	if (plan.settings.counter2Win !== null) {
		input.model = { radianceCounter2Win: plan.settings.counter2Win };
	}
	return input;
}

export interface Chip {
	label: string;
	/**
	 * Which target, by index (the two weapons, a Chronicled card's items), on a card with several;
	 * 'all' for its completion milestone.
	 */
	group: number | 'all' | null;
	/** A 4★ target's copy: the 4★'s id and place in the plan's list, and the copy from 1 up. */
	fourStar?: { id: string; j: number; copy: number };
}

/**
 * The milestones a card will produce, before any result arrives. None for a range outside the
 * game's limits (the card shows the input error), so a shared or saved value never sizes this.
 */
export function milestoneChips(o: UiObjective, goals: readonly GoalOn[] = []): Chip[] {
	const range = (from: number, to: number, lowest: number, highest: number) =>
		Number.isInteger(from) && Number.isInteger(to) && from >= lowest && to <= highest
			? Array.from({ length: Math.max(0, to - from) }, (_, i) => from + 1 + i)
			: [];
	const levels = (path: ChronicledPath, from: number, to: number) =>
		path === 'character'
			? range(from, to, -1, 6).map((l) => `C${l}`)
			: range(from, to, 0, MAX_WEAPON_COPIES).map((l) => `R${l}`);
	const fourStars = goals.map(({ f, j }) =>
		levels(f.type, f.goal.current, f.goal.target).map((level, c): Chip => {
			const label = `${fourStarName(f.name, f.type, j)} ${level}`;
			return { label, group: null, fourStar: { id: f.id, j, copy: c + 1 } };
		})
	);
	/**
	 * One group of chips per target, the 4★s' after the 5★s'; with several, a completion chip once
	 * every one has some.
	 */
	const groups = (each: string[][]): Chip[] => {
		const wanted = each.length + fourStars.length;
		return [
			...each.flatMap((labels, j) =>
				labels.map((label) => ({ label, group: each.length === 1 ? null : j }))
			),
			...fourStars.flat(),
			...(wanted > 1 && [...each, ...fourStars].every((x) => x.length)
				? [{ label: wanted === 2 ? 'Both' : 'All', group: 'all' as const }]
				: [])
		];
	};
	if (o.fiveStar === false) return groups([]);
	if (o.kind === 'character') return groups([levels('character', o.current, o.target)]);
	if (o.kind === 'chronicled')
		return groups(o.targets.map((x) => levels(o.path, x.current, x.target)));
	return groups(
		[o.primary, ...(o.secondary ? [o.secondary] : [])].map((x) =>
			levels('weapon', x.current, x.target)
		)
	);
}

/**
 * Indices of weapon cards that share a weapon name with the previous weapon card: probably the
 * same banner, which belongs on one card (Fate Points reset between cards).
 */
export function sameBannerHints(plan: UiPlan): Set<number> {
	const out = new Set<number>();
	let prev: Set<string> | null = null;
	plan.objectives.forEach((o, i) => {
		if (o.kind !== 'weapon') return;
		// Its weapons aren't wanted, so there is nothing to put on another card.
		if (o.fiveStar === false) {
			prev = null;
			return;
		}
		const names = new Set(
			[o.primary.name, o.secondary?.name ?? ''].map((s) => s.trim().toLowerCase()).filter(Boolean)
		);
		if (prev && [...names].some((x) => prev!.has(x))) out.add(i);
		prev = names;
	});
	return out;
}

// ---------------------------------------------------------------------------------------------
// Sanitizing untrusted JSON (localStorage, share links): keep every well-typed value, even if out
// of range (the engine reports those), and fall back to defaults for anything malformed.

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === 'object' && x !== null && !Array.isArray(x);
const numOrNull = (x: unknown, fallback: number | null): number | null =>
	x === null ? null : typeof x === 'number' && Number.isFinite(x) ? x : fallback;
const num = (x: unknown, fallback: number): number =>
	typeof x === 'number' && Number.isFinite(x) ? x : fallback;
const bool = (x: unknown, fallback: boolean): boolean => (typeof x === 'boolean' ? x : fallback);
const str = (x: unknown): string => (typeof x === 'string' ? x.slice(0, MAX_NAME_LENGTH) : '');
const oneOf = <T>(x: unknown, values: readonly T[], fallback: T): T =>
	values.includes(x as T) ? (x as T) : fallback;
const SLOTS = ['primary', 'secondary'] as const;

function sanitizeTarget(x: unknown, fallback: WeaponTarget): WeaponTarget {
	if (!isObj(x)) return { ...fallback };
	return {
		name: str(x.name),
		current: num(x.current, fallback.current),
		target: num(x.target, fallback.target)
	};
}

/**
 * An id as saved, or '' to give it a new one: word characters and dashes, and no Object property,
 * since 4★ roles are stored under objective ids (`__proto__` would set the prototype, and a missing
 * `constructor` would read Object's).
 */
const savedId = (x: unknown): string =>
	typeof x === 'string' && /^[\w-]{1,32}$/.test(x) && !(x in Object.prototype) ? x : '';

function sanitizeObjective(x: Obj): UiObjective | null {
	const id = savedId(x.id);
	const phaseJoined = bool(x.phaseJoined, false);
	const only = x.fiveStar === false && { fiveStar: false as const };
	if (x.kind === 'character') {
		return {
			kind: 'character',
			id,
			name: str(x.name),
			current: num(x.current, -1) as ConsLevel,
			target: num(x.target, 0),
			...(isFeaturedFourStars(x.featured4) && { featured4: [...x.featured4] as FeaturedFourStars }),
			phaseJoined,
			...only
		};
	}
	if (x.kind === 'chronicled') {
		const path = oneOf(x.path, ['character', 'weapon'] as const, 'character');
		const levels = chronicledLevels(path);
		const banner = isObj(x.banner) ? x.banner : {};
		const pool = isObj(x.pool) ? x.pool : {};
		const { characters5, weapons5, characters4, weapons4 } = CHRONICLED_POOL.default;
		// A wish holds at most this many 5★s of a path, so a card wants at most this many.
		const most = CHRONICLED_POOL.range[chronicledItemsField(path)][1];
		const targets = (Array.isArray(x.targets) ? x.targets : [])
			.filter(isObj)
			.slice(0, most)
			.map((t) => ({
				name: str(t.name),
				current: num(t.current, levels.current),
				target: num(t.target, levels.target)
			}));
		if (!targets.length) targets.push(newChronicledTarget(path));
		const toward = num(banner.toward, 0);
		return {
			kind: 'chronicled',
			id,
			path,
			targets,
			banner: {
				fatePoints: oneOf(banner.fatePoints, [0, 1] as const, 0),
				toward: Number.isInteger(toward) && toward >= 0 && toward < targets.length ? toward : 0
			},
			pool: {
				characters5: numOrNull(pool.characters5, characters5),
				weapons5: numOrNull(pool.weapons5, weapons5),
				characters4: numOrNull(pool.characters4, characters4),
				weapons4: numOrNull(pool.weapons4, weapons4)
			},
			phaseJoined,
			...only
		};
	}
	if (x.kind === 'weapon') {
		const banner = isObj(x.banner) ? x.banner : {};
		return {
			kind: 'weapon',
			id,
			primary: sanitizeTarget(x.primary, { name: '', current: 0, target: 1 }),
			secondary: isObj(x.secondary)
				? sanitizeTarget(x.secondary, { name: '', current: 0, target: 1 })
				: null,
			banner: {
				fatePoints: oneOf(banner.fatePoints, [0, 1] as const, 0),
				charted: oneOf(banner.charted, SLOTS, 'primary')
			},
			phaseJoined,
			...only
		};
	}
	return null;
}

/** Any JSON → a valid UiPlan. Unknown future versions are read on a best-effort basis. */
export function sanitizePlan(raw: unknown): UiPlan {
	const d = defaultPlan();
	if (!isObj(raw)) return d;
	const start = isObj(raw.start) ? raw.start : {};
	const ch = isObj(start.character) ? start.character : {};
	const wp = isObj(start.weapon) ? start.weapon : {};
	const rp = isObj(start.chronicled) ? start.chronicled : {};
	const budget = isObj(raw.budget) ? raw.budget : {};
	const settings = isObj(raw.settings) ? raw.settings : {};
	const sg = isObj(budget.starglitter) ? budget.starglitter : {};
	const pools = isObj(raw.pools) ? raw.pools : null;
	const pool = (field: keyof UiEventPool) => numOrNull(pools?.[field], EVENT_POOL.default[field]);

	const objectives: UiObjective[] = [];
	const ids = new Set<string>();
	let previousCharacter = -1;
	/** Objective ids replaced on the way in, for the 4★ roles saved under them. */
	const renamed = new Map<string, string>();
	for (const o of Array.isArray(raw.objectives) ? raw.objectives : []) {
		if (!isObj(o)) continue;
		const s = sanitizeObjective(o);
		if (!s) continue;
		if (!s.id || ids.has(s.id)) {
			const was = typeof o.id === 'string' ? o.id : null;
			s.id = newId(ids);
			// An invalid id's roles follow it; a repeated one's stay with its first objective.
			if (was !== null && !ids.has(was) && !renamed.has(was)) renamed.set(was, s.id);
		}
		ids.add(s.id);
		// Earlier v1 plans linked to the previous character, skipping other banners.
		// Join the whole span, unless the saved cards already specify their boundaries.
		if (typeof o.phaseJoined === 'boolean') previousCharacter = -1;
		if (s.kind === 'character') {
			if (previousCharacter >= 0 && o.samePhase === true) {
				for (let i = previousCharacter + 1; i < objectives.length; i++)
					objectives[i].phaseJoined = true;
				s.phaseJoined = true;
			}
			previousCharacter = objectives.length;
		}
		objectives.push(s);
		if (objectives.length === MAX_OBJECTIVES) break;
	}
	// The first card has no card above to share a phase with.
	if (objectives[0]?.phaseJoined) objectives[0].phaseJoined = false;

	const fourStars = sanitizeFourStars(raw.fourStars, objectives, renamed);
	// A card without a 4★ target always wants its 5★.
	for (const o of objectives) if (!goalsOn(fourStars, o.id).length) delete o.fiveStar;

	const counter2 = numOrNull(settings.counter2Win, null);
	return {
		v: SCHEMA_VERSION,
		start: {
			character: {
				pity: numOrNull(ch.pity, 0),
				guaranteed: bool(ch.guaranteed, false),
				counter: isObj(ch.counter)
					? sanitizeEvidence(ch.counter)
					: oneOf(ch.counter, [0, 1, 2, 3, 'unknown'] as const, 'unknown'),
				fourStar: sanitizeFourStarStart(ch.fourStar)
			},
			weapon: {
				pity: numOrNull(wp.pity, 0),
				guaranteed: bool(wp.guaranteed, false),
				fourStar: sanitizeFourStarStart(wp.fourStar)
			},
			chronicled: {
				pity: numOrNull(rp.pity, 0),
				fourStar: (({ known, pity }) => ({ known, pity }))(sanitizeFourStarStart(rp.fourStar))
			}
		},
		objectives: Array.isArray(raw.objectives) ? objectives : d.objectives,
		fourStars,
		pools: pools && {
			standard5: pool('standard5'),
			characters4: pool('characters4'),
			weapons4: pool('weapons4')
		},
		budget: {
			parts: sanitizeBudgetParts(budget.parts) ?? d.budget.parts,
			starglitter: {
				on: bool(sg.on, false),
				maxedShare: num(sg.maxedShare, DEFAULT_MAXED_SHARE)
			}
		},
		settings: {
			counter2Win: counter2 === null ? null : counter2Setting(counter2),
			precision: oneOf(settings.precision, [0, 1, 2, 'full'] as const, 2),
			allStarts: bool(settings.allStarts, false)
		},
		history: sanitizeHistory(raw.history)
	};
}

/** The budget cards, null for none: a plan always has one. A lone card is switched on. */
function sanitizeBudgetParts(raw: unknown): UiBudgetPart[] | null {
	const out: UiBudgetPart[] = [];
	const ids = new Set<string>();
	for (const x of Array.isArray(raw) ? raw : []) {
		if (!isObj(x)) continue;
		let id = savedId(x.id);
		if (!id || ids.has(id)) id = newId(ids);
		ids.add(id);
		const currency = isObj(x.currency) ? x.currency : {};
		const amounts = isObj(currency.amounts) ? currency.amounts : {};
		const include = isObj(currency.include) ? currency.include : {};
		out.push({
			id,
			label: str(x.label),
			on: bool(x.on, true),
			mode: oneOf(x.mode, ['pulls', 'currency'] as const, 'pulls'),
			pulls: numOrNull(x.pulls, null),
			currency: {
				amounts: Object.fromEntries(
					CURRENCY_SOURCES.map((s) => [s, numOrNull(amounts[s], 0)])
				) as Record<CurrencySource, number | null>,
				include: Object.fromEntries(
					CURRENCY_SOURCES.map((s) => [s, bool(include[s], true)])
				) as Record<CurrencySource, boolean>
			}
		});
		if (out.length === MAX_BUDGET_PARTS) break;
	}
	if (out.length === 1) out[0].on = true;
	return out.length ? out : null;
}

function sanitizeFourStarStart(raw: unknown): UiFourStarStart {
	const x = isObj(raw) ? raw : {};
	return {
		known: bool(x.known, false),
		pity: numOrNull(x.pity, 0),
		guaranteed: bool(x.guaranteed, false)
	};
}

/**
 * Tracked 4★s, with roles kept only for the plan's objectives and where they can have them, following
 * the objectives whose ids were replaced (`renamed`). A weapon saved before `limited` is limited if
 * any Event Wish was set to None, which only a limited one can be; its other roles then follow. So
 * is one set to None on a Chronicled Wish, unless it dropped off-banner on an Event Wish. A target is
 * kept only on a card of the plan that can feature or list the 4★.
 */
function sanitizeFourStars(
	raw: unknown,
	objectives: UiObjective[],
	renamed: Map<string, string>
): UiFourStar[] {
	const kinds = new Map(objectives.map((o) => [o.id, o.kind]));
	const order = objectives.map((o) => o.kind);
	const links = characterPhaseLinks(objectives);
	const out: UiFourStar[] = [];
	const ids = new Set<string>();
	for (const x of Array.isArray(raw) ? raw : []) {
		if (!isObj(x)) continue;
		let id = savedId(x.id);
		if (!id || ids.has(id)) id = newId(ids);
		ids.add(id);
		const type = oneOf(x.type, ['character', 'weapon'] as const, 'character');
		const roles: Record<string, FourStarRole> = {};
		for (const [key, role] of Object.entries(isObj(x.roles) ? x.roles : {})) {
			const objective = renamed.get(key) ?? key;
			const kind = kinds.get(objective);
			if (kind && canHaveRole(type, kind, role)) roles[objective] = role as FourStarRole;
		}
		// A role set on a linked card was never read (`fourStarRole`), so it says nothing here.
		const read = objectives.flatMap((o, i) =>
			links[i] < 0
				? [
						{
							event: o.kind !== 'chronicled',
							set: roles[o.id],
							default: defaultFourStarRole(order, i, type)
						}
					]
				: []
		);
		const dropsNowhereElse = read.every((r) => !r.event || (r.set ?? r.default) === 'featured');
		const wasLimited = read.some((r) => r.set === 'none' && (r.event || dropsNowhereElse));
		out.push({
			id,
			name: str(x.name),
			type,
			roles,
			limited: type === 'weapon' && bool(x.limited, wasLimited),
			// Plans saved before weapons could count past R5 have none.
			copies: numOrNull(x.copies, COPY_CAP.weapon),
			...sanitizeGoal(x.goal, type, kinds, renamed)
		});
		if (out.length === MAX_FOUR_STARS) break;
	}
	return out;
}

function sanitizeGoal(
	raw: unknown,
	type: FourStarType,
	kinds: Map<string, UiObjective['kind']>,
	renamed: Map<string, string>
): { goal: UiGoal } | null {
	if (!isObj(raw) || typeof raw.on !== 'string') return null;
	const on = renamed.get(raw.on) ?? raw.on;
	const kind = kinds.get(on);
	if (!kind || !canHaveRole(type, kind, goalRole(kind))) return null;
	const levels = goalLevels(type);
	const { current, target } = raw;
	return {
		goal: { on, current: num(current, levels.current), target: num(target, levels.target) }
	};
}

/** 5★ results, keeping only valid ones. */
function results(list: unknown): FiveStarResult[] {
	return (Array.isArray(list) ? list : [])
		.filter((r): r is FiveStarResult => (FIVE_STAR_RESULTS as readonly unknown[]).includes(r))
		.slice(0, MAX_HISTORY);
}

function sanitizeEvidence(c: Obj): CounterEvidence {
	const e: CounterEvidence = { recent: results(c.recent) };
	if (c.sinceV5 === true) {
		e.sinceV5 = true;
		if (typeof c.lostBeforeV5 === 'boolean') e.lostBeforeV5 = c.lostBeforeV5;
	}
	return e;
}

function sanitizeHistory(raw: unknown): CounterHistory {
	const h = isObj(raw) ? raw : {};
	return {
		results: results(h.results),
		sinceV5: bool(h.sinceV5, false),
		lostBeforeV5: typeof h.lostBeforeV5 === 'boolean' ? h.lostBeforeV5 : null
	};
}
