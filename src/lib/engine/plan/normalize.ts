// Validation → canonical plan, plus user-facing issues.
import { counterPrior, type Counter } from '../model/character';
import {
	counterOdds,
	evidenceStart,
	FIVE_STAR_RESULTS,
	MAX_HISTORY,
	replayHistory,
	type CounterOdds
} from '../model/history';
import {
	CHRONICLED_POOL,
	COUNTER2_WIN_RANGE,
	DEFAULT_COUNTER2_WIN,
	EVENT_POOL,
	eventPools,
	FEATURED_4,
	FEATURED_4W,
	FOUR_STAR,
	MAX_PITY_INPUT,
	type EventPoolInput,
	type EventPools,
	type PityBanner
} from '../model/params';
import { MAX_WEAPON_COPIES, ORDER_CURVES, type Decision, type Slot } from '../model/weapon';
import {
	NOT_OWNED,
	type ChronicledPath,
	type FourStarRole,
	type FourStarStart,
	type FourStarType,
	type Issue,
	type Objective,
	type PlanInput,
	type WeaponSlot,
	type WeaponTarget
} from './types';

export interface NormCharacterObjective {
	kind: 'character';
	id: string;
	name: string;
	/** Constellation before the plan (−1 = not owned). */
	current: number;
	target: number;
	/** Copies to pull: target − current. */
	copies: number;
}

/** A = the primary weapon, B = the other featured weapon (wanted only when `b` > 0). */
export interface NormWeaponObjective {
	kind: 'weapon';
	id: string;
	names: { A: string; B: string };
	/** Refinement before the plan (0 = not owned). */
	current: { A: number; B: number };
	/** Copies still needed at the start; b = 0 for a single-weapon objective. */
	a: number;
	b: number;
	/** Fate Points and chart when the objective starts (the live banner for the first one). */
	start: Decision;
}

/** One Designated Item on a Chronicled or Lightrace Wish. */
export interface NormChronicledObjective {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	name: string;
	/** Constellation (−1 = not owned) or refinement (0 = not owned) before the plan. */
	current: number;
	target: number;
	/** Copies to pull: target − current. */
	copies: number;
	/** Fate Points toward the item when the objective starts (from the live wish for the first). */
	fp: 0 | 1;
	/** The wish's 5★ and 4★ characters (Starglitter mode) and 4★ weapons (a tracked 4★ weapon). */
	pool: { characters5: number; characters4: number; weapons4: number };
}

export type NormObjective = NormCharacterObjective | NormWeaponObjective | NormChronicledObjective;

export const slotOf = (w: WeaponSlot): Slot => (w === 'primary' ? 'A' : 'B');
export const weaponSlot = (s: Slot): WeaponSlot => (s === 'A' ? 'primary' : 'secondary');

/** Milestone count: copies, plus "complete" for two-weapon objectives. */
export function milestoneCount(o: NormObjective): number {
	return o.kind === 'weapon' ? o.a + o.b + (o.b > 0 ? 1 : 0) : o.copies;
}

/** Curves composed for an objective: its milestones, then a two-weapon objective's order curves. */
export function curveCount(o: NormObjective): number {
	return milestoneCount(o) + (o.kind === 'weapon' && o.b > 0 ? ORDER_CURVES : 0);
}

/** A tracked 4★ (PLAN.md §1.8) with its role on each objective, by plan index. */
export interface NormFourStar {
	id: string;
	type: FourStarType;
	roles: FourStarRole[];
}

export interface NormalizedPlan {
	counter2Win: number;
	/** The Event Wishes' pools, for Starglitter mode and tracked 4★s. */
	pools: EventPools;
	/** Starglitter mode: the slider t and the Starglitter in hand. */
	starglitter: { t: number; leftover: number } | null;
	/** Each banner's 4★ state is null when Unknown. */
	start: {
		/** A known counter, or the odds of each: the Unknown prior, or given the latest 5★s. */
		character: {
			pity: number;
			guaranteed: boolean;
			counter: Counter | CounterOdds;
			fourStar: FourStarStart | null;
		};
		weapon: { pity: number; guaranteed: boolean; fourStar: FourStarStart | null };
		/** The Chronicled Wish's 4★ state never has a guarantee. */
		chronicled: { pity: number; fourStar: FourStarStart | null };
	};
	objectives: NormObjective[];
	fourStars: NormFourStar[];
}

/** The roles a tracked 4★ can take on an objective of each kind. */
export const FOUR_STAR_ROLES: Readonly<Record<Objective['kind'], readonly FourStarRole[]>> = {
	character: ['featured', 'off-banner', 'none'],
	weapon: ['featured', 'off-banner', 'none'],
	chronicled: ['in-list', 'none']
};

/** Featured 4★s on an Event Wish: three characters, or five weapons. */
export const FEATURED_COUNT = { character: FEATURED_4, weapon: FEATURED_4W } as const;

/**
 * A tracked 4★'s role on objective `index` when none is set (PLAN.md §4.2): featured on the first
 * objective of its type, off-banner on the other Event objectives, and not in a Chronicled Wish's
 * list.
 */
export function defaultFourStarRole(
	kinds: readonly Objective['kind'][],
	index: number,
	type: FourStarType
): FourStarRole {
	const kind = kinds[index];
	if (kind === 'chronicled') return 'none';
	return kind === type && kinds.indexOf(type) === index ? 'featured' : 'off-banner';
}

/** A tracked 4★'s name as the views show it, numbered by its place when left blank. */
export const fourStarName = (name: string, type: FourStarType, index: number) =>
	name.trim() || `4★ ${type} ${index + 1}`;

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

export function normalizePlan(input: PlanInput): { plan: NormalizedPlan | null; issues: Issue[] } {
	const issues: Issue[] = [];
	const error = (path: string, code: string, message: string) =>
		issues.push({ severity: 'error', path, code, message });
	const warn = (path: string, code: string, message: string) =>
		issues.push({ severity: 'warning', path, code, message });

	const counter2Win = input.model?.radianceCounter2Win ?? DEFAULT_COUNTER2_WIN;
	const [w2Min, w2Max] = COUNTER2_WIN_RANGE;
	const w2Valid = typeof counter2Win === 'number' && counter2Win >= w2Min && counter2Win <= w2Max;
	if (!w2Valid) {
		error(
			'model.radianceCounter2Win',
			'counter2-range',
			`The 50/50 win chance at Radiance counter 2 must be between ${w2Min * 100}% and ${w2Max * 100}%.`
		);
	}

	const ch = input.start.character;
	if (!isInt(ch.pity) || ch.pity < 0 || ch.pity > MAX_PITY_INPUT.character) {
		error(
			'start.character.pity',
			'pity-range',
			`Character pity must be a whole number from 0 to ${MAX_PITY_INPUT.character}.`
		);
	}
	let counter: Counter | CounterOdds | null = null;
	const c = ch.counter;
	if (typeof c === 'object' && c !== null) {
		const { recent, sinceV5 = false, lostBeforeV5 } = c;
		const start =
			Array.isArray(recent) &&
			recent.length <= MAX_HISTORY &&
			recent.every((r) => FIVE_STAR_RESULTS.includes(r)) &&
			typeof sinceV5 === 'boolean' &&
			(lostBeforeV5 === undefined || typeof lostBeforeV5 === 'boolean')
				? evidenceStart(recent, { sinceV5, lostBeforeV5 })
				: undefined;
		if (start === undefined) {
			error(
				'start.character.counter',
				'counter-results',
				`The 5★ results behind the counter must each be featured, lost or Radiance, at most ${MAX_HISTORY}.`
			);
		} else if (start === null) {
			error(
				'start.character.counter',
				'counter-start',
				'Answer in Calculate my counter whether your last 5★ before 5.0 was a lost 50/50.'
			);
		} else if (w2Valid) {
			const replay = replayHistory(recent, { ...start, counter2Win });
			if (replay.warnings) {
				error(
					'start.character.counter',
					'counter-results-impossible',
					'Your 5★ results for the counter include an impossible step. Fix it in Calculate my counter.'
				);
			} else if (replay.guaranteed !== null && replay.guaranteed !== ch.guaranteed) {
				error(
					'start.character.counter',
					'counter-results-guarantee',
					!recent.length
						? replay.guaranteed
							? 'Your last 5★ before 5.0 was a lost 50/50, with none since, so the next one is guaranteed featured.'
							: 'With no 5★ since 5.0 and no 50/50 lost before it, the next one is not guaranteed.'
						: replay.guaranteed
							? 'Your latest 5★ was a lost 50/50, so the next one is guaranteed featured.'
							: 'Your latest 5★ was not a lost 50/50, so the next one is not guaranteed.'
				);
			} else counter = counterOdds(recent, counter2Win, ch.guaranteed, start);
		}
	} else if (c === 'unknown') {
		if (w2Valid) counter = counterPrior(counter2Win, ch.guaranteed);
	} else if (isInt(c) && c >= 0 && c <= 3) {
		counter = c;
	} else {
		error(
			'start.character.counter',
			'counter-range',
			'The Radiance counter must be 0–3 or Unknown.'
		);
	}
	if (ch.guaranteed && ch.counter === 0) {
		error(
			'start.character.counter',
			'guaranteed-counter-0',
			'A guarantee comes from a lost 50/50, which raises the counter to at least 1.'
		);
	}

	const wp = input.start.weapon;
	if (!isInt(wp.pity) || wp.pity < 0 || wp.pity > MAX_PITY_INPUT.weapon) {
		error(
			'start.weapon.pity',
			'pity-range',
			`Weapon pity must be a whole number from 0 to ${MAX_PITY_INPUT.weapon}.`
		);
	} else if (wp.pity >= 76) {
		warn(
			'start.weapon.pity',
			'weapon-pity-certain',
			'In the model the weapon rate reaches 100% at pull 77, so your next pull is a certain 5★.'
		);
	}

	const chronicledPity = input.start.chronicled?.pity ?? 0;
	if (!isInt(chronicledPity) || chronicledPity < 0 || chronicledPity > MAX_PITY_INPUT.chronicled) {
		error(
			'start.chronicled.pity',
			'pity-range',
			`Chronicled Wish pity must be a whole number from 0 to ${MAX_PITY_INPUT.chronicled}.`
		);
	}

	/**
	 * A banner's 4★ state: null when Unknown (left out). The pity reaches hard when a 5★ takes the pull
	 * a 4★ was due on; a 4★ is then certain on the next pull that isn't a 5★, as it is from hard − 1,
	 * and the model's hard state stands for any count from hard up.
	 */
	const fourStarStart = (
		banner: PityBanner,
		x: { pity: number; guaranteed?: boolean } | undefined
	): FourStarStart | null => {
		if (x === undefined) return null;
		const top = FOUR_STAR[banner].hard;
		if (!isInt(x.pity) || x.pity < 0 || x.pity > top)
			error(
				`start.${banner}.fourStar.pity`,
				'pity-range',
				`4★ pity must be a whole number from 0 to ${top} (${top} for more).`
			);
		return { pity: x.pity, guaranteed: banner !== 'chronicled' && x.guaranteed === true };
	};
	const fourStarStarts = {
		character: fourStarStart('character', ch.fourStar),
		weapon: fourStarStart('weapon', wp.fourStar),
		chronicled: fourStarStart('chronicled', input.start.chronicled?.fourStar)
	};

	const poolInput: EventPoolInput = { ...EVENT_POOL.default };
	for (const [field, what] of [
		['standard5', 'Standard 5★ characters'],
		['characters4', '4★ characters'],
		['weapons4', 'Standard 4★ weapons']
	] as const) {
		const x = input.pools?.[field] ?? poolInput[field];
		const [lo, hi] = EVENT_POOL.range[field];
		if (isInt(x) && x >= lo && x <= hi) poolInput[field] = x;
		else
			error(`pools.${field}`, 'pool-range', `${what} must be a whole number from ${lo} to ${hi}.`);
	}

	let starglitter: NormalizedPlan['starglitter'] = null;
	if (input.starglitter) {
		const t = input.starglitter.maxedShare;
		const leftover = input.starglitter.leftover ?? 0;
		if (typeof t !== 'number' || !(t >= 0 && t <= 1))
			error('starglitter.maxedShare', 'maxed-share', 'The share at C6 must be from 0% to 100%.');
		if (!isInt(leftover) || leftover < 0) {
			error(
				'starglitter.leftover',
				'leftover-range',
				'Starglitter in hand must be a whole number, 0 or more.'
			);
		}
		starglitter = { t, leftover };
	}

	const fourStars = normalizeFourStars(input, error);
	/** Whether a tracked 4★ of `type` is in the list of the Chronicled Wish of objective `i`. */
	const inList = (i: number, type: FourStarType) =>
		fourStars.some((f) => f.type === type && f.roles[i] === 'in-list');

	/** Constellations: the copies to pull, or null once the error is reported. */
	const consCopies = (at: string, current: number, target: number): number | null => {
		if (!isInt(current) || current < NOT_OWNED || current > 6) {
			error(`${at}.current`, 'cons-range', 'Current constellation must be Not owned or C0–C6.');
			return null;
		}
		if (!isInt(target) || target < 0 || target > 6) {
			error(`${at}.target`, 'cons-range', 'Target constellation must be C0–C6.');
			return null;
		}
		if (target <= current) {
			error(
				`${at}.target`,
				'target-not-above-current',
				'The target must be above the current constellation.'
			);
			return null;
		}
		return target - current;
	};
	/** Refinements: the copies to pull, or null once the error is reported. */
	const refineCopies = (at: string, current: number, target: number): number | null => {
		if (!isInt(current) || current < 0 || current > MAX_WEAPON_COPIES) {
			error(`${at}.current`, 'refine-range', 'Current refinement must be None or R1–R5.');
			return null;
		}
		if (!isInt(target) || target < 1 || target > MAX_WEAPON_COPIES) {
			error(`${at}.target`, 'refine-range', 'Target refinement must be R1–R5.');
			return null;
		}
		if (target <= current) {
			error(
				`${at}.target`,
				'target-not-above-current',
				'The target must be above the current refinement.'
			);
			return null;
		}
		return target - current;
	};

	const objectives: NormObjective[] = [];
	const seen = new Set<string>();
	let firstWeapon = true;
	let firstChronicled = true;
	input.objectives.forEach((o, i) => {
		const path = `objectives.${i}`;
		if (!o.id || seen.has(o.id))
			error(`${path}.id`, 'objective-id', 'Each objective needs a unique id.');
		seen.add(o.id);
		if (o.kind === 'weapon') {
			const target = (t: WeaponTarget | undefined, sub: string): [number, number] | null => {
				if (!t) return [0, 0];
				const copies = refineCopies(`${path}.${sub}`, t.current, t.target);
				return copies === null ? null : [t.current, copies];
			};
			const A = target(o.primary, 'primary');
			const B = target(o.secondary, 'secondary');
			let start: Decision = { fp: 0, chart: 'A' };
			if (o.banner) {
				if (!firstWeapon) {
					warn(
						`${path}.banner`,
						'banner-not-live',
						'Only the first weapon objective is on the live banner; later banners start with 0 Fate Points.'
					);
				} else if (o.banner.fatePoints !== 0 && o.banner.fatePoints !== 1) {
					error(`${path}.banner.fatePoints`, 'fate-points', 'Fate Points must be 0 or 1.');
				} else {
					start = { fp: o.banner.fatePoints, chart: slotOf(o.banner.charted) };
				}
			}
			firstWeapon = false;
			if (!A || !B) return;
			objectives.push({
				kind: 'weapon',
				id: o.id,
				names: {
					A: o.primary.name.trim() || `Weapon ${i + 1}`,
					B: o.secondary?.name.trim() || 'Other featured weapon'
				},
				current: { A: A[0], B: B[0] },
				a: A[1],
				b: B[1],
				start
			});
			return;
		}
		if (o.kind === 'chronicled') {
			let fp: 0 | 1 = 0;
			if (o.banner) {
				if (!firstChronicled) {
					warn(
						`${path}.banner`,
						'banner-not-live',
						'Only the first Chronicled objective can start with a Fate Point: getting its item, or a new wish, resets it.'
					);
				} else if (o.banner.fatePoints !== 0 && o.banner.fatePoints !== 1) {
					error(`${path}.banner.fatePoints`, 'fate-points', 'Fate Points must be 0 or 1.');
				} else fp = o.banner.fatePoints;
			}
			firstChronicled = false;
			if (o.path !== 'character' && o.path !== 'weapon') {
				error(
					`${path}.path`,
					'chronicled-path',
					'The Designated Item must be a character or a weapon.'
				);
				return;
			}
			const copies =
				o.path === 'character'
					? consCopies(path, o.current, o.target)
					: refineCopies(path, o.current, o.target);
			// Only what reads a pool reports it: Starglitter mode the characters (a weapon path's misses
			// are weapons, so only the 4★ ones), a tracked 4★ in the wish's list the 4★s of its type.
			const pool: NormChronicledObjective['pool'] = { ...CHRONICLED_POOL.default };
			const read = {
				characters5: !!input.starglitter && o.path === 'character',
				characters4: !!input.starglitter || inList(i, 'character'),
				weapons4: inList(i, 'weapon')
			};
			for (const [field, what] of [
				['characters5', '5★ characters'],
				['characters4', '4★ characters'],
				['weapons4', '4★ weapons']
			] as const) {
				if (!read[field]) continue;
				const x = o.pool?.[field] ?? pool[field];
				const [lo, hi] = CHRONICLED_POOL.range[field];
				if (isInt(x) && x >= lo && x <= hi) pool[field] = x;
				else
					error(
						`${path}.pool.${field}`,
						'pool-range',
						`The wish's ${what} must be a whole number from ${lo} to ${hi}.`
					);
			}
			if (copies === null) return;
			objectives.push({
				kind: 'chronicled',
				id: o.id,
				path: o.path,
				name: o.name.trim() || `${o.path === 'character' ? 'Character' : 'Weapon'} ${i + 1}`,
				current: o.current,
				target: o.target,
				copies,
				fp,
				pool
			});
			return;
		}
		const { current, target } = o;
		const copies = consCopies(path, current, target);
		if (copies === null) return;
		const name = o.name.trim() || `Character ${i + 1}`;
		objectives.push({ kind: 'character', id: o.id, name, current, target, copies });
	});

	if (issues.some((x) => x.severity === 'error')) return { plan: null, issues };
	return {
		plan: {
			counter2Win,
			pools: eventPools(poolInput),
			starglitter,
			start: {
				character: {
					pity: ch.pity,
					guaranteed: ch.guaranteed,
					counter: counter!,
					fourStar: fourStarStarts.character
				},
				weapon: { pity: wp.pity, guaranteed: wp.guaranteed, fourStar: fourStarStarts.weapon },
				chronicled: { pity: chronicledPity, fourStar: fourStarStarts.chronicled }
			},
			objectives,
			fourStars
		},
		issues
	};
}

/**
 * The tracked 4★s with a role on every objective (PLAN.md §4.2): a role must suit the objective's
 * kind, only an item of the card's type can be featured, and a card features at most 3 characters or
 * 5 weapons among them.
 */
function normalizeFourStars(
	input: PlanInput,
	error: (path: string, code: string, message: string) => void
): NormFourStar[] {
	const kinds = input.objectives.map((o) => o.kind);
	const ids = new Set<string>();
	const out: NormFourStar[] = [];
	/** Each entry's index in the input, for its issues. */
	const at: number[] = [];
	(input.fourStars ?? []).forEach((f, j) => {
		const path = `fourStars.${j}`;
		if (!f.id || ids.has(f.id))
			error(`${path}.id`, 'four-star-id', 'Each tracked 4★ needs a unique id.');
		ids.add(f.id);
		if (f.type !== 'character' && f.type !== 'weapon') {
			error(`${path}.type`, 'four-star-type', 'A tracked 4★ must be a character or a weapon.');
			return;
		}
		const roles = input.objectives.map((o, i) => {
			// Own entries only: an id like `constructor` must not read Object's.
			const set = f.roles && Object.hasOwn(f.roles, o.id) ? f.roles[o.id] : undefined;
			const role = set ?? defaultFourStarRole(kinds, i, f.type);
			if (!FOUR_STAR_ROLES[o.kind].includes(role)) {
				error(
					`${path}.roles.${i}`,
					'four-star-role',
					o.kind === 'chronicled'
						? 'On a Chronicled Wish a 4★ is in its list or not.'
						: 'On an Event Wish a 4★ is featured, off-banner or not dropping.'
				);
			} else if (role === 'featured' && o.kind !== f.type) {
				error(
					`${path}.roles.${i}`,
					'four-star-featured-type',
					o.kind === 'character'
						? 'A Character Event Wish features 4★ characters, not weapons.'
						: 'A Weapon Event Wish features 4★ weapons, not characters.'
				);
			}
			return role;
		});
		out.push({ id: f.id, type: f.type, roles });
		at.push(j);
	});
	input.objectives.forEach((o, i) => {
		if (o.kind === 'chronicled') return;
		const featured = at.filter((_, n) => out[n].roles[i] === 'featured' && out[n].type === o.kind);
		const cap = FEATURED_COUNT[o.kind];
		for (const j of featured.slice(cap))
			error(
				`fourStars.${j}.roles.${i}`,
				'four-star-featured-count',
				o.kind === 'character'
					? `A Character Event Wish features ${cap} 4★ characters, and ${featured.length} are featured here.`
					: `A Weapon Event Wish features ${cap} 4★ weapons, and ${featured.length} are featured here.`
			);
	});
	return out;
}

/** The start state as the 5★ results read it (their cache keys): the 4★ states never change them. */
export function fiveStarStart(plan: NormalizedPlan) {
	const { character, weapon, chronicled } = plan.start;
	return {
		character: {
			pity: character.pity,
			guaranteed: character.guaranteed,
			counter: character.counter
		},
		weapon: { pity: weapon.pity, guaranteed: weapon.guaranteed },
		chronicled: { pity: chronicled.pity }
	};
}

/** Input issues only, cheap enough to run on every keystroke on the main thread. */
export function validatePlan(input: PlanInput): Issue[] {
	return normalizePlan(input).issues;
}
