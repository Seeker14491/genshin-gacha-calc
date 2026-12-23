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
	FOUR_STAR,
	MAX_PITY_INPUT,
	type EventPoolInput,
	type EventPools,
	type PityBanner
} from '../model/params';
import {
	chronicledMilestones,
	chronicledStates,
	MAX_CHRONICLED_STATES,
	progressCurves,
	type ChronicledSpec
} from '../model/chronicled';
import { FEATURED_COUNT } from './fourstar-shares';
import { MAX_WORK, targetWork } from './targetsize';
import { MAX_WEAPON_COPIES, ORDER_CURVES, type Decision, type Slot } from '../model/weapon';
import {
	NOT_OWNED,
	type ChronicledPath,
	type FeaturedFourStars,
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
	/** Linked to the previous character objective's phase (never on the first). */
	samePhase: boolean;
	/**
	 * Its featured trio, numbered from 0 in plan order: a linked objective shares the previous
	 * character objective's, any other brings a new one.
	 */
	trioGroup: number;
	/** Override for a fresh trio. A linked objective continues the previous one. */
	featured4?: FeaturedFourStars;
	/**
	 * Starglitter mode only: the constellation each copy brings, in order, when linked objectives
	 * pulled one after another are composed as one (`linkedRuns`). Left out: current + 1, + 2, ….
	 */
	levels?: number[];
	fiveStar?: false;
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
	/** Set only on a weapon that starts a character phase's trio before its first character. */
	trioGroup?: number;
	featured4?: FeaturedFourStars;
	fiveStar?: false;
}

/** One item a Chronicled card wants. */
export interface NormChronicledTarget {
	name: string;
	/** Constellation (−1 = not owned) or refinement (0 = not owned) before the plan. */
	current: number;
	target: number;
	/** Copies to pull: target − current. */
	copies: number;
}

/** The items wanted from one Chronicled or Lightrace Wish. */
export interface NormChronicledObjective {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	targets: NormChronicledTarget[];
	/** A Fate Point toward target `toward` when the objective starts (the live wish's, for the first). */
	fp: 0 | 1;
	toward: number;
	/**
	 * The wish's 5★ characters and 5★ weapons (the path's count is what a non-designated 5★ draws
	 * on), its 4★ characters (Starglitter mode) and 4★ weapons (a tracked 4★ weapon).
	 */
	pool: { characters5: number; weapons5: number; characters4: number; weapons4: number };
	fiveStar?: false;
}

/** With `fiveStar` false it wants only its 4★ targets, and no 5★ copies are left on it. */
export type NormObjective = NormCharacterObjective | NormWeaponObjective | NormChronicledObjective;

export const slotOf = (w: WeaponSlot): Slot => (w === 'primary' ? 'A' : 'B');
export const weaponSlot = (s: Slot): WeaponSlot => (s === 'A' ? 'primary' : 'secondary');

/** Milestone count: copies, plus "complete" for an objective with several targets. */
export function milestoneCount(o: NormObjective): number {
	if (o.kind === 'weapon') return o.a + o.b + (o.b > 0 ? 1 : 0);
	if (o.kind === 'chronicled') return chronicledMilestones(o.targets.map((x) => x.copies));
	return o.copies;
}

/**
 * Curves composed for an objective: its milestones, then the progress of one with several targets:
 * the order two finish in (two weapons, two Chronicled targets), or how many of three or more are.
 */
export function curveCount(o: NormObjective): number {
	if (o.kind === 'weapon') return milestoneCount(o) + (o.b > 0 ? ORDER_CURVES : 0);
	if (o.kind === 'chronicled') return milestoneCount(o) + progressCurves(o.targets.length);
	return milestoneCount(o);
}

/** Targets an objective wants at once: two for a two-weapon objective, a Chronicled card's. */
export function targetCount(o: NormObjective): number {
	if (o.kind === 'weapon') return o.b > 0 ? 2 : 1;
	if (o.kind === 'chronicled') return o.targets.length;
	return 1;
}

/** 5★ items of a Chronicled card's path on its wish: what a 5★ other than the Designated Item is. */
export const chronicledItems = (o: NormChronicledObjective) =>
	o.path === 'character' ? o.pool.characters5 : o.pool.weapons5;

/**
 * A Chronicled card's chain. With one target the wish's other items change nothing, so they are
 * left at 2, which keys every such chain alike.
 */
export function chronicledSpec(o: NormChronicledObjective): ChronicledSpec {
	return {
		needs: o.targets.map((x) => x.copies),
		items: o.targets.length > 1 ? chronicledItems(o) : 2,
		fp: o.fp,
		toward: o.toward
	};
}

/**
 * A Chronicled target's name when left blank: by the card's place, lettered when the card has
 * several (Character 3A, Character 3B).
 */
export function chronicledTargetName(
	path: ChronicledPath,
	objectiveIndex: number,
	target: number,
	targets: number
): string {
	const letter = targets > 1 ? String.fromCharCode(65 + target) : '';
	return `${path === 'character' ? 'Character' : 'Weapon'} ${objectiveIndex + 1}${letter}`;
}

/** A tracked 4★ (PLAN.md §1.8) with its role on each objective, by plan index. */
export interface NormFourStar {
	id: string;
	type: FourStarType;
	roles: FourStarRole[];
	/** The most copies counted, standing for that many or more. */
	cap: number;
}

/** A 4★ target (PLAN.md §1.9). */
export interface NormGoal {
	/** Index of its 4★ in `fourStars`. */
	item: number;
	/** Index of its card's objective. */
	on: number;
	/** Constellation (−1 = not owned) or refinement (0 = not owned) before the plan. */
	current: number;
	/** Copies wanted: target − current. */
	copies: number;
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
	/** The 4★ targets, by card and then as tracked. */
	goals: NormGoal[];
}

/** The roles a tracked 4★ can take on an objective of each kind. */
export const FOUR_STAR_ROLES: Readonly<Record<Objective['kind'], readonly FourStarRole[]>> = {
	character: ['featured', 'off-banner', 'none'],
	weapon: ['featured', 'off-banner', 'none'],
	chronicled: ['in-list', 'none']
};

export { FEATURED_COUNT };

/**
 * Copies counted per tracked 4★ (PLAN.md §2.11): up to C6 (7 copies) for a character, and R5 (5) for
 * a weapon unless it asks for more. The top count stands for that many or more.
 */
export const COPY_CAP: Readonly<Record<FourStarType, number>> = { character: 7, weapon: 5 };

/**
 * The copies a tracked 4★ weapon can count up to: from one R5 to ten of them, past what two R5/R5
 * cards that both feature it are likely to bring.
 */
export const WEAPON_COPIES_RANGE: readonly [number, number] = [COPY_CAP.weapon, 50];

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

/**
 * For each objective, the earlier character objective whose phase it shares (PLAN.md §1.7), or −1:
 * a character objective with `samePhase` links to the previous character objective, if there is
 * one. A linked objective features the same 4★s, so a tracked 4★ takes that objective's role there.
 */
export function phaseLinks(
	objectives: readonly { kind: Objective['kind']; samePhase?: unknown }[]
): number[] {
	let previous = -1;
	return objectives.map((o, i) => {
		if (o.kind !== 'character') return -1;
		const link = o.samePhase === true ? previous : -1;
		previous = i;
		return link;
	});
}

/** A tracked 4★'s name as the views show it, numbered by its place when left blank. */
export const fourStarName = (name: string, type: FourStarType, index: number) =>
	name.trim() || `4★ ${type} ${index + 1}`;

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

/** A complete starting trio, also used to read saved plans. */
export const isFeaturedFourStars = (levels: unknown): levels is FeaturedFourStars =>
	Array.isArray(levels) &&
	levels.length === FEATURED_4 &&
	Array.from(levels).every((c) => isInt(c) && c >= NOT_OWNED && c <= 6);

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
	/** The tracked 4★s of `type` in the list of the Chronicled Wish of objective `i`. */
	const listed = (i: number, type: FourStarType) =>
		fourStars.filter((f) => f.type === type && f.roles[i] === 'in-list').length;
	const hasGoals = (input.fourStars ?? []).some((f) => f.goal);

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
	// A weapon with invalid refinements still exists for checking phase links.
	const weaponsSinceCharacter = new Map<string, NormWeaponObjective | null>();
	let firstWeapon = true;
	let firstChronicled = true;
	/** The latest character objective's trio group, −1 before the first. */
	let trioGroup = -1;
	input.objectives.forEach((o, i) => {
		const path = `objectives.${i}`;
		if (!o.id || seen.has(o.id))
			error(`${path}.id`, 'objective-id', 'Each objective needs a unique id.');
		seen.add(o.id);
		/** Only the card's 4★ targets are wanted: its 5★ levels and Fate Points are unread. */
		const off = o.fiveStar === false;
		if (off && !input.fourStars?.some((f) => f.goal?.on === o.id))
			error(
				`${path}.fiveStar`,
				'nothing-wanted',
				'This card wants nothing: add a 4★ target, or turn its 5★ back on.'
			);
		if (o.kind === 'weapon') {
			const target = (t: WeaponTarget | undefined, sub: string): [number, number] | null => {
				if (!t) return [0, 0];
				const copies = refineCopies(`${path}.${sub}`, t.current, t.target);
				return copies === null ? null : [t.current, copies];
			};
			const A = off ? [0, 0] : target(o.primary, 'primary');
			const B = off ? [0, 0] : target(o.secondary, 'secondary');
			let start: Decision = { fp: 0, chart: 'A' };
			if (o.banner && !off) {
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
			if (!A || !B) {
				weaponsSinceCharacter.set(o.id, null);
				return;
			}
			const weapon: NormWeaponObjective = {
				kind: 'weapon',
				id: o.id,
				names: {
					A: o.primary.name.trim() || `Weapon ${i + 1}`,
					B: o.secondary?.name.trim() || 'Other featured weapon'
				},
				current: { A: A[0], B: B[0] },
				a: A[1],
				b: B[1],
				start,
				...(off && { fiveStar: false })
			};
			weaponsSinceCharacter.set(o.id, weapon);
			objectives.push(weapon);
			return;
		}
		if (o.kind === 'chronicled') {
			const targets = Array.isArray(o.targets) && !off ? o.targets : [];
			let fp: 0 | 1 = 0;
			let toward = 0;
			if (o.banner && !off) {
				const { fatePoints, toward: at = 0 } = o.banner;
				if (!firstChronicled) {
					warn(
						`${path}.banner`,
						'banner-not-live',
						'Only the first Chronicled objective can start with a Fate Point: getting its item, or a new wish, resets it.'
					);
				} else if (fatePoints !== 0 && fatePoints !== 1) {
					error(`${path}.banner.fatePoints`, 'fate-points', 'Fate Points must be 0 or 1.');
				} else if (fatePoints === 1 && (!isInt(at) || at < 0 || at >= targets.length)) {
					error(
						`${path}.banner.toward`,
						'fate-point-toward',
						'The Fate Point must be toward one of the items on the card.'
					);
				} else if (fatePoints === 1) {
					fp = 1;
					toward = at;
				}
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
			if (!targets.length && !off) {
				error(`${path}.targets`, 'chronicled-targets', 'Add the item you want from the wish.');
				return;
			}
			const copies = targets.map((x, j) =>
				o.path === 'character'
					? consCopies(`${path}.targets.${j}`, x.current, x.target)
					: refineCopies(`${path}.targets.${j}`, x.current, x.target)
			);
			// Only what reads a pool reports it: the 5★ count of the path's type with several targets,
			// and on a character path in Starglitter mode (a weapon path's misses all pay 10); the 4★
			// characters in Starglitter mode; a tracked 4★ in the wish's list the 4★s of its type.
			const items5 = o.path === 'character' ? 'characters5' : 'weapons5';
			const pool: NormChronicledObjective['pool'] = { ...CHRONICLED_POOL.default };
			const read = {
				characters5: !off && o.path === 'character' && (targets.length > 1 || !!input.starglitter),
				weapons5: o.path === 'weapon' && targets.length > 1,
				characters4: !!input.starglitter || listed(i, 'character') > 0,
				weapons4: listed(i, 'weapon') > 0
			};
			const outOfRange = new Set<keyof typeof pool>();
			for (const [field, what] of [
				['characters5', '5★ characters'],
				['weapons5', '5★ weapons'],
				['characters4', '4★ characters'],
				['weapons4', '4★ weapons']
			] as const) {
				if (!read[field]) continue;
				const x = o.pool?.[field] ?? pool[field];
				const [lo, hi] = CHRONICLED_POOL.range[field];
				if (isInt(x) && x >= lo && x <= hi) pool[field] = x;
				else {
					outOfRange.add(field);
					error(
						`${path}.pool.${field}`,
						'pool-range',
						`The wish's ${what} must be a whole number from ${lo} to ${hi}.`
					);
				}
			}
			if (read[items5] && !outOfRange.has(items5) && pool[items5] < targets.length) {
				error(
					`${path}.pool.${items5}`,
					'pool-targets',
					`This card wants ${targets.length} ${o.path === 'character' ? 'characters' : 'weapons'} from the wish: enter at least ${targets.length} 5★ ${o.path === 'character' ? 'characters' : 'weapons'}.`
				);
			}
			// With a 4★ target the DPs split one pull's 4★ among all they follow, so the list must hold
			// them. Without one, each tracked 4★ is counted alone.
			for (const [field, type] of [
				['characters4', 'character'],
				['weapons4', 'weapon']
			] as const) {
				const n = listed(i, type);
				if (hasGoals && !outOfRange.has(field) && pool[field] < n)
					error(
						`${path}.pool.${field}`,
						'pool-four-stars',
						`${n} of your 4★ ${type}s are in this wish’s list: enter at least ${n} 4★ ${type}s.`
					);
			}
			if (copies.some((c) => c === null)) return;
			if (chronicledStates(copies as number[]) > MAX_CHRONICLED_STATES) {
				error(
					`${path}.targets`,
					'chronicled-size',
					`One card can follow at most ${MAX_CHRONICLED_STATES.toLocaleString('en-US')} combinations of its items' copies (the copies of each plus one, multiplied). Lower some targets, or put an item on a card of its own.`
				);
				return;
			}
			objectives.push({
				kind: 'chronicled',
				id: o.id,
				path: o.path,
				targets: targets.map((x, j) => ({
					name: x.name.trim() || chronicledTargetName(o.path, i, j, targets.length),
					current: x.current,
					target: x.target,
					copies: copies[j]!
				})),
				fp,
				toward,
				pool,
				...(off && { fiveStar: false })
			});
			return;
		}
		const { current, target } = o;
		const copies = off ? 0 : consCopies(path, current, target);
		let samePhase = false;
		if (o.samePhase !== undefined && typeof o.samePhase !== 'boolean') {
			error(`${path}.samePhase`, 'same-phase', 'Same phase must be on or off.');
		} else if (o.samePhase && trioGroup < 0) {
			warn(
				`${path}.samePhase`,
				'same-phase-first',
				'The first character objective has no earlier one to share a phase with.'
			);
		} else samePhase = o.samePhase === true;
		if (!samePhase) trioGroup++;
		const featured4 = starglitter && !samePhase ? o.featured4 : undefined;
		const fromWeapon = starglitter && !samePhase ? o.trioFromWeapon : undefined;
		const first = fromWeapon === undefined ? undefined : weaponsSinceCharacter.get(fromWeapon);
		weaponsSinceCharacter.clear();
		if (featured4 !== undefined && !isFeaturedFourStars(featured4)) {
			error(
				`${path}.featured4`,
				'featured-four-stars',
				'Choose Not owned or C0–C6 for each of the three featured 4★ characters.'
			);
			return;
		}
		if (copies === null) return;
		if (fromWeapon !== undefined && first === undefined) {
			error(
				`${path}.trioFromWeapon`,
				'trio-from-weapon',
				'The phase must start on a weapon before this card and after any previous character.'
			);
		} else if (first) {
			first.trioGroup = trioGroup;
			if (featured4) first.featured4 = [...featured4];
		}
		const name = o.name.trim() || `Character ${i + 1}`;
		objectives.push({
			kind: 'character',
			id: o.id,
			name,
			current,
			target,
			copies,
			samePhase,
			trioGroup,
			...(featured4 && { featured4: [...featured4] as FeaturedFourStars }),
			...(off && { fiveStar: false })
		});
	});

	const goals: NormGoal[] = [];
	(input.fourStars ?? []).forEach(({ type, goal }, j) => {
		if (!goal) return;
		const path = `fourStars.${j}.goal`;
		const item = fourStars.findIndex((f) => f.id === input.fourStars![j].id);
		const on = input.objectives.findIndex((o) => o.id === goal.on);
		if (on < 0 || item < 0) {
			error(`${path}.on`, 'goal-card', 'A 4★ target must be on one of the plan’s cards.');
			return;
		}
		if (input.starglitter)
			error(
				path,
				'goal-starglitter',
				'4★ targets don’t work with “Count Starglitter from these pulls”. Turn that off, or remove the target.'
			);
		const role = fourStars[item].roles[on];
		const listed = input.objectives[on].kind === 'chronicled';
		if (role !== (listed ? 'in-list' : 'featured'))
			error(
				`${path}.on`,
				'goal-role',
				listed
					? 'A 4★ target on a Chronicled Wish must be in its list.'
					: 'A 4★ target must be featured on its card: off-banner, one copy takes hundreds or thousands of pulls.'
			);
		const copies =
			type === 'character'
				? consCopies(path, goal.current, goal.target)
				: refineCopies(path, goal.current, goal.target);
		if (copies !== null) goals.push({ item, on, current: goal.current, copies });
	});
	goals.sort((a, b) => a.on - b.on || a.item - b.item);

	if (issues.some((x) => x.severity === 'error')) return { plan: null, issues };
	const plan: NormalizedPlan = {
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
		fourStars,
		goals
	};
	if (targetWork(plan) > MAX_WORK) {
		const { id } = fourStars[goals.at(-1)!.item];
		error(
			`fourStars.${input.fourStars!.findIndex((f) => f.id === id)}.goal`,
			'goal-size',
			goals.length > 1
				? 'These 4★ targets would take too long to work out together. Lower one, or remove one.'
				: 'This 4★ target would take too long to work out. Lower it, or remove it.'
		);
		return { plan: null, issues };
	}
	return { plan, issues };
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
	const links = phaseLinks(input.objectives);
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
		const roles: FourStarRole[] = [];
		input.objectives.forEach((o, i) => {
			// A linked character objective features the same 4★s: the role it links to, whatever is set.
			if (links[i] >= 0) {
				roles.push(roles[links[i]]);
				return;
			}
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
			roles.push(role);
		});
		let cap = COPY_CAP[f.type];
		if (f.type === 'weapon' && f.copies !== undefined) {
			const [lo, hi] = WEAPON_COPIES_RANGE;
			cap = f.copies;
			if (!Number.isInteger(cap) || cap < lo || cap > hi)
				error(
					`${path}.copies`,
					'four-star-copies',
					`Enter ${lo}–${hi} copies. Counts of 1–5 always show.`
				);
		}
		out.push({ id: f.id, type: f.type, roles, cap });
		at.push(j);
	});
	input.objectives.forEach((o, i) => {
		// A linked objective's roles are another's, counted there.
		if (o.kind === 'chronicled' || links[i] >= 0) return;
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

/** Pull-mode cache keys only need the 5★ starts. Starglitter refunds also depend on 4★ starts. */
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
