// The planner's editable state (PLAN.md §4.2, §4.4): a superset of the engine's PlanInput that also
// holds the budget inputs, display settings and the counter helper's history. Plain JSON, so it
// autosaves, goes into share links and survives schema changes through `sanitizePlan`.
import {
	CHRONICLED_POOL,
	CURRENCY_SOURCES,
	EVENT_POOL,
	currencyToPulls,
	DEFAULT_COUNTER2_WIN,
	FIVE_STAR_RESULTS,
	MAX_HISTORY,
	MAX_WEAPON_COPIES,
	type ChronicledPath,
	type ConsLevel,
	type Counter,
	type CounterEvidence,
	type CurrencyBreakdown,
	type CurrencySource,
	type FiveStarResult,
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

export interface UiCharacter {
	kind: 'character';
	id: string;
	name: string;
	current: ConsLevel;
	target: number;
}

export interface UiWeapon {
	kind: 'weapon';
	id: string;
	primary: WeaponTarget;
	/** "Also want the other featured weapon"; null when not wanted. */
	secondary: WeaponTarget | null;
	/** Used only while this is the first weapon card (the live banner). */
	banner: { fatePoints: 0 | 1; charted: WeaponSlot };
}

/** One Designated Item on a Chronicled or Lightrace Wish. */
export interface UiChronicled {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	name: string;
	/** As on a character card (−1 = not owned) or a weapon card (0 = none), by path. */
	current: number;
	target: number;
	/** Used only while this is the first Chronicled card (the live wish). */
	banner: { fatePoints: 0 | 1 };
	/**
	 * The wish's 5★ characters (the Designated Item among them; character path only) and 4★
	 * characters. Only Starglitter mode reads them; null while a field is empty.
	 */
	pool: { characters5: number | null; characters4: number | null };
}

export type UiObjective = UiCharacter | UiWeapon | UiChronicled;

export interface UiBudget {
	mode: 'pulls' | 'currency';
	/** Direct mode; null while the field is empty. */
	pulls: number | null;
	currency: {
		amounts: Record<CurrencySource, number | null>;
		include: Record<CurrencySource, boolean>;
	};
	/** Count Starglitter from the plan's own pulls (PLAN.md §2.6); the budget is then in fates. */
	starglitter: {
		on: boolean;
		/** Share of each group of non-target characters taken as already at C6 (the slider, 0–1). */
		maxedShare: number;
		/**
		 * The Event Wishes' pools (an advanced setting); null follows the defaults (`EVENT_POOL`), so
		 * a saved plan or a link keeps up with them. A field is null while empty.
		 */
		pool: UiEventPool | null;
	};
}

export interface UiEventPool {
	standard5: number | null;
	characters4: number | null;
}

export interface UiPlan {
	v: typeof SCHEMA_VERSION;
	start: {
		character: {
			pity: number | null;
			guaranteed: boolean;
			counter: Counter | 'unknown' | CounterEvidence;
		};
		weapon: { pity: number | null; guaranteed: boolean };
		/** Shared by the Chronicled and Lightrace Wishes. */
		chronicled: { pity: number | null };
	};
	objectives: UiObjective[];
	budget: UiBudget;
	settings: {
		/** 50/50 win chance at Radiance counter 2; null follows the model default. */
		counter2Win: number | null;
		precision: Precision;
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
	return { kind: 'character', id: newId(taken), name: '', current: -1, target: 0 };
}

export function newWeapon(taken: Iterable<string> = []): UiWeapon {
	return {
		kind: 'weapon',
		id: newId(taken),
		primary: { name: '', current: 0, target: 1 },
		secondary: null,
		banner: { fatePoints: 0, charted: 'primary' }
	};
}

/** The lowest current level and the target above it, by path. */
export const chronicledLevels = (path: ChronicledPath) =>
	path === 'character' ? { current: -1, target: 0 } : { current: 0, target: 1 };

export function newChronicled(taken: Iterable<string> = []): UiChronicled {
	return {
		kind: 'chronicled',
		id: newId(taken),
		path: 'character',
		name: '',
		...chronicledLevels('character'),
		banner: { fatePoints: 0 },
		pool: { ...CHRONICLED_POOL.default }
	};
}

export function defaultPlan(): UiPlan {
	return {
		v: SCHEMA_VERSION,
		start: {
			character: { pity: 0, guaranteed: false, counter: 'unknown' },
			weapon: { pity: 0, guaranteed: false },
			chronicled: { pity: 0 }
		},
		objectives: [newCharacter()],
		budget: {
			mode: 'pulls',
			pulls: 100,
			currency: {
				amounts: { fates: 0, primogems: 0, crystals: 0, starglitter: 0 },
				include: { fates: true, primogems: true, crystals: true, starglitter: true }
			},
			starglitter: { on: false, maxedShare: DEFAULT_MAXED_SHARE, pool: null }
		},
		settings: { counter2Win: null, precision: 2 },
		history: { results: [], sinceV5: false, lostBeforeV5: null }
	};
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

export function chronicledName(o: UiChronicled, index: number): string {
	return o.name.trim() || `${o.path === 'character' ? 'Character' : 'Weapon'} ${index + 1}`;
}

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

export interface BudgetView {
	/** null when there is no usable budget (empty field or invalid currency). */
	pulls: number | null;
	breakdown: CurrencyBreakdown | null;
}

export function budgetView(plan: UiPlan): BudgetView {
	const b = plan.budget;
	if (b.mode === 'pulls') return { pulls: b.pulls, breakdown: null };
	if (currencyIssues(plan).length) return { pulls: null, breakdown: null };
	const amounts = Object.fromEntries(
		CURRENCY_SOURCES.map((s) => [s, b.currency.amounts[s] ?? 0])
	) as Record<CurrencySource, number>;
	const breakdown = currencyToPulls({ amounts, include: b.currency.include });
	return { pulls: breakdown.pulls, breakdown };
}

const CURRENCY_LABEL: Record<CurrencySource, string> = {
	fates: 'Intertwined Fates',
	primogems: 'Primogems',
	crystals: 'Genesis Crystals',
	starglitter: 'Masterless Starglitter'
};

function currencyIssues(plan: UiPlan): Issue[] {
	if (plan.budget.mode !== 'currency') return [];
	return CURRENCY_SOURCES.flatMap((s) => {
		const x = plan.budget.currency.amounts[s];
		if (x === null || (Number.isInteger(x) && x >= 0)) return [];
		return [
			{
				severity: 'error' as const,
				path: `budget.currency.amounts.${s}`,
				code: 'currency-range',
				message: `${CURRENCY_LABEL[s]} must be a whole number, 0 or more.`
			}
		];
	});
}

/** A direct budget must be a whole number. */
function budgetIssues(plan: UiPlan): Issue[] {
	const { mode, pulls, starglitter } = plan.budget;
	if (mode !== 'pulls' || pulls === null || (Number.isInteger(pulls) && pulls >= 0)) return [];
	const unit = starglitter.on ? 'fates' : 'pulls';
	return [
		{
			severity: 'error',
			path: 'budget',
			code: 'budget-range',
			message: `The budget must be a whole number of ${unit}.`
		}
	];
}

/** Input checks the engine can't see: it gets neither the budget nor the currency. */
export function uiIssues(plan: UiPlan): Issue[] {
	const issues = [...budgetIssues(plan), ...currencyIssues(plan)];
	if (plan.objectives.length > MAX_OBJECTIVES) {
		issues.push({
			severity: 'error',
			path: 'objectives',
			code: 'too-many-objectives',
			message: `A plan can have at most ${MAX_OBJECTIVES} objectives.`
		});
	}
	return issues;
}

/**
 * Starglitter already held that buys no fate on its own (amount mod 5): with Starglitter counted it
 * joins the refunds, so 3 left over plus 2 refunded make a fate.
 */
export function starglitterLeftover(plan: UiPlan): number {
	const b = plan.budget;
	if (b.mode !== 'currency' || !b.currency.include.starglitter) return 0;
	return budgetView(plan).breakdown?.starglitterLeft ?? 0;
}

/** The engine input. Empty number fields become NaN, which the engine reports as range errors. */
export function toPlanInput(plan: UiPlan): PlanInput {
	const n = (x: number | null) => x ?? NaN;
	const first = firstWeaponIndex(plan);
	const firstChronicled = firstChronicledIndex(plan);
	const input: PlanInput = {
		start: {
			character: {
				pity: n(plan.start.character.pity),
				guaranteed: plan.start.character.guaranteed,
				counter: plan.start.character.counter
			},
			weapon: { pity: n(plan.start.weapon.pity), guaranteed: plan.start.weapon.guaranteed }
		},
		objectives: plan.objectives.map((o, i) => {
			if (o.kind === 'character') {
				return { kind: 'character', id: o.id, name: o.name, current: o.current, target: o.target };
			}
			if (o.kind === 'chronicled') {
				const { banner, pool, ...rest } = o;
				return {
					...rest,
					...(i === firstChronicled && { banner: { ...banner } }),
					// Its fields show only in Starglitter mode, so only then can they hold an error.
					...(plan.budget.starglitter.on && {
						pool: { characters5: n(pool.characters5), characters4: n(pool.characters4) }
					})
				};
			}
			return {
				kind: 'weapon',
				id: o.id,
				primary: { ...o.primary },
				...(o.secondary && { secondary: { ...o.secondary } }),
				...(i === first && { banner: { ...o.banner } })
			};
		})
	};
	// Its pity field shows only with a Chronicled card, so only then can it hold an error.
	if (firstChronicled >= 0) input.start.chronicled = { pity: n(plan.start.chronicled.pity) };
	if (plan.budget.starglitter.on) {
		const { maxedShare, pool } = plan.budget.starglitter;
		input.starglitter = {
			maxedShare,
			leftover: starglitterLeftover(plan),
			...(pool && { pool: { standard5: n(pool.standard5), characters4: n(pool.characters4) } })
		};
	}
	if (plan.settings.counter2Win !== null) {
		input.model = { radianceCounter2Win: plan.settings.counter2Win };
	}
	return input;
}

export interface Chip {
	label: string;
	/** Which weapon (two-weapon cards), or 'both' for the completion milestone. */
	group: WeaponSlot | 'both' | null;
}

/**
 * The milestones a card will produce, before any result arrives. None for a range outside the
 * game's limits (the card shows the input error), so a shared or saved value never sizes this.
 */
export function milestoneChips(o: UiObjective): Chip[] {
	const range = (from: number, to: number, lowest: number, highest: number) =>
		Number.isInteger(from) && Number.isInteger(to) && from >= lowest && to <= highest
			? Array.from({ length: Math.max(0, to - from) }, (_, i) => from + 1 + i)
			: [];
	if (o.kind === 'character' || (o.kind === 'chronicled' && o.path === 'character')) {
		return range(o.current, o.target, -1, 6).map((l) => ({ label: `C${l}`, group: null }));
	}
	if (o.kind === 'chronicled') {
		return range(o.current, o.target, 0, MAX_WEAPON_COPIES).map((l) => ({
			label: `R${l}`,
			group: null
		}));
	}
	const A = range(o.primary.current, o.primary.target, 0, MAX_WEAPON_COPIES);
	if (!o.secondary) return A.map((l) => ({ label: `R${l}`, group: null }));
	const B = range(o.secondary.current, o.secondary.target, 0, MAX_WEAPON_COPIES);
	return [
		...A.map((l) => ({ label: `R${l}`, group: 'primary' as const })),
		...B.map((l) => ({ label: `R${l}`, group: 'secondary' as const })),
		...(A.length && B.length ? [{ label: 'Both', group: 'both' as const }] : [])
	];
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

function sanitizeObjective(x: unknown): UiObjective | null {
	if (!isObj(x)) return null;
	const id = typeof x.id === 'string' && /^[\w-]{1,32}$/.test(x.id) ? x.id : '';
	if (x.kind === 'character') {
		return {
			kind: 'character',
			id,
			name: str(x.name),
			current: num(x.current, -1) as ConsLevel,
			target: num(x.target, 0)
		};
	}
	if (x.kind === 'chronicled') {
		const path = oneOf(x.path, ['character', 'weapon'] as const, 'character');
		const levels = chronicledLevels(path);
		const banner = isObj(x.banner) ? x.banner : {};
		const pool = isObj(x.pool) ? x.pool : {};
		const { characters5, characters4 } = CHRONICLED_POOL.default;
		return {
			kind: 'chronicled',
			id,
			path,
			name: str(x.name),
			current: num(x.current, levels.current),
			target: num(x.target, levels.target),
			banner: { fatePoints: oneOf(banner.fatePoints, [0, 1] as const, 0) },
			pool: {
				characters5: numOrNull(pool.characters5, characters5),
				characters4: numOrNull(pool.characters4, characters4)
			}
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
			}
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
	const currency = isObj(budget.currency) ? budget.currency : {};
	const amounts = isObj(currency.amounts) ? currency.amounts : {};
	const include = isObj(currency.include) ? currency.include : {};
	const settings = isObj(raw.settings) ? raw.settings : {};
	const sg = isObj(budget.starglitter) ? budget.starglitter : {};
	const sgPool = isObj(sg.pool) ? sg.pool : null;

	const objectives: UiObjective[] = [];
	const ids = new Set<string>();
	for (const o of Array.isArray(raw.objectives) ? raw.objectives : []) {
		const s = sanitizeObjective(o);
		if (!s) continue;
		if (!s.id || ids.has(s.id)) s.id = newId(ids);
		ids.add(s.id);
		objectives.push(s);
		if (objectives.length === MAX_OBJECTIVES) break;
	}

	const counter2 = numOrNull(settings.counter2Win, null);
	return {
		v: SCHEMA_VERSION,
		start: {
			character: {
				pity: numOrNull(ch.pity, 0),
				guaranteed: bool(ch.guaranteed, false),
				counter: isObj(ch.counter)
					? sanitizeEvidence(ch.counter)
					: oneOf(ch.counter, [0, 1, 2, 3, 'unknown'] as const, 'unknown')
			},
			weapon: { pity: numOrNull(wp.pity, 0), guaranteed: bool(wp.guaranteed, false) },
			chronicled: { pity: numOrNull(rp.pity, 0) }
		},
		objectives: Array.isArray(raw.objectives) ? objectives : d.objectives,
		budget: {
			mode: oneOf(budget.mode, ['pulls', 'currency'] as const, 'pulls'),
			pulls: numOrNull(budget.pulls, d.budget.pulls),
			currency: {
				amounts: Object.fromEntries(
					CURRENCY_SOURCES.map((s) => [s, numOrNull(amounts[s], 0)])
				) as Record<CurrencySource, number | null>,
				include: Object.fromEntries(
					CURRENCY_SOURCES.map((s) => [s, bool(include[s], true)])
				) as Record<CurrencySource, boolean>
			},
			starglitter: {
				on: bool(sg.on, false),
				maxedShare: num(sg.maxedShare, DEFAULT_MAXED_SHARE),
				pool: sgPool && {
					standard5: numOrNull(sgPool.standard5, EVENT_POOL.default.standard5),
					characters4: numOrNull(sgPool.characters4, EVENT_POOL.default.characters4)
				}
			}
		},
		settings: {
			counter2Win: counter2 === null ? null : counter2Setting(counter2),
			precision: oneOf(settings.precision, [0, 1, 2, 'full'] as const, 2)
		},
		history: sanitizeHistory(raw.history)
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
